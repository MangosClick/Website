// Demo websites: every linked demo exists, and links to renamed or retired demos still land somewhere.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const demoExists = (slug) => fs.existsSync(path.join(ROOT, 'demos', slug, 'index.html'));

const OLD_DEMOS = {
  lumen: '/demos/hushwell/:path*',
  halcyon: '/demos/velmora/:path*',
  palmview: '/websites',
};

for (const page of ['index.html', 'websites.html']) {
  test(`${page}: every demo it links to exists`, () => {
    const slugs = [...read(page).matchAll(/href="demos\/([\w-]+)\/"/g)].map((m) => m[1]);
    assert.ok(slugs.length >= 3, `expected at least 3 demo links in ${page}`);
    for (const slug of slugs) assert.ok(demoExists(slug), `${page} links to missing demo "${slug}"`);
  });

  test(`${page}: no link to a renamed or retired demo`, () => {
    assert.doesNotMatch(read(page), /demos\/(lumen|halcyon|palmview)\b/);
  });
}

test('websites.html: each big demo image links to its own demo', () => {
  const html = read('websites.html');
  const sections = [...html.matchAll(/<section class="feature" id="([\w-]+)">\s*<a class="feature__img[^"]*" href="demos\/([\w-]+)\/"/g)];
  assert.equal(sections.length, 3, 'expected 3 demo sections whose image is a link');
  for (const [, id, slug] of sections) assert.equal(slug, id, `image in #${id} links to demos/${slug}/`);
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
