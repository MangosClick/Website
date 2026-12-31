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

test('vercel.json Permissions-Policy is identical to the one server.js sends', () => {
  const policy = vercelHeaders().find((h) => h.key === 'Permissions-Policy');
  const local = read('server.js').match(/'Permissions-Policy': '([^']*)'/);
  assert.ok(policy && local, 'Permissions-Policy missing from vercel.json or server.js');
  assert.equal(local[1], policy.value);
});

// Sources of one directive, e.g. directiveSources('img-src') -> ['\'self\'', 'data:', ...]
const directiveSources = (name) => {
  const csp = vercelHeaders().find((h) => h.key === 'Content-Security-Policy');
  assert.ok(csp, 'no Content-Security-Policy header in vercel.json');
  const directive = csp.value.split(';').map((d) => d.trim().split(/\s+/)).find(([n]) => n === name);
  assert.ok(directive, `no ${name} directive in the CSP`);
  return directive.slice(1);
};

// CSP host match: an exact entry, or a https://*.example.com entry covering a subdomain host
const allows = (sources, host) =>
  sources.some((s) => s === host || (s.startsWith('https://*.') && host.endsWith(s.slice('https://*'.length))));

// Hosts Google requires (https://developers.google.com/tag-platform/security/guides/csp).
// The site uses script-src (not script-src-elem), which also covers script elements.
const GOOGLE_REQUIRED = {
  'GTM Preview mode (Tag Assistant)': {
    'script-src': ['https://www.googletagmanager.com', 'https://tagmanager.google.com'],
    'style-src': ['https://www.googletagmanager.com', 'https://tagmanager.google.com', 'https://fonts.googleapis.com'],
    'img-src': ['https://www.googletagmanager.com', 'https://ssl.gstatic.com', 'https://www.gstatic.com'],
    'font-src': ['https://fonts.gstatic.com', 'data:'],
  },
  'Google Analytics': {
    'script-src': ['https://www.googletagmanager.com'],
    'img-src': ['https://www.googletagmanager.com', 'https://*.google-analytics.com'],
    'connect-src': ['https://www.googletagmanager.com', 'https://*.google-analytics.com', 'https://*.google.com'],
  },
};

for (const [feature, directives] of Object.entries(GOOGLE_REQUIRED)) {
  for (const [directive, hosts] of Object.entries(directives)) {
    test(`CSP ${directive} allows what ${feature} needs`, () => {
      const sources = directiveSources(directive);
      for (const host of hosts) {
        assert.ok(allows(sources, host),`${directive} is missing ${host}`);
      }
    });
  }
}

test('CSP does not loosen script-src with unsafe-eval or Ads hosts', () => {
  const scripts = directiveSources('script-src');
  assert.ok(!scripts.includes("'unsafe-eval'"));
  assert.ok(!scripts.some((s) => /doubleclick|googleadservices|googlesyndication/.test(s)));
});
