/**
 * Device telemetry: per-install update status (deviceStatus) and JS error reports (clientErrors).
 *
 * Foundation, not a one-off: every record carries the same release context (releaseContext) so new
 * signals can be added as new collections or fields without changing how a device is identified.
 * OTA-safe: only JS plus native modules already inside every supported binary (expo-updates,
 * AsyncStorage, and ExpoApplication, which ships with expo-notifications). No expo-device.
 */
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import { doc, firestoreDb, serverTimestamp, setDoc } from './data/firebase';
import { nativeApplicationVersion } from './installedVersion.js';

export const INSTALL_KEY = 'zen.telemetry.installId';
export const STATUS_THROTTLE_MS = 10 * 60 * 1000;
export const ERROR_DAILY_CAP = 20;
const QUEUE_KEY = 'zen.telemetry.errorQueue';
const BUDGET_KEY = 'zen.telemetry.errorBudget';
const QUEUE_MAX = 10;

let installIdPromise = null;
let uid = null;
let screen = '';
let lastStatusAt = 0;
let started = false;
const pending = [];
const seenThisSession = new Set();

const str = (v, max = 200) => (v == null ? null : String(v).slice(0, max));
const iso = (v) => {
  const d = v instanceof Date ? v : v ? new Date(v) : null;
  return d && !Number.isNaN(+d) ? d.toISOString() : null;
};

