// Tests for the WhatsApp Cloud API webhook (WhatsApp_Automation/webhook/), served at /api/whatsapp via the stub api/whatsapp.js.
// Run with `npm test`. No network: requests are mock Readable streams, nothing is sent to Meta.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { Readable, PassThrough } = require('node:stream');

const ROOT = path.join(__dirname, '..', '..');
const WEBHOOK = path.join(__dirname, '..', 'webhook');
const handler = require(path.join(WEBHOOK, 'handler.js'));
const handleModule = require(path.join(WEBHOOK, 'handle.js'));
const { parsePayload } = require(path.join(WEBHOOK, 'parse.js'));
const { createDedupe, shared: sharedDedupe } = require(path.join(WEBHOOK, 'dedupe.js'));
const { readRawBody, ReadTimeoutError } = require(path.join(WEBHOOK, 'body.js'));

const SECRET = 'test-app-secret';
const VERIFY = 'test-verify-token';
const MESSAGE_TEXT = 'Hello, my secret question about pricing';
const PHONE = '919876543210';

// ---- Fixtures (shape from WhatsApp_Automation/research/03-webhooks.md) ----

const wrap = (changes, entryId = 'WABA_ID') => ({ id: entryId, changes });
const payload = (entries) => ({ object: 'whatsapp_business_account', entry: entries });
const metadata = { display_phone_number: '15550001111', phone_number_id: 'PHONE_ID' };

const incomingText = (id = 'wamid.IN1') => ({
  field: 'messages',
  value: {
    messaging_product: 'whatsapp',
    metadata,
    contacts: [{ profile: { name: 'Asha' }, wa_id: PHONE, user_id: 'US.1234' }],
    messages: [{ from: PHONE, from_user_id: 'US.1234', id, timestamp: '1700000000', type: 'text', text: { body: MESSAGE_TEXT } }],
  },
});

const statusChange = (id, status, extra = {}) => ({
  field: 'messages',
  value: {
    messaging_product: 'whatsapp',
    metadata,
    statuses: [{ id, status, timestamp: '1700000050', recipient_id: PHONE, recipient_user_id: 'US.1234', ...extra }],
  },
});

const failedStatus = (id) => statusChange(id, 'failed', { errors: [{ code: 131026, title: 'Message undeliverable' }] });

// ---- Helpers ----

// Pass `undefined` explicitly to unset a variable (a destructuring default would swallow it)
function setEnv(overrides = {}) {
  const verify = 'verify' in overrides ? overrides.verify : VERIFY;
  const secret = 'secret' in overrides ? overrides.secret : SECRET;
  if (verify === undefined) delete process.env.WA_VERIFY_TOKEN; else process.env.WA_VERIFY_TOKEN = verify;
  if (secret === undefined) delete process.env.WA_APP_SECRET; else process.env.WA_APP_SECRET = secret;
}

const sign = (raw, secret = SECRET) => 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');

function makeReq({ method = 'POST', url = '/api/whatsapp', headers = {}, body = Buffer.alloc(0) } = {}) {
  const req = Readable.from([Buffer.from(body)]);
  req.method = method;
  req.url = url;
  req.headers = headers;
  return req;
}

// Runs the handler and resolves to { status, headers, body }
async function run(req) {
  const res = {
    statusCode: 0,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(chunk) { this.body = chunk === undefined ? '' : String(chunk); },
  };
  await handler(req, res);
  return { status: res.statusCode, headers: res.headers, body: res.body };
}

const handshakeUrl = (params) => '/api/whatsapp?' + new URLSearchParams(params).toString();

const handshake = (params) => run(makeReq({ method: 'GET', url: handshakeUrl(params) }));

function post(body, headerOverrides) {
  const raw = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const headers = { 'content-type': 'application/json', 'x-hub-signature-256': sign(raw), ...headerOverrides };
  for (const key of Object.keys(headers)) if (headers[key] === undefined) delete headers[key];
  return run(makeReq({ headers, body: raw }));
}

// Captures everything the code logs while fn runs
async function captureLogs(fn) {
  const lines = [];
  const originals = {};
  for (const level of ['log', 'info', 'warn', 'error']) {
    originals[level] = console[level];
    console[level] = (...args) => lines.push({ level, text: args.map(String).join(' ') });
  }
  try { await fn(); } finally { Object.assign(console, originals); }
  return lines;
}

