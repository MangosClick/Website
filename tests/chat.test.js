// Server tests for api/chat.js. Run with `npm test`. Groq is never called: fetch is stubbed.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const CHAT = path.join(__dirname, '..', 'api', 'chat.js');
let ipCount = 0;

// Fresh copy of the handler (api/chat.js reads the key at load time)
function load(key) {
  const before = process.env.GROQ_API_KEY;
  if (key) process.env.GROQ_API_KEY = key; else delete process.env.GROQ_API_KEY;
  delete process.env.VERCEL;
  delete require.cache[CHAT];
  try { return require(CHAT); } finally {
    if (before === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = before;
  }
}

// Calls the handler with a mock req/res and resolves to { status, body }
function call(handler, text, opts = {}) {
  const headers = { host: 'localhost:4173' };
  if (!('origin' in opts)) headers.origin = 'http://localhost:4173';
  else if (opts.origin !== undefined) headers.origin = opts.origin;
  const req = {
    method: 'POST',
    headers,
    socket: { remoteAddress: 'test-ip-' + ++ipCount },
    body: { messages: [{ role: 'user', content: text }] },
  };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 0,
      setHeader() {},
      end(body) { resolve({ status: this.statusCode, body: JSON.parse(body) }); },
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

// Offline fallback: word boundaries
const offlineChat = load();
const ask = async (text) => (await call(offlineChat, text)).body;

test('fallback: "shop owner in a small town" does not get the ownership answer', async () => {
  const body = await ask("I'm a shop owner in a small town");
  assert.doesNotMatch(body.reply, /100% yours/);
  assert.match(body.reply, /^Great question!/);
});

test('fallback: "I teach students maths" does not get the dental-clinic answer', async () => {
  const body = await ask('I teach students maths');
  assert.doesNotMatch(body.reply, /Hushwell/);
  assert.match(body.reply, /^Great question!/);
});

test('fallback: "What\'s on your home page?" does not get the Velmora answer', async () => {
  const body = await ask("What's on your home page?");
  assert.doesNotMatch(body.reply, /Velmora/);
});

test('fallback: "Do you accept credit cards?" does not get the edit answer', async () => {
  const body = await ask('Do you accept credit cards?');
  assert.doesNotMatch(body.reply, /just your logo/);
  assert.match(body.reply, /^Great question!/);
});

test('fallback: "I work in a network company" does not get the demo answer', async () => {
  const body = await ask('I work in a network company');
  assert.doesNotMatch(body.reply, /three live demo websites/);
  assert.match(body.reply, /^Great question!/);
});

test('fallback: "Will I own my site?" gets the ownership answer', async () => {
  const body = await ask('Will I own my site?');
  assert.match(body.reply, /100% yours/);
  assert.equal(body.link.href, '/#faq');
});

for (const text of ["I'm a dentist", 'dental clinic']) {
  test(`fallback: "${text}" gets the clinic demos`, async () => {
    const body = await ask(text);
    assert.match(body.reply, /Hushwell/);
    assert.equal(body.link.href, '/websites#hushwell');
  });
}

for (const text of ['homes for sale website', 'real estate']) {
  test(`fallback: "${text}" gets Velmora`, async () => {
    const body = await ask(text);
    assert.match(body.reply, /Velmora/);
    assert.equal(body.link.href, '/websites#velmora');
  });
}

test('fallback: "Can I edit it myself?" gets the edit/provide answer', async () => {
  const body = await ask('Can I edit it myself?');
  assert.match(body.reply, /just your logo/);
  assert.equal(body.link.href, '/#faq');
});

test('fallback: "show me your work" gets the demos', async () => {
  const body = await ask('show me your work');
  assert.match(body.reply, /three live demo websites/);
  assert.equal(body.link.href, '/websites');
});

// Retired or renamed demos must not come back in any offline answer
for (const text of ['show me your work', 'dental clinic', 'real estate', 'palmview', 'lumen', 'halcyon']) {
  test(`fallback: "${text}" never names a retired demo`, async () => {
    const body = await ask(text);
    assert.doesNotMatch(body.reply, /Palmview|Lumen|Halcyon/i);
  });
}

test('fallback: "how much?" gets the price answer', async () => {
  const body = await ask('how much?');
  assert.match(body.reply, /fixed price/);
  assert.equal(body.link.href, '/contact');
});

test('fallback: "hi" gets the greeting', async () => {
  const body = await ask('hi');
  assert.match(body.reply, /^Hello, so nice to meet you/);
  assert.equal(body.link, null);
});

// Other words that used to match inside longer words
const WORD_CASES = [
  ['Who is the founder of MANGOS?', /B\.Tech in Automation and Robotics/, '/about'],
  ['We have a whole site already', /^Great question!/, null],
  ['Both of us run a bakery', /^Great question!/, null],
  ['I want to update my database', /^Great question!/, null],
  ['Can we get a quote?', /fixed price/, '/contact'],
  ['How does the process work?', /nice and simple/, '/#process'],
  ['Please email me', /awin@mangos\.click/, '/contact'],
  ['Do you do SEO?', /SEO basics/, '/#faq'],
  ['What are your terms?', /Terms of Service/, '/terms'],
  ['Where is your privacy policy?', /Privacy Policy/, '/privacy'],
];
for (const [text, re, href] of WORD_CASES) {
  test(`fallback: "${text}" goes to the right answer`, async () => {
    const body = await ask(text);
    assert.match(body.reply, re);
    assert.equal(body.link && body.link.href, href);
  });
}

// Offline answers may only state facts from api/knowledge.md, and stay positive
const NEGATIVE = /can't|can not|cannot|don't|sorry|unfortunately/i;

test('fallback: clinic answer matches how the clinic demo takes bookings', async () => {
  const body = await ask('dental clinic');
  assert.match(body.reply, /Hushwell\*{0,2}[^.]*WhatsApp or online/);
  assert.doesNotMatch(body.reply, /online or on WhatsApp/);
  assert.match(body.reply, /\*\*/);
  assert.doesNotMatch(body.reply, NEGATIVE);
});

test('fallback: edit answer says business sites come with a simple editor', async () => {
  const body = await ask('Can I edit it myself?');
  assert.match(body.reply, /simple editor for text and images/);
  assert.doesNotMatch(body.reply, /edit text and photos yourself/);
  assert.match(body.reply, /\*\*/);
  assert.doesNotMatch(body.reply, NEGATIVE);
});

test('fallback: privacy answer is a neutral pointer to the Privacy Policy', async () => {
  const body = await ask('Where is your privacy policy?');
  assert.match(body.reply, /Privacy Policy/);
  assert.doesNotMatch(body.reply, /collect/);
  assert.doesNotMatch(body.reply, NEGATIVE);
  assert.equal(body.link.href, '/privacy');
});

// Groq path: fetch is stubbed, so the real API is never called
const MODEL_1 = 'openai/gpt-oss-120b';
const MODEL_2 = 'openai/gpt-oss-20b';
const groqReply = (reply, finish = 'stop') => ({
  ok: true,
  status: 200,
  json: async () => ({ choices: [{ finish_reason: finish, message: { content: JSON.stringify({ reply, link: 'none', highlights: [] }) } }] }),
});
const groqError = (status) => ({ ok: false, status, text: async () => 'stub error ' + status });

// Stubs fetch with one step per call (a response, or an Error to reject with); returns the models asked
function stubGroq(t, steps) {
  const models = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    models.push(JSON.parse(init.body).model);
    const step = steps[models.length - 1];
    if (!step) throw new Error('unexpected extra fetch');
    if (step instanceof Error) throw step;
    return step;
  });
  t.mock.method(console, 'error', () => {});
  return models;
}

