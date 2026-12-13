// Demo websites: every linked demo exists, and links to renamed or retired demos still land somewhere.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const demoExists = (slug) => fs.existsSync(path.join(ROOT, 'demos', slug, 'index.html'));

// Each demo is hosted as its own Vercel project; the site links there, not to /demos/.
const LIVE_DEMOS = {
  halden: 'https://demohalden.vercel.app/',
  hushwell: 'https://demohushwell.vercel.app/',
  velmora: 'https://demovelmor.vercel.app/',
};
const LIVE_URLS = Object.values(LIVE_DEMOS);
// Home: one card per demo. Websites page: the big image plus the "Open … demo" button.
const LINKS_PER_DEMO = { 'index.html': 1, 'websites.html': 2 };

const OLD_DEMOS = {
  lumen: '/demos/hushwell/:path*',
  halcyon: '/demos/velmora/:path*',
  palmview: '/websites',
};

for (const page of ['index.html', 'websites.html']) {
  test(`${page}: links every demo to its live Vercel site, in a new tab`, () => {
    const html = read(page);
    for (const url of LIVE_URLS) {
      const links = [...html.matchAll(new RegExp(`<a [^>]*href="${url.replace(/[.\/]/g, '\\$&')}"[^>]*>`, 'g'))];
      assert.equal(links.length, LINKS_PER_DEMO[page], `${page}: wrong number of links to ${url}`);
      for (const [tag] of links) {
        assert.match(tag, /target="_blank"/, `${url} link should open in a new tab`);
        assert.match(tag, /rel="noopener"/, `${url} link needs rel="noopener"`);
      }
    }
  });

  test(`${page}: no demo link points at the local /demos/ copies`, () => {
    assert.doesNotMatch(read(page), /href="\/?demos\//);
  });

  test(`${page}: no link to a renamed or retired demo`, () => {
    assert.doesNotMatch(read(page), /demos\/(lumen|halcyon|palmview)\b/);
  });
}

test('websites.html: each big demo image links to its own demo', () => {
  const html = read('websites.html');
  const sections = [...html.matchAll(/<section class="feature" id="([\w-]+)">\s*<a class="feature__img[^"]*" href="([^"]+)"/g)];
  assert.equal(sections.length, 3, 'expected 3 demo sections whose image is a link');
  for (const [, id, href] of sections) assert.equal(href, LIVE_DEMOS[id], `image in #${id} links to ${href}`);
});

test('vercel.json redirects old demo links to pages that exist', () => {
  const redirects = JSON.parse(read('vercel.json')).redirects || [];
  for (const [old, destination] of Object.entries(OLD_DEMOS)) {
    const rule = redirects.find((r) => r.source === `/demos/${old}/:path*`);
    assert.ok(rule, `no redirect for /demos/${old}/`);
    assert.equal(rule.destination, destination);
    const target = destination.match(/^\/demos\/([\w-]+)\//);
    if (target) assert.ok(demoExists(target[1]), `redirect target demos/${target[1]} is missing`);
  }
});

// Vercel's "/x/:path*" does not match "/x/" (slash, nothing after), the form people share most,
// so each old demo needs its own trailing-slash rule, listed before the :path* rule.
test('vercel.json redirects the bare trailing-slash form of old demo links', () => {
  const redirects = JSON.parse(read('vercel.json')).redirects || [];
  for (const [old, destination] of Object.entries(OLD_DEMOS)) {
    const i = redirects.findIndex((r) => r.source === `/demos/${old}/`);
    assert.ok(i >= 0, `no redirect for the exact path /demos/${old}/`);
    assert.equal(redirects[i].destination, destination.replace(':path*', ''));
    assert.ok(i < redirects.findIndex((r) => r.source === `/demos/${old}/:path*`), `/demos/${old}/ rule must come first`);
  }
});