// Swaps handle.handleEvent for impl while fn runs (the handler calls it through the module object)
async function withHandler(impl, fn) {
  const original = handleModule.handleEvent;
  handleModule.handleEvent = impl;
  try { return await fn(); } finally { handleModule.handleEvent = original; }
}

// Short stable reference of a message id, as handle.js logs it
const refOf = (id) => crypto.createHash('sha256').update(id).digest('hex').slice(0, 12);

// A request whose body must NOT be read: counts how often the stream is pulled
function unreadReq(options) {
  const state = { reads: 0 };
  const req = new Readable({ read() { state.reads++; this.push(null); } });
  return { req: Object.assign(req, { method: 'POST', url: '/api/whatsapp', headers: {}, ...options }), state };
}

const VALID_LOOKING_SIGNATURE = 'sha256=' + 'a'.repeat(64);

test.beforeEach(() => {
  setEnv();
  sharedDedupe.clear();
});

// ---- GET: handshake ----

test('handshake: valid token echoes the challenge as plain text with nosniff', async () => {
  const res = await handshake({ 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY, 'hub.challenge': 'abc_123-XYZ' });

  assert.equal(res.status, 200);
  assert.equal(res.body, 'abc_123-XYZ');
  assert.equal(res.headers['content-type'], 'text/plain; charset=utf-8');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
});

test('handshake: wrong token gets 403 with no detail', async () => {
  const res = await handshake({ 'hub.mode': 'subscribe', 'hub.verify_token': 'nope', 'hub.challenge': 'abc' });

  assert.equal(res.status, 403);
  assert.doesNotMatch(res.body, /token|abc/i);
});

test('handshake: token of a different length gets 403 without throwing', async () => {
  const res = await handshake({ 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY + 'x', 'hub.challenge': 'abc' });

  assert.equal(res.status, 403);
});