for (const status of [429, 498, 500, 502, 503]) {
  test(`groq: ${status} on the first model tries the second model`, async (t) => {
    const models = stubGroq(t, [groqError(status), groqReply('Hi from model two')]);
    const { status: code, body } = await call(load('fake-key'), 'how much?');
    assert.equal(code, 200);
    assert.equal(body.reply, 'Hi from model two');
    assert.deepEqual(models, [MODEL_1, MODEL_2]);
  });
}

test('groq: a network error (no status) tries the second model', async (t) => {
  const models = stubGroq(t, [new TypeError('fetch failed'), groqReply('Hi from model two')]);
  const { body } = await call(load('fake-key'), 'how much?');
  assert.equal(body.reply, 'Hi from model two');
  assert.deepEqual(models, [MODEL_1, MODEL_2]);
});

for (const status of [400, 401, 403, 404, 413, 422]) {
  test(`groq: ${status} goes offline after one fetch`, async (t) => {
    const models = stubGroq(t, [groqError(status), groqReply('should not be used')]);
    const { status: code, body } = await call(load('fake-key'), 'how much?');
    assert.equal(code, 200);
    assert.match(body.reply, /fixed price/);
    assert.deepEqual(models, [MODEL_1]);
  });
}

test('groq: both models failing goes offline', async (t) => {
  const models = stubGroq(t, [groqError(503), groqError(503)]);
  const { body } = await call(load('fake-key'), 'how much?');
  assert.match(body.reply, /fixed price/);
  assert.deepEqual(models, [MODEL_1, MODEL_2]);
});

