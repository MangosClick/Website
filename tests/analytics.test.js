// Checks on the GA4 lead event in assets/js/main.js (browser code), read as text so nothing is copied.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'main.js'), 'utf8');
const PUSH = SOURCE.match(/dataLayer\?\.push\(\{[^}]*event: 'generate_lead'[^}]*\}\)/);

test('form: a successful enquiry pushes generate_lead to the dataLayer', () => {
  assert.ok(PUSH, 'generate_lead dataLayer push not found in main.js');
  assert.match(PUSH[0], /lead_source: 'contact_form'/);
  assert.match(PUSH[0], /service_need:/);
  assert.match(PUSH[0], /start_when:/);
});

test('form: generate_lead is pushed only after the enquiry was sent', () => {
  const sent = SOURCE.indexOf('await sendEnquiry(data)');
  assert.ok(sent > 0 && PUSH && SOURCE.indexOf(PUSH[0]) > sent, 'push must come after sendEnquiry succeeds');
});

test('form: no personal details go to Google Analytics', () => {
  assert.ok(PUSH, 'generate_lead dataLayer push not found in main.js');
  assert.doesNotMatch(PUSH[0], /data\.(name|email|company|msg)|\b(name|email|company|phone):/);
});

// Every public page that can load Google Tag Manager must also ask first (privacy notice).
const ROOT = path.join(__dirname, '..');
const publicPages = () => {
  const top = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
  const demos = fs.readdirSync(path.join(ROOT, 'demos')).flatMap((d) =>
    fs.readdirSync(path.join(ROOT, 'demos', d)).filter((f) => f.endsWith('.html')).map((f) => path.join('demos', d, f)));
  return [...top, ...demos];
};

test('notice: every page that loads gtm.js also loads the privacy notice', () => {
  const missing = publicPages().filter((p) => {
    const html = fs.readFileSync(path.join(ROOT, p), 'utf8');
    return html.includes('/assets/js/gtm.js') && !/assets\/js\/consent\.js/.test(html);
  });
  assert.deepEqual(missing, []);
});

test('notice: demo pages load the standalone notice styles', () => {
  const missing = publicPages().filter((p) => p.startsWith('demos'))
    .filter((p) => !fs.readFileSync(path.join(ROOT, p), 'utf8').includes('/assets/css/consent.css'));
  assert.deepEqual(missing, []);
  assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'css', 'consent.css')), 'assets/css/consent.css missing');
});