test('handshake: missing WA_VERIFY_TOKEN gets 403 even if the request sends an empty token', async () => {
  setEnv({ verify: undefined });

  const res = await handshake({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': 'abc' });

  assert.equal(res.status, 403);
});

test('handshake: empty WA_VERIFY_TOKEN gets 403', async () => {
  setEnv({ verify: '' });

  const res = await handshake({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': 'abc' });

  assert.equal(res.status, 403);
});

test('handshake: mode other than subscribe gets 403', async () => {
  const res = await handshake({ 'hub.mode': 'unsubscribe', 'hub.verify_token': VERIFY, 'hub.challenge': 'abc' });

  assert.equal(res.status, 403);
});

test('handshake: missing parameters get 403', async () => {
  const res = await run(makeReq({ method: 'GET', url: '/api/whatsapp' }));

  assert.equal(res.status, 403);
});

test('handshake: challenge with unsafe characters gets 400 and is not reflected', async () => {
  const res = await handshake({ 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY, 'hub.challenge': '<script>alert(1)</script>' });

  assert.equal(res.status, 400);
  assert.doesNotMatch(res.body, /script/);
});

test('handshake: missing or over-long challenge gets 400', async () => {
  const base = { 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY };

  const missing = await handshake(base);
  const tooLong = await handshake({ ...base, 'hub.challenge': 'a'.repeat(257) });
  const maxLength = await handshake({ ...base, 'hub.challenge': 'a'.repeat(256) });

  assert.equal(missing.status, 400);
  assert.equal(tooLong.status, 400);
  assert.equal(maxLength.status, 200);
});

// ---- POST: signature and body ----

test('POST: valid signature gets 200 EVENT_RECEIVED', async () => {
  const res = await post(payload([wrap([incomingText()])]));

  assert.equal(res.status, 200);
  assert.equal(res.body, 'EVENT_RECEIVED');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
});

test('POST: wrong signature gets 401', async () => {
  const raw = JSON.stringify(payload([wrap([incomingText()])]));

  const res = await post(raw, { 'x-hub-signature-256': sign(raw, 'other-secret') });

  assert.equal(res.status, 401);
});

test('POST: signature is computed over the exact bytes, not re-serialised JSON', async () => {
  const raw = '{ "object" :  "whatsapp_business_account",\n "entry": [] }';

  const res = await post(raw);

  assert.equal(res.status, 200);
});

test('POST: missing signature header gets 401', async () => {
  const res = await post(payload([]), { 'x-hub-signature-256': undefined });

  assert.equal(res.status, 401);
});

test('POST: malformed signature headers get 401', async () => {
  const raw = JSON.stringify(payload([]));
  const good = sign(raw).slice('sha256='.length);
  const malformed = [
    good, // no prefix
    'sha1=' + good,
    'sha256=' + good.slice(1), // too short
    'sha256=' + good + '0', // too long
    'sha256=' + good.toUpperCase(), // not lowercase hex
    'sha256=' + 'z'.repeat(64),
    '',
  ];

  for (const header of malformed) {
    const res = await post(raw, { 'x-hub-signature-256': header });
    assert.equal(res.status, 401, `header ${JSON.stringify(header)}`);
  }
});

test('POST: missing WA_APP_SECRET fails closed with 500 and a clear log', async () => {
  setEnv({ secret: undefined });
  let res;

  const logs = await captureLogs(async () => { res = await post(payload([wrap([incomingText()])])); });

  assert.equal(res.status, 500);
  assert.ok(logs.some((l) => l.level === 'error' && /WA_APP_SECRET/.test(l.text)));
});

test('POST: body over 4 MB gets 413', async () => {
  const big = Buffer.alloc(4 * 1024 * 1024 + 1, 'a');

  const res = await run(makeReq({ headers: { 'x-hub-signature-256': sign(big) }, body: big }));

  assert.equal(res.status, 413);
  assert.equal(res.headers.connection, 'close');
});

test('POST: body of exactly 4 MB is read (then fails as invalid JSON, not 413)', async () => {
  const exact = Buffer.alloc(4 * 1024 * 1024, 'a');

  const res = await run(makeReq({ headers: { 'x-hub-signature-256': sign(exact) }, body: exact }));

  assert.equal(res.status, 400);
});

test('POST: oversized Content-Length gets 413 without needing the body', async () => {
  const res = await run(makeReq({ headers: { 'x-hub-signature-256': VALID_LOOKING_SIGNATURE, 'content-length': String(5 * 1024 * 1024) }, body: '{}' }));

  assert.equal(res.status, 413);
});

test('POST: stops reading once the cap is passed', async () => {
  const chunk = Buffer.alloc(1024 * 1024, 'a');
  let pulled = 0;
  async function* chunks() { for (let i = 0; i < 50; i++) { pulled++; yield chunk; } }
  const req = Readable.from(chunks(), { highWaterMark: 1 });
  Object.assign(req, { method: 'POST', url: '/api/whatsapp', headers: { 'x-hub-signature-256': VALID_LOOKING_SIGNATURE } });

  const res = await run(req);

  assert.equal(res.status, 413);
  assert.ok(pulled < 50, `read ${pulled} chunks`);
});

test('POST: invalid JSON with a valid signature gets 400', async () => {
  const res = await post('{not json');

  assert.equal(res.status, 400);
});

test('POST: JSON that is not an object gets 400', async () => {
  const res = await post('null');

  assert.equal(res.status, 400);
});

test('POST: other object types get 200 and are ignored', async () => {
  let handled = 0;

  const res = await withHandler(async () => { handled++; }, () => post({ object: 'page', entry: [wrap([incomingText()])] }));

  assert.equal(res.status, 200);
  assert.equal(res.body, 'EVENT_RECEIVED');
  assert.equal(handled, 0);
});

test('POST: never logs secrets, the raw body or the signature', async () => {
  const body = payload([wrap([incomingText()])]);
  const raw = JSON.stringify(body);

  const logs = await captureLogs(async () => { await post(body); await post(raw, { 'x-hub-signature-256': sign(raw, 'bad') }); });

  const all = logs.map((l) => l.text).join('\n');
  assert.ok(!all.includes(SECRET));
  assert.ok(!all.includes(VERIFY));
  assert.ok(!all.includes(sign(raw).slice(7)));
  assert.ok(!all.includes('wa_id'));
});

// ---- Methods ----

test('PUT gets 405 with Allow: GET, POST', async () => {
  const res = await run(makeReq({ method: 'PUT' }));

  assert.equal(res.status, 405);
  assert.equal(res.headers.allow, 'GET, POST');
});

test('DELETE and HEAD also get 405', async () => {
  const del = await run(makeReq({ method: 'DELETE' }));
  const head = await run(makeReq({ method: 'HEAD' }));

  assert.equal(del.status, 405);
  assert.equal(head.status, 405);
});

// ---- parse ----

test('parse: incoming text message becomes a flat message event', () => {
  const events = parsePayload(payload([wrap([incomingText()])]));

  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'message');
  assert.equal(events[0].id, 'wamid.IN1');
  assert.equal(events[0].from, 'US.1234');
  assert.equal(events[0].type, 'text');
  assert.equal(events[0].timestamp, '1700000000');
  assert.equal(events[0].phoneNumberId, 'PHONE_ID');
  assert.equal(events[0].text, MESSAGE_TEXT);
});

test('parse: delivered status becomes a status event with the BSUID recipient', () => {
  const events = parsePayload(payload([wrap([statusChange('wamid.OUT1', 'delivered')])]));

  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'status');
  assert.equal(events[0].id, 'wamid.OUT1');
  assert.equal(events[0].status, 'delivered');
  assert.equal(events[0].recipient, 'US.1234');
  assert.equal(events[0].timestamp, '1700000050');
  assert.equal(events[0].errors, undefined);
});

test('parse: failed status without contacts keeps its errors', () => {
  const events = parsePayload(payload([wrap([failedStatus('wamid.OUT2')])]));

  assert.equal(events.length, 1);
  assert.equal(events[0].status, 'failed');
  assert.deepEqual(events[0].errors, [{ code: 131026, title: 'Message undeliverable' }]);
});

test('parse: recipient falls back to recipient_id when there is no BSUID', () => {
  const change = statusChange('wamid.OUT3', 'sent', { recipient_user_id: undefined });

  const events = parsePayload(payload([wrap([change])]));

  assert.equal(events[0].recipient, PHONE);
});

test('parse: value.errors become error events', () => {
  const change = { field: 'messages', value: { metadata, errors: [{ code: 130429, title: 'Rate limit hit', message: 'details' }] } };

  const events = parsePayload(payload([wrap([change])]));

  assert.deepEqual(events.map((e) => [e.kind, e.code, e.title]), [['error', 130429, 'Rate limit hit']]);
});

test('parse: batches flatten every entry, change, message and status', () => {
  const twoMessages = incomingText('wamid.A');
  twoMessages.value.messages.push({ from: PHONE, id: 'wamid.B', timestamp: '1700000001', type: 'image' });
  const body = payload([
    wrap([twoMessages, statusChange('wamid.OUT4', 'read')], 'W1'),
    wrap([failedStatus('wamid.OUT5'), { field: 'account_update', value: {} }], 'W2'),
  ]);

  const events = parsePayload(body);

  assert.deepEqual(
    events.map((e) => `${e.kind}:${e.id || e.field}`),
    ['message:wamid.A', 'message:wamid.B', 'status:wamid.OUT4', 'status:wamid.OUT5', 'other:account_update'],
  );
  assert.equal(events[1].type, 'image');
  assert.equal(events[1].text, undefined);
});

test('parse: BSUID-only user without from still has an identifier', () => {
  const change = incomingText('wamid.BS');
  delete change.value.messages[0].from;

  const events = parsePayload(payload([wrap([change])]));

  assert.equal(events[0].from, 'US.1234');
});

test('parse: legacy message with only from uses from', () => {
  const change = incomingText('wamid.LG');
  delete change.value.messages[0].from_user_id;

  const events = parsePayload(payload([wrap([change])]));

  assert.equal(events[0].from, PHONE);
});

test('parse: unknown field becomes an other event', () => {
  const events = parsePayload(payload([wrap([{ field: 'template_category_update', value: { x: 1 } }])]));

  assert.deepEqual(events, [{ kind: 'other', field: 'template_category_update' }]);
});

test('parse: missing or wrongly typed fields never throw', () => {
  const broken = [
    undefined, null, 'text', 42, [], {},
    { entry: 'nope' },
    { entry: [null, 5, {}] },
    { entry: [{ changes: 'nope' }] },
    { entry: [{ changes: [null, {}, { field: 'messages' }, { field: 'messages', value: null }] }] },
    { entry: [{ changes: [{ field: 'messages', value: { messages: 'x', statuses: {}, errors: 7 } }] }] },
    { entry: [{ changes: [{ field: 'messages', value: { messages: [null, 1, {}], statuses: [null, {}] } }] }] },
  ];

  for (const input of broken) assert.doesNotThrow(() => parsePayload(input));
  assert.deepEqual(parsePayload(undefined), []);
});

test('parse: does not mutate its input', () => {
  const body = payload([wrap([incomingText(), failedStatus('wamid.X')])]);
  const before = JSON.stringify(body);

  parsePayload(body);

  assert.equal(JSON.stringify(body), before);
});

// ---- dedupe ----

test('dedupe: same message delivered twice is handled once', async () => {
  const handled = [];
  const body = payload([wrap([incomingText('wamid.DUP')])]);

  await withHandler(async (event) => { handled.push(event.id); }, async () => { await post(body); await post(body); });

  assert.deepEqual(handled, ['wamid.DUP']);
});

test('dedupe: a different status for the same message id is not a duplicate', async () => {
  const handled = [];

  await withHandler(async (event) => { handled.push(`${event.id}:${event.status}`); }, async () => {
    await post(payload([wrap([statusChange('wamid.S1', 'sent')])]));
    await post(payload([wrap([statusChange('wamid.S1', 'delivered')])]));
    await post(payload([wrap([statusChange('wamid.S1', 'delivered')])]));
  });

  assert.deepEqual(handled, ['wamid.S1:sent', 'wamid.S1:delivered']);
});

test('dedupe: duplicates inside one batch are handled once', async () => {
  const handled = [];
  const body = payload([wrap([incomingText('wamid.B1'), incomingText('wamid.B1')])]);

  await withHandler(async (event) => { handled.push(event.id); }, () => post(body));

  assert.deepEqual(handled, ['wamid.B1']);
});

test('dedupe: createDedupe stays bounded and forgets the oldest key first', () => {
  const dedupe = createDedupe(3);

  ['a', 'b', 'c', 'd'].forEach((key) => dedupe.seen(key));

  assert.equal(dedupe.size(), 3);
  assert.equal(dedupe.seen('d'), true);
  assert.equal(dedupe.seen('a'), false); // evicted, so it counts as new again
});

test('dedupe: first sighting returns false, repeat returns true', () => {
  const dedupe = createDedupe(10);

  assert.equal(dedupe.seen('k'), false);
  assert.equal(dedupe.seen('k'), true);
});

// ---- handle and error behaviour ----

test('handler error still returns 200 EVENT_RECEIVED and logs an error', async () => {
  let res;

  const logs = await withHandler(async () => { throw new Error('boom'); }, () => captureLogs(async () => {
    res = await post(payload([wrap([incomingText('wamid.ERR')])]));
  }));

  assert.equal(res.status, 200);
  assert.equal(res.body, 'EVENT_RECEIVED');
  assert.ok(logs.some((l) => l.level === 'error' && /boom/.test(l.text)));
});

test('handler error on one event does not stop the rest of the batch', async () => {
  const handled = [];
  const impl = async (event) => {
    if (event.id === 'wamid.E1') throw new Error('boom');
    handled.push(event.id);
  };

  await withHandler(impl, () => captureLogs(() => post(payload([wrap([incomingText('wamid.E1'), incomingText('wamid.E2')])]))));

  assert.deepEqual(handled, ['wamid.E2']);
});

test('log line never contains the message text, phone number or user id', async () => {
  const body = payload([wrap([incomingText('wamid.LOG'), statusChange('wamid.LOG2', 'delivered'), failedStatus('wamid.LOG3')])]);

  const logs = await captureLogs(() => post(body));

  const all = logs.map((l) => l.text).join('\n');
  assert.ok(logs.length > 0, 'something is logged');
  assert.ok(!all.includes(MESSAGE_TEXT));
  assert.ok(!all.includes('pricing'));
  assert.ok(!all.includes(PHONE));
  assert.ok(!all.includes('US.1234'));
  assert.ok(!all.includes('Asha'));
  assert.ok(!all.includes('wamid.LOG'));
  assert.ok(all.includes(`ref=${refOf('wamid.LOG')}`));
});

test('handleEvent logs one compact line per event with kind, type or status, id and error code', async () => {
  const events = parsePayload(payload([wrap([
    incomingText('wamid.L1'),
    failedStatus('wamid.L2'),
    { field: 'messages', value: { errors: [{ code: 131000, title: 'Something went wrong' }] } },
    { field: 'account_update', value: {} },
  ])]));

  const logs = await captureLogs(async () => { for (const event of events) await handleModule.handleEvent(event); });

  assert.equal(logs.length, 4);
  assert.ok(logs.every((l) => !l.text.includes('\n')));
  assert.match(logs[0].text, new RegExp(`message.*text.*ref=${refOf('wamid.L1')}`));
  assert.match(logs[1].text, new RegExp(`status.*failed.*ref=${refOf('wamid.L2')}.*131026`));
  assert.match(logs[2].text, /error.*131000/);
  assert.match(logs[3].text, /other.*account_update/);
});

test('POST: a request stream that errors gets 400', async () => {
  const req = new Readable({ read() { this.destroy(new Error('socket hang up')); } });
  Object.assign(req, { method: 'POST', url: '/api/whatsapp', headers: { 'x-hub-signature-256': VALID_LOOKING_SIGNATURE } });

  const res = await run(req);

  assert.equal(res.status, 400);
});

test('dedupe: events without an id are never treated as duplicates', async () => {
  const handled = [];
  const noId = incomingText();
  delete noId.value.messages[0].id;
  const body = payload([wrap([noId, { field: 'messages', value: { errors: [{ code: 1 }] } }])]);

  await withHandler(async (event) => { handled.push(event.kind); }, async () => { await post(body); await post(body); });

  assert.deepEqual(handled, ['message', 'error', 'message', 'error']);
});

// ---- Meta's own example payloads, verbatim from developers.facebook.com/documentation/
// business-messaging/whatsapp/webhooks/reference/messages (read 2026-12-02) ----

const META_TEXT_EXAMPLE = '{"object":"whatsapp_business_account","entry":[{"id":"102290129340398","changes":[{"value":{"messaging_product":"whatsapp","metadata":{"display_phone_number":"15550783881","phone_number_id":"106540352242922"},"contacts":[{"profile":{"name":"Sheena Nelson"},"wa_id":"16505551234","user_id":"US.13491208655302741918"}],"messages":[{"from":"16505551234","from_user_id":"US.13491208655302741918","id":"wamid.HBgLMTY1MDM4Nzk0MzkVAgASGBQzQTRBNjU5OUFFRTAzODEwMTQ0RgA=","timestamp":"1749416383","type":"text","text":{"body":"Does it come in another color?"}}]},"field":"messages"}]}]}';
const META_STATUS_EXAMPLE = '{"object":"whatsapp_business_account","entry":[{"id":"102290129340398","changes":[{"value":{"messaging_product":"whatsapp","metadata":{"display_phone_number":"15550783881","phone_number_id":"106540352242922"},"contacts":[{"profile":{"name":"Sheena Nelson"},"wa_id":"16505551234","user_id":"US.13491208655302741918"}],"statuses":[{"id":"wamid.HBgLMTY1MDM4Nzk0MzkVAgARGBI3MTE5MjVBOTE3MDk5QUVFM0YA","status":"delivered","timestamp":"1750263773","recipient_id":"16505551234","recipient_user_id":"US.13491208655302741918","conversation":{"id":"6ceb9d929c9bdc4f90e967a32f8639b4","origin":{"type":"service"}},"pricing":{"billable":true,"pricing_model":"CBP","category":"service"}}]},"field":"messages"}]}]}';

test('Meta docs example: incoming text message parses to one message event', () => {
  const events = parsePayload(JSON.parse(META_TEXT_EXAMPLE));
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'message');
  assert.equal(events[0].id, 'wamid.HBgLMTY1MDM4Nzk0MzkVAgASGBQzQTRBNjU5OUFFRTAzODEwMTQ0RgA=');
  assert.equal(events[0].from, 'US.13491208655302741918');
  assert.equal(events[0].type, 'text');
  assert.equal(events[0].text, 'Does it come in another color?');
  assert.equal(events[0].phoneNumberId, '106540352242922');
});

test('Meta docs example: delivered status parses to one status event', () => {
  const events = parsePayload(JSON.parse(META_STATUS_EXAMPLE));
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'status');
  assert.equal(events[0].status, 'delivered');
  assert.equal(events[0].recipient, 'US.13491208655302741918');
});