function randomId() {
  try {
    const core = require('expo-modules-core');
    const crypto = core.requireOptionalNativeModule?.('ExpoCrypto');
    if (crypto?.randomUUID) return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  } catch { /* fall through */ }
  let s = '';
  for (let i = 0; i < 20; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

/** Stable random id for this install, created once and kept in AsyncStorage. */
export function getInstallId(storage = AsyncStorage) {
  if (!installIdPromise) {
    installIdPromise = (async () => {
      try {
        const saved = await storage.getItem(INSTALL_KEY);
        if (saved && /^[a-f0-9]{8,32}$/.test(saved)) return saved;
      } catch { /* create a new one */ }
      const id = randomId().toLowerCase().replace(/[^a-f0-9]/g, '').slice(0, 20) || 'x' + Date.now().toString(16);
      try { await storage.setItem(INSTALL_KEY, id); } catch { /* memory only */ }
      return id;
    })();
  }
  return installIdPromise;
}

/** OS version and device model from React Native's own platform constants (no extra native module). */
export function deviceFacts(platform = Platform.OS, constants = Platform.constants || {}) {
  if (platform === 'android') {
    return {
      osVersion: str(constants.Release ?? Platform.Version, 40),
      deviceModel: str([constants.Manufacturer, constants.Model].filter(Boolean).join(' ') || null, 80),
    };
  }
  if (platform === 'ios') {
    // iOS exposes no hardware model without expo-device; the idiom (phone/pad) plus "Mac" when on macOS is what we have.
    const idiom = constants.interfaceIdiom ? String(constants.interfaceIdiom) : null;
    return {
      osVersion: str(constants.osVersion ?? Platform.Version, 40),
      deviceModel: str(constants.isMacCatalyst ? 'Mac' : idiom, 80),
    };
  }
  return { osVersion: null, deviceModel: null };
}

/** Release identity shared by every telemetry record. */
export function releaseContext({ platform = Platform.OS, updates = Updates, native = nativeApplicationVersion(platform) } = {}) {
  const embedded = Boolean(updates?.isEmbeddedLaunch);
  return {
    platform,
    ...deviceFacts(platform),
    appVersion: str(native?.version, 40),
    buildVersion: str(native?.build, 40),
    runtimeVersion: str(updates?.runtimeVersion, 80),
    channel: str(updates?.channel || null, 60),
    updateId: embedded ? null : str(updates?.updateId, 60),
    updateCreatedAt: iso(updates?.createdAt),
    isEmbeddedLaunch: embedded,
  };
}

/** Summarize expo-updates logs: last check, last download, last error, and the last few error entries. */
export function summarizeUpdateLogs(entries = [], { since = null } = {}) {
  // expo-updates keeps its log across app updates, so errors from an earlier install (for example a
  // previous build without an update channel) would otherwise be reported as this launch's lastError.
  // Only errors logged since the running update was created describe the running update.
  const sinceMs = since ? +new Date(since) : NaN;
  const sorted = [...entries]
    .filter((e) => !(Number.isFinite(sinceMs) && e.timestamp && e.timestamp < sinceMs))
    .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  let lastCheck = null, lastDownload = null, lastError = null;
  const errors = [];
  for (const e of sorted) {
    const msg = String(e.message || '');
    const at = e.timestamp ? new Date(e.timestamp).toISOString() : null;
    if (/checkComplete|NoUpdateAvailable|didFinishBackgroundUpdateWithStatus|check/i.test(msg) && !/startStartup/.test(msg)) lastCheck = at;
    if (/NewUpdateLoaded|downloadCompleteWithUpdate/i.test(msg)) lastDownload = at;
    const isError = e.level === 'error' || e.level === 'fatal' || (e.code && e.code !== 'None' && e.code !== 'NoUpdatesAvailable');
    if (isError) {
      lastError = { at, code: str(e.code, 60), message: str(msg, 300) };
      errors.push({ at, level: str(e.level, 10), code: str(e.code, 60), message: str(msg, 300) });
    }
  }
  return { lastCheck, lastDownload, lastError, updateLogErrors: errors.slice(-5) };
}

async function readUpdateLogs(updates = Updates) {
  if (Platform.OS === 'web' || typeof updates?.readLogEntriesAsync !== 'function') return [];
  try { return await updates.readLogEntriesAsync(7 * 24 * 3600 * 1000); } catch { return []; }
}

/** Write this install's status to deviceStatus/{uid}_{installId}. Throttled unless force. */
export async function reportDeviceStatus({ force = false, reason = 'launch' } = {}) {
  if (!uid) return false;
  const now = Date.now();
  if (!force && now - lastStatusAt < STATUS_THROTTLE_MS) return false;
  lastStatusAt = now;
  try {
    const db = firestoreDb();
    if (!db) return false;
    const installId = await getInstallId();
    const logs = summarizeUpdateLogs(await readUpdateLogs(), { since: releaseContext().updateCreatedAt });
    await setDoc(doc(db, 'deviceStatus', uid + '_' + installId), {
      uid, installId, ...releaseContext(), ...logs,
      reason: str(reason, 20),
      lastSeen: serverTimestamp(),
    });
    return true;
  } catch {
    lastStatusAt = 0;
    return false;
  }
}

/** Top frames of a stack, trimmed, without the bundle path noise. */
export function topFrames(stack, n = 6) {
  return String(stack || '').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('at ') || /@/.test(l))
    .slice(0, n).map((l) => l.replace(/\(?[^\s()]*\/([^\s/()]+)(?=:\d+:\d+\)?$)/, '$1').slice(0, 160));
}

export function errorSignature(message, frames) {
  return (String(message || '').slice(0, 200) + '|' + (frames?.[0] || '')).slice(0, 300);
}

async function budgetAllows(signature, storage = AsyncStorage) {
  if (seenThisSession.has(signature)) return false;
  const day = new Date().toISOString().slice(0, 10);
  let budget = { day, count: 0, sigs: [] };
  try {
    const saved = JSON.parse((await storage.getItem(BUDGET_KEY)) || 'null');
    if (saved && saved.day === day) budget = saved;
  } catch { /* fresh */ }
  if (budget.count >= ERROR_DAILY_CAP || budget.sigs.includes(signature)) { seenThisSession.add(signature); return false; }
  seenThisSession.add(signature);
  budget.count += 1;
  budget.sigs = [...budget.sigs, signature].slice(-ERROR_DAILY_CAP);
  try { await storage.setItem(BUDGET_KEY, JSON.stringify(budget)); } catch { /* ignore */ }
  return true;
}

async function writeError(record) {
  const db = firestoreDb();
  if (!db || !uid) return false;
  const installId = await getInstallId();
  const id = uid + '_' + installId + '_' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  await setDoc(doc(db, 'clientErrors', id), { ...record, uid, installId, createdAt: serverTimestamp() });
  return true;
}

async function flushQueue() {
  if (!uid) return;
  const queued = pending.splice(0, pending.length);
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(QUEUE_KEY)) || '[]');
    if (Array.isArray(saved)) queued.unshift(...saved);
    await AsyncStorage.removeItem(QUEUE_KEY);
  } catch { /* ignore */ }
  for (const r of queued.slice(-QUEUE_MAX)) await writeError(r).catch(() => {});
}

