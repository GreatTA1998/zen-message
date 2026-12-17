#!/usr/bin/env node
/** PR code tokens vs merge-base(main). Feature net tokens > 0 fails unless loc-exempt. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64e6 });
const skip = (p) => !p || /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/.test(p)
  || /(^|\/)(node_modules|static|\.expo|dist|build)(\/|$)/.test(p)
  || /(^|\/)docs\/|\.md$|partition-test-plan|\.(png|jpe?g|gif|webp|ttf|otf|ico)$/i.test(p);
const isTest = (p) => /(^|\/)(testing|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/.test(p);
export const bucket = (path) => (skip(path) ? 'skip' : isTest(path) ? 'test' : 'feature');
const PUNCT = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>'];
const KW = /^(return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/;
const ID = /[\p{ID_Continue}$\u200c\u200d]/u;
// JS token count ignoring whitespace and comments. Template text is folded into its delimiters.
export function jsTokens(src) {
  const n = src.length;
  let count = 0, prev = '';
  const regexOk = () => !prev || (prev === 'id' ? false : !/^([\w$)'\]`]|"|num)$/.test(prev) && !['++', '--'].includes(prev)) || KW.test(prev);
  const template = (j) => {
    for (j++; j < n; j++) {
      if (src[j] === '\\') j++;
      else if (src[j] === '`') return j + 1;
      else if (src[j] === '$' && src[j + 1] === '{') { count++; prev = '${'; j = scan(j + 2, true) - 1; }
    }
    return n;
  };
  function scan(i, inTpl) {
    let depth = 0;
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '}' && inTpl && depth-- === 0) { count++; prev = '}'; return i + 1; }
      if (c === '{') depth++;
      count++;
      if (c === '`') { i = template(i); prev = '`'; continue; }
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
        i = j + 1; prev = '"'; continue;
      }
      if (c === '/' && regexOk()) {
        let j = i + 1, cls = false;
        for (; j < n && src[j] !== '\n'; j++) {
          if (src[j] === '\\') j++;
          else if (src[j] === '[') cls = true;
          else if (src[j] === ']') cls = false;
          else if (src[j] === '/' && !cls) break;
        }
        i = j + 1; while (/[a-z]/i.test(src[i] || '')) i++;
        prev = 'regex'; continue;
      }
      const num = /^(?:\d[\d_]*\.?[\w]*|\.\d[\d_]*)/.exec(src.slice(i, i + 40));
      if (num) { i += num[0].length; prev = 'num'; continue; }
      if (c === '#' && d === '!' && i === 0) { while (i < n && src[i] !== '\n') i++; count--; continue; }
      if (/[\p{ID_Start}$_#]/u.test(c)) {
        let j = i + 1;
        while (j < n && ID.test(src[j])) j++;
        prev = src.slice(i, j) === 'this' || src.slice(i, j) === 'super' ? 'this' : KW.test(src.slice(i, j)) ? src.slice(i, j) : 'id';
        i = j; continue;
      }
      const p = PUNCT.find((x) => src.startsWith(x, i)) || c;
      prev = p === '?.' && /\d/.test(src[i + 2] || '') ? '?' : p;
      i += prev.length;
    }
    return i;
  }
  scan(0, false);
  return count;
}
// Non-JS: whitespace-separated words.
export const words = (src) => src.split(/\s+/).filter(Boolean).length;
export const countTokens = (path, src) => (!src ? 0 : /\.[cm]?jsx?$/.test(path) ? jsTokens(src) : words(src));
const pm = (n) => (n > 0 ? `+${n}` : `${n}`);
export function tally(rows) {
  const t = { feature: { base: 0, head: 0 }, test: { base: 0, head: 0 }, files: [] };
  for (const r of rows) {
    const b = bucket(r.path);
    if (b === 'skip') continue;
    t[b].base += r.base; t[b].head += r.head;
    t.files.push({ ...r, bucket: b, net: r.head - r.base });
  }
  t.feature.net = t.feature.head - t.feature.base;
  t.test.net = t.test.head - t.test.base;
  return t;
}
export const format = (t) => `Feature tokens ${t.feature.base} -> ${t.feature.head} (net ${pm(t.feature.net)}); tests ${t.test.base} -> ${t.test.head} (net ${pm(t.test.net)})`;
export const topAdds = (t, n = 5) => t.files.filter((f) => f.bucket === 'feature' && f.net > 0)
  .sort((a, b) => b.net - a.net).slice(0, n).map((f) => `  ${f.path} ${pm(f.net)} tokens (${f.base} -> ${f.head})`);
function addedLines(diff) {
  const files = new Map();
  let path = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ b/')) { path = line.slice(6); files.set(path, files.get(path) || []); continue; }
    if (path && line.startsWith('+') && !line.startsWith('+++')) files.get(path).push(line.slice(1));
  }
  return files;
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
export const exempt = (labels = [], body = '') => labels.includes('loc-exempt') || /^LOC-EXEMPT:\s+\S/m.test(body || '');
function resolveBase() {
  const env = process.env.LOC_BASE || process.env.GITHUB_BASE_REF;
  for (const ref of [env, env && `origin/${env}`, 'origin/main', 'main'].filter(Boolean)) {
    try { git('rev-parse', '--verify', ref); return git('merge-base', 'HEAD', ref).trim(); }
    catch (err) { console.debug(err.message); }
  }
  throw new Error('no merge base');
}
const show = (ref, path) => { try { return path ? git('show', `${ref}:${path}`) : ''; } catch { return ''; } };
export function changedRows(base, head = 'HEAD') {
  const parts = git('diff', '--name-status', '-M', '-z', base, head).split('\0');
  const rows = [];
  for (let i = 0; i < parts.length && parts[i];) {
    const st = parts[i++], a = parts[i++];
    const b = st[0] === 'R' || st[0] === 'C' ? parts[i++] : a;
    const path = st[0] === 'D' ? a : b;
    rows.push({ path, base: st[0] === 'A' ? 0 : countTokens(a, show(base, a)),
      head: st[0] === 'D' ? 0 : countTokens(b, show(head, b)) });
  }
  return rows;
}
async function upsertComment(text) {
  const repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN, ev = process.env.GITHUB_EVENT_PATH;
  const n = repo && token && ev && existsSync(ev) && JSON.parse(readFileSync(ev, 'utf8')).pull_request?.number;
  if (!n) return;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'loc-guard' };
  const url = `https://api.github.com/repos/${repo}/issues/${n}/comments`;
  const list = await fetch(`${url}?per_page=100`, { headers }).then((r) => r.json());
  const prev = Array.isArray(list) && list.find((c) => String(c.body || '').includes('<!-- loc-guard -->'));
  const res = await fetch(prev ? prev.url : url, { method: prev ? 'PATCH' : 'POST', headers, body: JSON.stringify({ body: `<!-- loc-guard -->\n${text}` }) });
  if (!res.ok) throw new Error(`comment ${res.status}`);
}
async function main() {
  const ci = process.argv.includes('--ci');
  const base = resolveBase();
  const t = tally(changedRows(base));
  const line = format(t);
  const added = addedLines(git('diff', '-U0', `${base}...HEAD`));
  const warns = smells(added, Object.fromEntries([...added.keys()].filter((f) => bucket(f) !== 'skip' && existsSync(f))
    .map((f) => [f, readFileSync(f, 'utf8')])));
  const report = [line, ...warns.map((w) => `warn: ${w}`)].join('\n');
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Code tokens\n\n\`${line}\`\n`);
  if (!ci) return;
  await upsertComment(report.replace(/\n/g, '\n\n'));
  const ev = process.env.GITHUB_EVENT_PATH;
  const pr = (ev && existsSync(ev) && JSON.parse(readFileSync(ev, 'utf8')).pull_request) || {};
  if (t.feature.net > 0 && !exempt((pr.labels || []).map((l) => l.name), pr.body || '')) {
    console.error([`token-guard FAIL: feature net ${pm(t.feature.net)} tokens. Refactor or delete existing code to reach net <= 0.`,
      'Top increases:', ...topAdds(t)].join('\n'));
    process.exit(1);
  }
}
if (process.argv[1]?.endsWith('loc-report.mjs')) main().catch((e) => { console.error(e); process.exit(1); });