test('Meta docs example: signed POST of the real payload gets 200 EVENT_RECEIVED', async () => {
  const res = await post(META_TEXT_EXAMPLE);

  assert.equal(res.status, 200);
  assert.equal(res.body, 'EVENT_RECEIVED');
});

test('logs never contain a wamid or the phone number hidden inside it (Meta examples)', async () => {
  const textId = JSON.parse(META_TEXT_EXAMPLE).entry[0].changes[0].value.messages[0].id;
  const statusId = JSON.parse(META_STATUS_EXAMPLE).entry[0].changes[0].value.statuses[0].id;
  assert.match(Buffer.from(textId.slice(5), 'base64').toString('latin1'), /16503879439/, 'fixture really embeds the number');

  const logs = await captureLogs(async () => { await post(META_TEXT_EXAMPLE); await post(META_STATUS_EXAMPLE); });

  const all = logs.map((l) => l.text).join('\n');
  assert.ok(logs.length >= 2);
  assert.ok(!all.includes(textId));
  assert.ok(!all.includes(statusId));
  assert.ok(!all.includes('HBgLMTY1MDM4Nzk0MzkV'), 'no piece of the base64 id');
  assert.ok(!all.includes('16503879439'));
  assert.ok(all.includes(`ref=${refOf(textId)}`));
});