test('groq: finish_reason other than stop is logged and tries the second model', async (t) => {
  const models = stubGroq(t, [groqReply('cut off', 'length'), groqReply('Hi from model two')]);
  const { body } = await call(load('fake-key'), 'how much?');
  assert.equal(body.reply, 'Hi from model two');
  assert.deepEqual(models, [MODEL_1, MODEL_2]);
  const line = console.error.mock.calls.map((c) => c.arguments.join(' ')).find((l) => l.includes('length'));
  assert.ok(line, 'expected a log line with the finish_reason');
  assert.match(line, /^\[chat\] /);
  assert.ok(line.includes(MODEL_1));
});

// Abuse guard: a browser always sends Origin on a POST, so it has to be there and match the host
test('origin: a request with no Origin header is rejected with 403', async () => {
  const { status } = await call(offlineChat, 'hi', { origin: undefined });
  assert.equal(status, 403);
});

test('origin: a foreign Origin is rejected with 403', async () => {
  const { status } = await call(offlineChat, 'hi', { origin: 'https://evil.example' });
  assert.equal(status, 403);
});

test('origin: a malformed Origin is rejected with 403, not thrown', async () => {
  for (const origin of ['null', 'not a url', '']) {
    const { status } = await call(offlineChat, 'hi', { origin });
    assert.equal(status, 403, `origin "${origin}"`);
  }
});

test('origin: a matching Origin is accepted', async () => {
  const { status, body } = await call(offlineChat, 'hi', { origin: 'http://localhost:4173' });
  assert.equal(status, 200);
  assert.ok(body.reply);
});

// Word-ending variants that the word boundaries must still accept
const VARIANT_CASES = [
  ['Is it editable?', /simple editor/],
  ['Can I get it edited later?', /simple editor/],
  ['I emailed you yesterday', /awin@mangos\.click/],
  ['I am emailing you now', /awin@mangos\.click/],
  ['How does it work?', /nice and simple/],
  ['How do you work?', /nice and simple/],
  ['What is the timeline?', /live in about two weeks/],
  ['how soon can it be ready', /live in about two weeks/],
  ["what's the turnaround", /live in about two weeks/],
];
for (const [text, re] of VARIANT_CASES) {
  test(`fallback: "${text}" gets the matching answer`, async () => {
    assert.match((await ask(text)).reply, re);
  });
}

// Automation is not a service: these get a positive, website-focused answer and the contact page
const AUTOMATION_CASES = [
  'Do you do automation for clinics?',
  'Can you send appointment reminders for my dental clinic?',
  'I need no-show reminders for my clinic',
  'patient follow-ups after consultation',
  'I run a clinic. Do you do automation?',
  'follow up with my patients',
  'Can you build a chatbot?',
  'what automation is coming?',
  'Do you set up AI agents?',
  'Can you automate my workflow?',
  'Do you do recall messages?',
  'Can you add a chatbot to my website?',
];
for (const text of AUTOMATION_CASES) {
  test(`fallback: "${text}" gets the website-focused answer`, async () => {
    const body = await ask(text);
    assert.match(body.reply, /websites/i);
    assert.match(body.reply, /\*\*WhatsApp us\*\*|\*\*[^*]*call back\*\*/);
    assert.match(body.reply, /\+91 6238486584/);
    assert.doesNotMatch(body.reply, /coming soon|automat|first in line/i);
    assert.doesNotMatch(body.reply, NEGATIVE);
    assert.equal(body.link && body.link.href, '/contact');
  });
}

// Everyday wording and founder questions that must not be read as an automation request
const GREAT = [/^Great question!/, null];
const FOUNDER = [/^MANGOS was started by \*\*Awin\*\*/, '/about'];
const NOT_AUTOMATION_CASES = [
  ['Will you follow up after the website is live?', ...GREAT],
  ['Do you follow up after launch?', ...GREAT],
  ['Can you remind me how long it takes?', /live in about two weeks/, '/#faq'],
  ['Did Awin study automation?', ...FOUNDER],
  ['Do you have a B.Tech in Automation?', ...FOUNDER],
  ['Who is the founder? Does he do AI?', ...FOUNDER],
  // A website or site in the message means they are asking about a website (chatbots are the exception)
  ['I want a website for my AI startup', ...GREAT],
  ['Do you build websites for automation companies?', ...GREAT],
  ['Do you use AI to build sites?', ...GREAT],
  ['Are you a bot?', ...GREAT],
  ['I sell product recalls insurance', ...GREAT],
  ['I want online booking with reminders for my salon website', ...GREAT],
];
for (const [text, re, href] of NOT_AUTOMATION_CASES) {
  test(`fallback: "${text}" is not treated as automation`, async () => {
    const body = await ask(text);
    assert.doesNotMatch(body.reply, /thinking ahead/);
    assert.match(body.reply, re);
    assert.equal(body.link && body.link.href, href);
  });
}

test('fallback: "my patients need a follow up" gets the website-focused answer', async () => {
  const body = await ask('my patients need a follow up');
  assert.match(body.reply, /thinking ahead/);
  assert.equal(body.link.href, '/contact');
});

