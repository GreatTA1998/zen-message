import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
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
export const words = (src) => src.split(/\s+/).filter(Boolean).length;
export const countTokens = (path, src) => (!src ? 0 : /\.[cm]?jsx?$/.test(path) ? jsTokens(src) : words(src));
const pm = (n) => (n > 0 ? '+' : '') + n;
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
export function reviewVerdict(comments, sha) {
  const last = comments.filter((c) => c.user?.login === 'cursor[bot]' && String(c.body || '').includes(sha)
    && /^LOC-REVIEW: (exempt|refactor)\s*$/.test(String(c.body).split('\n')[0])).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).at(-1);
  return last ? last.body.split('\n')[0].trim().slice(12) : null;
}
async function awaitVerdict(n, sha, until = Date.now() + Number(process.env.LOC_REVIEW_WAIT_MS || 15 * 60e3)) {
  const list = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/issues/${n}/comments?per_page=100`,
    { headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' } }).then((r) => r.json()).catch(() => []);
  const v = reviewVerdict(Array.isArray(list) ? list : [], sha);
  if (v || Date.now() > until) return v;
  await new Promise((r) => setTimeout(r, 20000));
  return awaitVerdict(n, sha, until);
}
function resolveBase() {
  const env = process.env.LOC_BASE || process.env.GITHUB_BASE_REF;
  for (const ref of [env, env && `origin/${env}`, 'origin/main', 'main'].filter(Boolean)) {
    try { return git('merge-base', 'HEAD', ref).trim(); } catch {}
  }
  throw new Error('no merge base');
}
const show = (ref, path) => { try { return git('show', `${ref}:${path}`); } catch { return ''; } };
export const changedRows = (base, head = 'HEAD') => git('diff', '--name-status', '--no-renames', base, head).split('\n').filter(Boolean).map((l) => { const [st, path] = l.split('\t'); return { path, base: st === 'A' ? 0 : countTokens(path, show(base, path)),
    head: st === 'D' ? 0 : countTokens(path, show(head, path)) }; });
async function main() {
  const ci = process.argv.includes('--ci');
  const base = resolveBase();
  const t = tally(changedRows(base));
  const line = format(t);
  console.log(line);
  if (!ci) return;
  const pr = (fs.existsSync(process.env.GITHUB_EVENT_PATH || '') && JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).pull_request) || {};
  if (t.feature.net > 0 && pr.number && process.env.GITHUB_TOKEN
    && await awaitVerdict(pr.number, pr.head?.sha || git('rev-parse', 'HEAD').trim()) === 'exempt') return console.log('exempt by cursor[bot] review');
  if (t.feature.net > 0) {
    console.error([`token-guard FAIL: feature net ${pm(t.feature.net)} tokens. Refactor or delete existing code to reach net <= 0.`,
      ...topAdds(t)].join('\n'));
    process.exit(1);
  }
}
if (process.argv[1]?.endsWith('loc-report.mjs')) main().catch((e) => { console.error(e); process.exit(1); });