// ---- review fixes ----

test('POST: missing or malformed signature is rejected with 401 before the body is read', async () => {
  const cases = [undefined, 'garbage', 'sha256=' + 'A'.repeat(64)];

  for (const header of cases) {
    const { req, state } = unreadReq({ headers: header === undefined ? {} : { 'x-hub-signature-256': header } });
    const res = await run(req);
    assert.equal(res.status, 401);
    assert.equal(state.reads, 0, `body read for header ${header}`);
  }
});

test('POST: missing WA_APP_SECRET is rejected with 500 before the body is read', async () => {
  setEnv({ secret: undefined });
  const { req, state } = unreadReq({ headers: { 'x-hub-signature-256': VALID_LOOKING_SIGNATURE } });

  let res;
  await captureLogs(async () => { res = await run(req); });

  assert.equal(res.status, 500);
  assert.equal(state.reads, 0);
});

test('405 path does not read the body', async () => {
  const { req, state } = unreadReq({ method: 'PUT' });

  const res = await run(req);

  assert.equal(res.status, 405);
  assert.equal(state.reads, 0);
});

test('readRawBody: a body that never finishes rejects with ReadTimeoutError', async () => {
  const req = new Readable({ read() {} }); // never pushes, never ends
  req.headers = {};

  await assert.rejects(readRawBody(req, 1024, 20), ReadTimeoutError);
});