test('fallback: "I am a real estate agent" still gets Velmora', async () => {
  assert.equal((await ask('I am a real estate agent')).link.href, '/websites#velmora');
});

const CLINIC_WEBSITE_CASES = [
  'I run a dental clinic, do you build websites?',
  'I run a dental clinic and want a website with automatic booking',
  'Do you automate dental websites?',
];
for (const text of CLINIC_WEBSITE_CASES) {
  test(`fallback: "${text}" still gets the Hushwell demo`, async () => {
    const body = await ask(text);
    assert.match(body.reply, /Hushwell/);
    assert.equal(body.link.href, '/websites#hushwell');
  });
}

// Founder questions get Awin's background, never the generic studio answer
const FOUNDER_CASES = ['Who is the founder?', 'Tell me about Awin', 'who started mangos', 'Who owns MANGOS?', 'Who is the owner of MANGOS?'];
for (const text of FOUNDER_CASES) {
  test(`fallback: "${text}" gets the founder answer`, async () => {
    const body = await ask(text);
    assert.match(body.reply, /Awin/);
    assert.match(body.reply, /B\.Tech in Automation and Robotics/);
    assert.equal(body.link && body.link.href, '/about');
    assert.doesNotMatch(body.reply, NEGATIVE);
  });
}

// The founder answer only jumps the queue for questions about MANGOS's own founder
const VISITOR_CASES = [
  ["I'm the founder of a startup, how long does it take?", /live in about two weeks/, '/#faq'],
  ['who made the Hushwell demo', /Hushwell/, '/websites#hushwell'],
];
for (const [text, re, href] of VISITOR_CASES) {
  test(`fallback: "${text}" does not get the founder answer`, async () => {
    const body = await ask(text);
    assert.match(body.reply, re);
    assert.doesNotMatch(body.reply, /B\.Tech/);
    assert.equal(body.link && body.link.href, href);
  });
}

for (const text of ['I am a shop owner', "I'm the owner of a cafe"]) {
  test(`fallback: "${text}" does not get the founder answer`, async () => {
    assert.doesNotMatch((await ask(text)).reply, /B\.Tech/);
  });
}

test('knowledge: founder facts are in api/knowledge.md', () => {
  const facts = require('node:fs').readFileSync(path.join(__dirname, '..', 'api', 'knowledge.md'), 'utf8');
  assert.match(facts, /## Founder/);
  assert.match(facts, /B\.Tech in Automation and Robotics/);
});

test('knowledge: no automation section and nothing "coming soon"', () => {
  const facts = require('node:fs').readFileSync(path.join(__dirname, '..', 'api', 'knowledge.md'), 'utf8');
  assert.doesNotMatch(facts, /## Automation/);
  assert.doesNotMatch(facts, /coming soon/i);
});

test('pages: the bot source never names /automation', () => {
  const src = require('node:fs').readFileSync(CHAT, 'utf8');
  assert.doesNotMatch(src, /\/automation/);
});

test('groq: /automation is not an allowed link and the prompt is websites only', async (t) => {
  let sent;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    sent = JSON.parse(init.body);
    const content = JSON.stringify({ reply: 'Hello there', link: '/automation', highlights: [] });
    return { ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content } }] }) };
  });
  const { body } = await call(load('fake-key'), 'hi');
  assert.equal(body.link, null);
  assert.ok(!sent.response_format.json_schema.schema.properties.link.enum.includes('/automation'));
  const system = sent.messages[0].content;
  assert.match(system, /focuses on websites only/);
  assert.doesNotMatch(system, /Things that are coming soon|Automation page|## Automation/);
  const rule = system.split('\n').find((line) => line.includes('focuses on websites only'));
  assert.match(rule, /never say we don't offer or don't do something/);
  assert.match(rule, /no negative wording at all/);
  assert.match(rule, /Never describe or offer chat widgets, chatbots, live chat, reminders or any feature that isn't in <knowledge>/);
  assert.match(rule, /only chat feature .* is the WhatsApp chat button on sites/);
});

// Daily cap counts Groq calls, not visitor requests (a retry is a second call)
test('cap: the daily cap counts each Groq call, so retries use it up faster', async (t) => {
  let fetches = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    fetches++;
    return JSON.parse(init.body).model === MODEL_1 ? groqError(503) : groqReply('Hi from model two');
  });
  t.mock.method(console, 'error', () => {});
  const handler = load('fake-key');
  for (let i = 0; i < 300; i++) assert.equal((await call(handler, 'how much?')).body.reply, 'Hi from model two');
  assert.equal(fetches, 600);

  const { body } = await call(handler, 'how much?');
  assert.equal(fetches, 600, 'no Groq call once the cap is reached');
  assert.match(body.reply, /fixed price/);
});
