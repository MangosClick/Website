// The production CSP (vercel.json) must match the one server.js sends in local dev.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

// The directives array in server.js, joined the same way server.js joins it
const serverCsp = () => {
  const block = read('server.js').match(/'Content-Security-Policy': (\[[\s\S]*?\])\.join\('; '\)/);
  assert.ok(block, 'CSP block not found in server.js');
  return new Function('return ' + block[1])().join('; ');
};

const vercelHeaders = () => {
  const config = JSON.parse(read('vercel.json'));
  const all = config.headers.find((h) => h.source === '/(.*)');
  assert.ok(all, 'no "/(.*)" headers block in vercel.json');
  return all.headers;
};

test('vercel.json is valid JSON with a Content-Security-Policy on every page', () => {
  const csp = vercelHeaders().filter((h) => h.key === 'Content-Security-Policy');
  assert.equal(csp.length, 1);
});

test('vercel.json CSP is identical to the one server.js builds', () => {
  const csp = vercelHeaders().find((h) => h.key === 'Content-Security-Policy');
  assert.ok(csp, 'no Content-Security-Policy header in vercel.json');
  assert.equal(csp.value, serverCsp());
});