test('readRawBody: a body that finishes in time resolves', async () => {
  const req = Readable.from([Buffer.from('ab'), Buffer.from('cd')]);
  req.headers = {};

  const raw = await readRawBody(req, 1024, 50);

  assert.equal(raw.toString(), 'abcd');
});

test('POST: a body that never finishes gets 408 after the read timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const req = new Readable({ read() {} });
  Object.assign(req, { method: 'POST', url: '/api/whatsapp', headers: { 'x-hub-signature-256': VALID_LOOKING_SIGNATURE } });

  const pending = run(req);
  t.mock.timers.tick(10_000);
  const res = await pending;

  assert.equal(res.status, 408);
});

test('POST: works with the Vercel shim (original stream drained, data/end replayed through req.on only)', async () => {
  const raw = Buffer.from(JSON.stringify(payload([wrap([incomingText('wamid.SHIM')])])));
  const original = Readable.from([]);
  await new Promise((resolve) => { original.on('end', resolve); original.resume(); }); // already drained by the platform
  const replay = new PassThrough();
  replay.end(raw);
  const forbidden = (name) => () => { throw new Error(`${name} is not available on the shim`); };
  Object.assign(original, {
    method: 'POST',
    url: '/api/whatsapp',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(raw) },
    on(event, listener) { replay.on(event, listener); return original; },
    addListener(event, listener) { replay.on(event, listener); return original; },
    removeListener(event, listener) { replay.removeListener(event, listener); return original; },
    once: forbidden('once'),
    pipe: forbidden('pipe'),
    read: forbidden('read'),
    [Symbol.asyncIterator]: forbidden('for await'),
  });
  const handled = [];

  const res = await withHandler(async (event) => { handled.push(event.id); }, () => run(original));

  assert.equal(res.status, 200);
  assert.deepEqual(handled, ['wamid.SHIM']);
});

