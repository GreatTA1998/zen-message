#!/usr/bin/env node
/**
 * Zero-token PR size + smell report. Diffs HEAD vs merge-base(main).
 * Owned feature code only; tests reported separately. Warnings, not failures.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 32e6 });
const LOCK = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock)$/;
const GEN = /(^|\/)(node_modules|static|\.vercel_build_output|\.expo|dist|build|coverage)(\/|$)|(^|\/)generated(\/|$)|\.generated\.|\.min\.(js|css)$/;
const DOC = /(^|\/)docs\/|\.md$|partition-test-plan/;
const TEST = /(^|\/)(testing|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/;
const ASSET = /\.(png|jpe?g|gif|webp|ttf|otf|ico|woff2?|mp[34]|wasm|bin|ipa|apk)$/i;

export function bucket(path) {
  if (!path || LOCK.test(path) || GEN.test(path) || DOC.test(path) || ASSET.test(path)) return 'skip';
  if (TEST.test(path)) return 'test';
  return 'feature';
}

export function tally(rows) {
  const t = { feature: { add: 0, del: 0 }, test: { add: 0, del: 0 } };
  for (const { path, add, del } of rows) {
    const b = bucket(path);
    if (b === 'skip') continue;
    t[b].add += add;
    t[b].del += del;
  }
  t.feature.net = t.feature.add - t.feature.del;
  t.test.net = t.test.add - t.test.del;
  return t;
}

const pm = (n) => (n > 0 ? `+${n}` : `${n}`);
export function format(t) {
  return `Feature +${t.feature.add}/-${t.feature.del} (net ${pm(t.feature.net)}); tests +${t.test.add}/-${t.test.del}`;
}

export function parseNumstat(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const [a, d, ...rest] = line.split('\t');
    let path = rest.join('\t');
    if (path.includes(' => ')) path = path.replace(/^.* => /, '').replace(/[{}]/g, '');
    return { path, add: a === '-' ? 0 : +a, del: d === '-' ? 0 : +d };
  });
}

function catchBodies(src) {
  const out = [];
  const re = /\bcatch\s*(?:\([^)]*\))?\s*\{/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length, depth = 1;
    for (; i < src.length && depth; i++) depth += src[i] === '{' ? 1 : src[i] === '}' ? -1 : 0;
    out.push({ start: m.index, body: src.slice(m.index + m[0].length, i - 1) });
  }
  const p = /\.catch\(\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{/g;
  while ((m = p.exec(src))) {
    let i = m.index + m[0].length, depth = 1;
    for (; i < src.length && depth; i++) depth += src[i] === '{' ? 1 : src[i] === '}' ? -1 : 0;
    out.push({ start: m.index, body: src.slice(m.index + m[0].length, i - 1) });
  }
  const emptyP = /\.catch\(\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*(?:\{\s*\}|undefined|null|void 0)\s*\)/g;
  while ((m = emptyP.exec(src))) out.push({ start: m.index, body: '' });
  return out;
}

export function swallowedCatches(src) {
  const handled = /\b(throw|console\.(log|warn|error|info|debug)|log(?:ger)?\s*\(|report|telemetry)/;
  return catchBodies(src).filter(({ body }) => !body.trim() || !handled.test(body));
}

function parseAdded(diff) {
  const files = new Map();
  let path = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ b/')) { path = line.slice(6); if (!files.has(path)) files.set(path, []); continue; }
    if (line.startsWith('+') && !line.startsWith('+++') && path) files.get(path).push(line.slice(1));
  }
  return files;
}

export function smells(added, { sources = {}, newFiles = [] } = {}) {
  const w = [];
  for (const [path, lines] of added) {
    if (bucket(path) === 'skip' || /loc-report(\.test)?\.mjs$/.test(path)) continue;
    const src = sources[path] ?? lines.join('\n');
    if (swallowedCatches(src).length && lines.some((l) => /\bcatch\b/.test(l))) w.push(`${path}: swallowed catch`);
    for (const l of lines) {
      if (/(?:left|top)\s*:\s*-\d{3,}/.test(l)) w.push(`${path}: magic offset`);
      if (/\bsetTimeout\s*\(/.test(l)) w.push(`${path}: setTimeout sequencing`);
      if (/\b(TODO|HACK|FIXME)\b/.test(l)) w.push(`${path}: ${l.match(/\b(TODO|HACK|FIXME)\b/)[1]}`);
    }
  }
  for (const f of newFiles) {
    if (bucket(f.path) === 'skip' || /loc-report(\.test)?\.mjs$/.test(f.path)) continue;
    if ((f.lines ?? 0) > 300) w.push(`${f.path}: new file ${f.lines} lines`);
  }
  const corpus = Object.entries(sources).filter(([p]) => bucket(p) !== 'skip');
  for (const [path, lines] of added) {
    if (bucket(path) === 'skip' || /loc-report(\.test)?\.mjs$/.test(path)) continue;
    for (let i = 0; i + 8 <= lines.length; i++) {
      const block = lines.slice(i, i + 8).join('\n');
      if (!block.trim()) continue;
      let n = 0;
      for (const [, text] of corpus) n += text.split(block).length - 1;
      if (n > 1) { w.push(`${path}: duplicated 8-line block`); break; }
    }
  }
  return [...new Set(w)];
}

export function exempt(labels = [], body = '') {
  return labels.includes('loc-exempt') || /^LOC-EXEMPT:\s+\S/m.test(body || '');
}

function resolveBase() {
  const env = process.env.LOC_BASE || process.env.GITHUB_BASE_REF;
  for (const ref of [env, env && `origin/${env}`, 'origin/main', 'main'].filter(Boolean)) {
    try { git('rev-parse', '--verify', ref); return git('merge-base', 'HEAD', ref).trim(); } catch (err) { console.debug(err.message); }
  }
  throw new Error('no merge base (need main or GITHUB_BASE_REF)');
}

async function upsertComment(text) {
  const repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN, ev = process.env.GITHUB_EVENT_PATH;
  if (!repo || !token || !ev || !existsSync(ev)) return;
  const n = JSON.parse(readFileSync(ev, 'utf8')).pull_request?.number;
  if (!n) return;
  const marker = '<!-- loc-guard -->';
  const body = `${marker}\n${text}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'loc-guard' };
  const list = await fetch(`https://api.github.com/repos/${repo}/issues/${n}/comments?per_page=100`, { headers }).then((r) => r.json());
  const prev = Array.isArray(list) && list.find((c) => String(c.body || '').includes(marker));
  const url = prev ? prev.url : `https://api.github.com/repos/${repo}/issues/${n}/comments`;
  const res = await fetch(url, { method: prev ? 'PATCH' : 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ body }) });
  if (!res.ok) throw new Error(`comment ${res.status}`);
}

async function main() {
  const ci = process.argv.includes('--ci');
  const base = resolveBase();
  const rows = parseNumstat(git('diff', '--numstat', `${base}...HEAD`));
  const t = tally(rows);
  const line = format(t);
  const added = parseAdded(git('diff', '-U0', `${base}...HEAD`));
  const sources = {};
  for (const f of git('ls-files').split('\n').filter(Boolean)) {
    if (bucket(f) === 'skip') continue;
    try { sources[f] = readFileSync(f, 'utf8'); } catch (err) { console.debug(err.message); }
  }
  const newFiles = git('diff', '--diff-filter=A', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean)
    .map((path) => ({ path, lines: (sources[path] || '').split('\n').length - (sources[path]?.endsWith('\n') ? 1 : 0) }));
  const warns = smells(added, { sources, newFiles });
  const report = [line, ...warns.map((w) => `warn: ${w}`)].join('\n');
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## LOC\n\n\`${line}\`\n${warns.length ? `\n${warns.map((w) => `- ${w}`).join('\n')}\n` : ''}`);
  if (ci) {
    await upsertComment(report.replace(/\n/g, '\n\n'));
    let labels = [], body = '';
    if (process.env.GITHUB_EVENT_PATH && existsSync(process.env.GITHUB_EVENT_PATH)) {
      const pr = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).pull_request || {};
      labels = (pr.labels || []).map((l) => l.name);
      body = pr.body || '';
    }
    if (t.feature.net > 0 && !exempt(labels, body)) {
      console.error(`loc-guard FAIL: feature net ${pm(t.feature.net)} (need loc-exempt label or LOC-EXEMPT: <reason>)`);
      process.exit(1);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('loc-report.mjs')) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
