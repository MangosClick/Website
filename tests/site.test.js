// The site sells websites only: the Automation page is retired and nothing links to or advertises it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PAGES = ['index.html', 'websites.html', 'about.html', 'contact.html', 'privacy.html', 'terms.html', '404.html'];
const OLD_TAGLINE = /website\s+(and|&amp;|&|\+)\s+automation/i;

test('partials.js: nav, menu, footer and form carry no automation link, tag or option', () => {
  const src = read('assets/js/partials.js');
  assert.doesNotMatch(src, /\/automation/);
  assert.doesNotMatch(src, /data-soon/);
  assert.doesNotMatch(src, /automation/i);
});

test('partials.js: the header and footer tagline reads "Website studio"', () => {
  assert.equal(read('assets/js/partials.js').match(/>Website studio</g)?.length, 2);
});

for (const page of PAGES) {
  test(`${page}: no automation link, tagline or form option`, () => {
    const html = read(page);
    assert.doesNotMatch(html, /href="[^"]*\/?automation(\.html)?["?#]/);
    assert.doesNotMatch(html, OLD_TAGLINE);
    assert.doesNotMatch(html, /value="automation"/);
  });
}

for (const page of ['websites.html', 'about.html', 'contact.html']) {
  test(`${page}: title and og:title say "MANGOS Website Studio"`, () => {
    assert.equal(read(page).match(/MANGOS Website Studio/g)?.length, 2);
  });
}

test('package.json describes a website studio', () => {
  assert.doesNotMatch(JSON.parse(read('package.json')).description, /automation/i);
});

test('main.js and style.css keep no automation page code', () => {
  assert.doesNotMatch(read('assets/js/main.js'), /onAutomation|'automation'|need=automation/);
  assert.doesNotMatch(read('assets/css/style.css'), /data-soon/);
  assert.doesNotMatch(read('assets/css/style.css'), /\.auto-|nf__scroll|nf__tags|nfBob/);
});

test('chat bubble: TIPS has no automation entry', () => {
  const tips = read('assets/js/chat.js').match(/const TIPS = \{[\s\S]*?\};/);
  assert.ok(tips, 'TIPS block not found');
  assert.doesNotMatch(tips[0], /automat/i);
});

test('automation.html is gone from the site root', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'automation.html')), false);
});

test('sitemap.xml does not list /automation', () => {
  assert.doesNotMatch(read('sitemap.xml'), /automation/);
});

test('vercel.json: automation is out of the clean-URL rules', () => {
  const { redirects, rewrites } = JSON.parse(read('vercel.json'));
  for (const rule of [...redirects, ...rewrites].filter((r) => r.source.includes(':page('))) {
    assert.doesNotMatch(rule.source, /automation/);
  }
});

for (const source of ['/automation', '/automation.html']) {
  test(`vercel.json: ${source} redirects temporarily to /websites`, () => {
    const rule = JSON.parse(read('vercel.json')).redirects.find((r) => r.source === source);
    assert.deepEqual(rule, { source, destination: '/websites', permanent: false });
  });
}

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer().on('error', reject);
  probe.listen(0, () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

// Runs server.js on a spare port for the length of one test
async function startServer(t) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(port) } });
  t.after(() => child.kill());
  await new Promise((resolve, reject) => {
    child.stdout.once('data', resolve);
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error('server.js exited with ' + code)));
  });
  return `http://localhost:${port}`;
}

test('server.js: /automation and /automation.html redirect temporarily to /websites', { timeout: 10000 }, async (t) => {
  const base = await startServer(t);
  for (const [from, to] of [['/automation', '/websites'], ['/automation.html', '/websites'], ['/automation?utm_source=x', '/websites?utm_source=x']]) {
    for (const method of ['GET', 'HEAD']) {
      const res = await fetch(base + from, { method, redirect: 'manual' });
      assert.equal(res.status, 307, `${method} ${from}`);
      assert.equal(res.headers.get('location'), to, `${method} ${from}`);
    }
  }
});