test('parse: hostile field types are dropped instead of being trusted', () => {
  const hostile = { toString: 1 };
  const change = {
    field: 'messages',
    value: {
      metadata: { phone_number_id: hostile },
      messages: [{ id: hostile, from: ['x'], from_user_id: hostile, type: hostile, timestamp: hostile, text: { body: hostile } }],
      statuses: [{ id: hostile, status: hostile, recipient_user_id: hostile, recipient_id: 5, timestamp: 7, errors: 'x' }],
      errors: [{ code: hostile, title: 5 }, { code: 131000, title: 'ok' }, { code: Infinity }],
    },
  };

  const events = parsePayload(payload([wrap([change, { field: hostile, value: {} }])]));

  const [message, status, bad, good, infinite, other] = events;
  assert.deepEqual([message.id, message.from, message.type, message.timestamp, message.phoneNumberId, message.text], new Array(6).fill(undefined));
  assert.deepEqual([status.id, status.status, status.recipient, status.timestamp, status.errors], new Array(5).fill(undefined));
  assert.deepEqual([bad.code, bad.title], [undefined, undefined]);
  assert.deepEqual([good.code, good.title], [131000, 'ok']);
  assert.equal(infinite.code, undefined);
  assert.deepEqual(other, { kind: 'other', field: undefined });
});