async function persistPending() {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(QUEUE_KEY)) || '[]');
    const all = [...(Array.isArray(saved) ? saved : []), ...pending].slice(-QUEUE_MAX);
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(all));
  } catch { /* ignore */ }
}

/** Record a JS error. kind: fatal | error | rejection | render. Never throws. */
export async function reportClientError(error, { kind = 'error', fatal = false } = {}) {
  try {
    const message = str(error?.message ?? error ?? 'Unknown error', 500);
    const frames = topFrames(error?.stack);
    const signature = errorSignature(message, frames);
    if (!(await budgetAllows(signature))) return false;
    const record = {
      kind, fatal: Boolean(fatal), name: str(error?.name || 'Error', 60), message, frames, signature,
      screen: str(screen || null, 120), ...releaseContext(), clientAt: new Date().toISOString(),
    };
    if (!uid) {
      pending.push(record);
      if (fatal) await persistPending();
      return false;
    }
    return await writeError(record);
  } catch {
    return false;
  }
}

/** Called when the signed-in Zen ID changes. */
export function setTelemetryUid(next) {
  const changed = next !== uid;
  uid = next || null;
  if (uid && changed) {
    void flushQueue();
    void reportDeviceStatus({ force: true, reason: 'signin' });
  }
}

/** Current screen or route, attached to error records. */
export function setTelemetryScreen(name) { screen = name ? String(name) : ''; }

/** Install global handlers once, and report status on launch and on each foreground (throttled). */
export function startDeviceTelemetry() {
  if (started) return;
  started = true;
  try {
    const EU = global.ErrorUtils;
    if (EU?.getGlobalHandler && EU?.setGlobalHandler) {
      const prev = EU.getGlobalHandler();
      EU.setGlobalHandler((error, isFatal) => {
        void reportClientError(error, { kind: isFatal ? 'fatal' : 'error', fatal: isFatal });
        prev?.(error, isFatal);
      });
    }
  } catch { /* ignore */ }
  try {
    const tracker = require('promise/setimmediate/rejection-tracking');
    tracker.enable({
      allRejections: true,
      onUnhandled: (id, error) => { void reportClientError(error instanceof Error ? error : new Error(String(error?.message ?? error)), { kind: 'rejection' }); },
      onHandled: () => {},
    });
  } catch { /* ignore */ }
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.addEventListener?.('error', (e) => { void reportClientError(e?.error || new Error(e?.message || 'error'), { kind: 'error' }); });
    window.addEventListener?.('unhandledrejection', (e) => { void reportClientError(e?.reason instanceof Error ? e.reason : new Error(String(e?.reason)), { kind: 'rejection' }); });
  }
  try {
    AppState.addEventListener('change', (state) => { if (state === 'active') void reportDeviceStatus({ reason: 'foreground' }); });
  } catch { /* ignore */ }
  void reportDeviceStatus({ reason: 'launch' });
}

export function _resetForTests() {
  installIdPromise = null; uid = null; screen = ''; lastStatusAt = 0; started = false;
  pending.length = 0; seenThisSession.clear();
}
