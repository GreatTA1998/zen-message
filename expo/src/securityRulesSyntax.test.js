import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// Offline lexical guard. Firebase's full compiler needs the emulator or a deployment.
function checkRules(source, file = 'rules') {
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  let line = 1;
  const fail = (message) => { throw new Error(file + ':' + line + ': ' + message); };
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === '\n') { line++; i++; continue; }
    if (source.startsWith('//', i)) {
      const end = source.indexOf('\n', i);
      i = end < 0 ? source.length : end;
      continue;
    }
    if (source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) fail('unterminated comment');
      line += source.slice(i, end).split('\n').length - 1;
      i = end + 2;
      continue;
    }
    if (c === "'" || c === '"') {
      const triple = source.startsWith(c.repeat(3), i);
      const quote = triple ? c.repeat(3) : c;
      const raw = i > 0 && /[rR]/.test(source[i - 1]) && (i < 2 || !/[\w.]/.test(source[i - 2]));
      const startLine = line;
      i += quote.length;
      let closed = false;
      while (i < source.length) {
        if (source.startsWith(quote, i)) { i += quote.length; closed = true; break; }
        const ch = source[i];
        if (ch === '\n') {
          if (!triple) fail('unterminated string starting on line ' + startLine);
          line++;
        }
        if (ch === '\\' && !raw) {
          const rest = source.slice(i, i + 10);
          const escape = rest.match(/^\\(?:[abfnrtv\\?'"\x60\n]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[0-3][0-7]{2})/);
          if (!escape) fail('invalid escape sequence ' + JSON.stringify(rest.slice(0, 2)) + ' in string; double the backslash for regex escapes');
          if (escape[0] === '\\\n') line++;
          i += escape[0].length;
          continue;
        }
        i++;
      }
      if (!closed) fail('unterminated string starting on line ' + startLine);
      continue;
    }
    if (c === '(' || c === '[' || c === '{') stack.push({ c, line });
    if (c in pairs) {
      const open = stack.pop();
      if (!open || open.c !== pairs[c]) fail('unexpected ' + c);
    }
    i++;
  }
  if (stack.length) {
    const open = stack.pop();
    throw new Error(file + ':' + open.line + ': unclosed ' + open.c);
  }
}

for (const file of ['firestore.rules', 'storage.rules']) {
  test(file + ' has valid string escapes and balanced delimiters', () => {
    checkRules(readFileSync(new URL('../../' + file, import.meta.url), 'utf8'), file);
  });
}

test('rules guard rejects a regex escape written with a single backslash', () => {
  const wrap = (literal) => 'service cloud.firestore {\n  ' + literal + '\n}';
  assert.doesNotThrow(() => checkRules(wrap("'^a" + '\\\\' + ".(mp4)$'")));
  assert.throws(
    () => checkRules(wrap("'^a" + '\\' + ".(mp4)$'"), 'firestore.rules'),
    /firestore\.rules:2: invalid escape sequence/,
  );
  assert.doesNotThrow(() => checkRules("// it's a comment\n" + wrap('"ok"')));
  assert.throws(() => checkRules('service x {'), /unclosed/);
});