test('POST: hostile field types do not break the batch (later events are still handled)', async () => {
  const body = '{"object":"whatsapp_business_account","entry":[{"changes":[{"field":"messages","value":{"messages":[{"id":{"toString":1},"type":{"toString":1}},{"id":"wamid.AFTER","type":"text"}],"statuses":[{"id":{"toString":1},"status":{"toString":1}}]}}]}]}';
  const handled = [];

  const res = await withHandler(async (event) => { handled.push(event.id); }, () => post(body));

  assert.equal(res.status, 200);
  assert.ok(handled.includes('wamid.AFTER'));
});

test('dedupe: a key can be forgotten', () => {
  const dedupe = createDedupe(10);
  dedupe.seen('k');

  dedupe.forget('k');

  assert.equal(dedupe.seen('k'), false);
});

test('dedupe: when handling fails, the next delivery of the same id is processed', async () => {
  const handled = [];
  let attempts = 0;
  const impl = async (event) => {
    attempts++;
    if (attempts === 1) throw new Error('first try fails');
    handled.push(event.id);
  };
  const body = payload([wrap([incomingText('wamid.RETRY')])]);

  await withHandler(impl, () => captureLogs(async () => { await post(body); await post(body); await post(body); }));

  assert.deepEqual(handled, ['wamid.RETRY']); // retried once after the failure, then deduped
});

test('handshake: odd URLs do not cause a 500', async () => {
  const weird = ['//', '/', '', '/?', '//?%', '/api/whatsapp?hub.mode=%E0%A4%A'];

  for (const url of weird) {
    const res = await run(makeReq({ method: 'GET', url }));
    assert.equal(res.status, 403, `url ${JSON.stringify(url)}`);
  }
});

test('handshake: still works when the path is odd but the query is valid', async () => {
  const query = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY, 'hub.challenge': 'ok1' });

  const res = await run(makeReq({ method: 'GET', url: '//?' + query }));

  assert.equal(res.status, 200);
  assert.equal(res.body, 'ok1');
});

test('the Vercel entry point api/whatsapp.js re-exports the real handler', () => {
  const entry = require(path.join(ROOT, 'api', 'whatsapp.js'));

  assert.equal(entry, handler);
});
