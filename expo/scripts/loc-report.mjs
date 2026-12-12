#!/usr/bin/env node
/** PR LOC vs merge-base(main). Feature net > 0 fails unless loc-exempt. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 32e6 });
const skip = (p) => !p || /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/.test(p)
  || /(^|\/)(node_modules|static|\.vercel_build_output|\.expo|dist|build)(\/|$)/.test(p)
  || /(^|\/)docs\/|\.md$|partition-test-plan|\.(png|jpe?g|gif|webp|ttf|otf|ico)$/i.test(p);
const isTest = (p) => /(^|\/)(testing|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/.test(p);

export function bucket(path) {
  if (skip(path)) return 'skip';
  return isTest(path) ? 'test' : 'feature';
}

export function tally(rows) {
  const t = { feature: { add: 0, del: 0 }, test: { add: 0, del: 0 } };
  for (const { path, add, del } of rows) {
    const b = bucket(path);
    if (b === 'skip') continue;
    t[b].add += add; t[b].del += del;
  }
  t.feature.net = t.feature.add - t.feature.del;
  return t;
}

const pm = (n) => (n > 0 ? `+${n}` : `${n}`);
export const format = (t) => `Feature +${t.feature.add}/-${t.feature.del} (net ${pm(t.feature.net)}); tests +${t.test.add}/-${t.test.del}`;

export function parseNumstat(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const [a, d, ...rest] = line.split('\t');
    let path = rest.join('\t');
    if (path.includes(' => ')) path = path.replace(/^(.*)\{.* => (.*)\}(.*)$/, '$1$2$3').replace(/^.* => /, '');
    return { path, add: a === '-' ? 0 : +a, del: d === '-' ? 0 : +d };
  });
}

export function swallowedCatches(src) {
  const handled = /\b(throw|console\.(log|warn|error|info|debug))/;
  const out = [];
  const re = /\bcatch\s*(?:\([^)]*\))?\s*\{|\.catch\(\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>\s*\{/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length, depth = 1;
    for (; i < src.length && depth; i++) depth += src[i] === '{' ? 1 : src[i] === '}' ? -1 : 0;
    const body = src.slice(m.index + m[0].length, i - 1);
    if (!body.trim() || !handled.test(body)) out.push(body);
  }
  if (/\.catch\(\s*(?:\([^)]*\)|\w+)\s*=>\s*(?:\{\s*\}|null|undefined)\s*\)/.test(src)) out.push('');
  return out;
}

function addedLines(diff) {
  const files = new Map();
  let path = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ b/')) { path = line.slice(6); files.set(path, files.get(path) || []); continue; }
    if (path && line.startsWith('+') && !line.startsWith('+++')) files.get(path).push(line.slice(1));
  }
  return files;
}

export function smells(added, sources = {}) {
  const w = [];
  for (const [path, lines] of added) {
    if (bucket(path) === 'skip' || path.endsWith('loc-report.test.mjs')) continue;
    const src = sources[path] ?? lines.join('\n');
    if (swallowedCatches(src).length && lines.some((l) => /\bcatch\b/.test(l))) w.push(`${path}: swallowed catch`);
    if (lines.some((l) => /(?:left|top)\s*:\s*-\d{3,}/.test(l))) w.push(`${path}: magic offset`);
  }
  return w;
}

export const exempt = (labels = [], body = '') =>
  labels.includes('loc-exempt') || /^LOC-EXEMPT:\s+\S/m.test(body || '');

function resolveBase() {
  const env = process.env.LOC_BASE || process.env.GITHUB_BASE_REF;
  for (const ref of [env, env && `origin/${env}`, 'origin/main', 'main'].filter(Boolean)) {
    try { git('rev-parse', '--verify', ref); return git('merge-base', 'HEAD', ref).trim(); }
    catch (err) { console.debug(err.message); }
  }
  throw new Error('no merge base');
}

async function upsertComment(text) {
  const repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN, ev = process.env.GITHUB_EVENT_PATH;
  if (!repo || !token || !ev || !existsSync(ev)) return;
  const n = JSON.parse(readFileSync(ev, 'utf8')).pull_request?.number;
  if (!n) return;
  const marker = '<!-- loc-guard -->';
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'loc-guard' };
  const list = await fetch(`https://api.github.com/repos/${repo}/issues/${n}/comments?per_page=100`, { headers }).then((r) => r.json());
  const prev = Array.isArray(list) && list.find((c) => String(c.body || '').includes(marker));
  const res = await fetch(prev ? prev.url : `https://api.github.com/repos/${repo}/issues/${n}/comments`, {
    method: prev ? 'PATCH' : 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: `${marker}\n${text}` }),
  });
  if (!res.ok) throw new Error(`comment ${res.status}`);
}

async function main() {
  const ci = process.argv.includes('--ci');
  const base = resolveBase();
  const t = tally(parseNumstat(git('diff', '--numstat', `${base}...HEAD`)));
  const line = format(t);
  const added = addedLines(git('diff', '-U0', `${base}...HEAD`));
  const sources = {};
  for (const f of added.keys()) {
    if (bucket(f) === 'skip') continue;
    try { sources[f] = readFileSync(f, 'utf8'); } catch (err) { console.debug(err.message); }
  }
  const warns = smells(added, sources);
  const report = [line, ...warns.map((w) => `warn: ${w}`)].join('\n');
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## LOC\n\n\`${line}\`\n`);
  if (!ci) return;
  await upsertComment(report.replace(/\n/g, '\n\n'));
  const pr = process.env.GITHUB_EVENT_PATH && existsSync(process.env.GITHUB_EVENT_PATH)
    ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).pull_request || {} : {};
  if (t.feature.net > 0 && !exempt((pr.labels || []).map((l) => l.name), pr.body || '')) {
    console.error(`loc-guard FAIL: feature net ${pm(t.feature.net)} (need loc-exempt or LOC-EXEMPT: <reason>)`);
    process.exit(1);
  }
}

if (process.argv[1]?.endsWith('loc-report.mjs')) main().catch((e) => { console.error(e); process.exit(1); });
