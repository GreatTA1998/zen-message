/** Exact installed binary and running update. ExpoApplication is bundled through expo-notifications on every supported runtime. */
export function nativeApplicationVersion(platform, modulesCore) {
  if (platform === 'web') return {};
  try {
    const core = modulesCore ?? require('expo-modules-core');
    const app = core.requireOptionalNativeModule?.('ExpoApplication');
    return app ? { version: app.nativeApplicationVersion, build: app.nativeBuildVersion } : {};
  } catch {
    return {};
  }
}

/** "1.0.5 (28) · update 01a2cfe · Jan 1 2:30 PM", or "built-in" for the bundle shipped in the binary. */
export function installedVersionLabel({ constants, native = {}, updates, platform = 'ios' } = {}) {
  const config = constants?.expoConfig;
  const version = native.version || constants?.nativeAppVersion || config?.version || '—';
  let build = native.build || constants?.nativeBuildVersion;
  if (build == null || build === '') {
    if (platform === 'ios') build = constants?.platform?.ios?.buildNumber || config?.ios?.buildNumber;
    else if (platform === 'android') build = constants?.platform?.android?.versionCode ?? config?.android?.versionCode;
  }
  const app = String(version) + (build != null && build !== '' && platform !== 'web' ? ' (' + build + ')' : '');
  const id = updates?.updateId;
  if (!id || updates?.isEmbeddedLaunch || platform === 'web') {
    return app + ' · ' + (platform === 'web' ? 'web' : 'built-in');
  }
  const raw = updates?.createdAt;
  const date = raw instanceof Date ? raw : raw ? new Date(raw) : null;
  let when = '';
  if (date && !Number.isNaN(+date)) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Taipei', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
    }).formatToParts(date);
    const p = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    when = p.month + ' ' + p.day + ' ' + p.hour + ':' + p.minute + ' ' + p.dayPeriod;
  }
  return [app, 'update ' + String(id).slice(0, 7), when].filter(Boolean).join(' · ');
}
