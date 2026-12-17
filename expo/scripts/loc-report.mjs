#!/usr/bin/env node
/** PR code tokens vs merge-base(main). Feature net tokens > 0 fails unless loc-exempt. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64e6 });
const skip = (p) => !p || /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/.test(p) || /(^|\/)(node_modules|static|\.expo|dist|build)(\/|$)/.test(p) || /(^|\/)docs\/|\.md$|partition-test-plan|\.(png|jpe?g|gif|webp|ttf|otf|ico)$/i.test(p);
const isTest = (p) => /(^|\/)(testing|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/.test(p);
export const bucket = (path) => (skip(path) ? 'skip' : isTest(path) ? 'test' : 'feature'); export function jsTokens(src) {
  if (src.startsWith('#!')) src = src.slice(src.indexOf('\n') + 1);
  const n = src.length;
  let count = 0, prev = '', k = '';
  const regexOk = () => !/^(id|num|str|regex|`|this|\)|\]|\})$/.test(prev) || /^(return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/.test(k);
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
        i = j + 1; prev = 'str'; continue;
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
      const m = /^(?:\d[\w.]*|\.\d[\w.]*|[\p{ID_Start}$_#][\p{ID_Continue}$\u200c\u200d]*|[?+\-*/%&|^<>=!]{1,4}|.)/u.exec(src.slice(i, i + 200));
      i += m[0].length; k = m[0];
      prev = /^\d|^\.\d/.test(k) ? 'num' : /^[\p{ID_Start}$_#]/u.test(k) ? (/^(this|super)$/.test(k) ? 'this' : 'id') : k;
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
export const exempt = (labels = [], body = '') => labels.includes('loc-exempt') || /^LOC-EXEMPT:\s+\S/m.test(body || '');
function resolveBase() {
  const env = process.env.LOC_BASE || process.env.GITHUB_BASE_REF;
  for (const ref of [env, env && `origin/${env}`, 'origin/main', 'main'].filter(Boolean)) {
    try { git('rev-parse', '--verify', ref); return git('merge-base', 'HEAD', ref).trim(); }
    catch {}
  }
  throw new Error('no merge base');
}
const show = (ref, path) => { try { return git('show', `${ref}:${path}`); } catch { return ''; } };
export const changedRows = (base, head = 'HEAD') => git('diff', '--name-status', '--no-renames', base, head).split('\n').filter(Boolean).map((l) => { const [st, path] = l.split('\t'); return { path, base: st === 'A' ? 0 : countTokens(path, show(base, path)),
    head: st === 'D' ? 0 : countTokens(path, show(head, path)) }; });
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
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Code tokens\n\n\`${line}\`\n`);
  if (!ci) return;
  await upsertComment(line);
  const ev = process.env.GITHUB_EVENT_PATH;
  const pr = (ev && existsSync(ev) && JSON.parse(readFileSync(ev, 'utf8')).pull_request) || {};
  if (t.feature.net > 0 && !exempt((pr.labels || []).map((l) => l.name), pr.body || '')) {
    console.error([`token-guard FAIL: feature net ${pm(t.feature.net)} tokens. Refactor or delete existing code to reach net <= 0.`,
      'Top increases:', ...topAdds(t)].join('\n'));
    process.exit(1);
  }
}
if (process.argv[1]?.endsWith('loc-report.mjs')) main().catch((e) => { console.error(e); process.exit(1); });
