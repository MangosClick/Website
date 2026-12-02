// WhatsApp Cloud API webhook, served at /api/whatsapp (api/whatsapp.js re-exports this file).
//   GET  = Meta's verification handshake (hub.* query parameters)
//   POST = event notifications, authenticated by the X-Hub-Signature-256 HMAC over the raw body
// Env vars are read per request. Helpers sit next to this file in WhatsApp_Automation/webhook/.
const { checkHandshake, hasSignatureFormat, isValidSignature } = require('./verify');
const { readRawBody, BodyTooLargeError, ReadTimeoutError } = require('./body');
const { parsePayload } = require('./parse');
const { shared: dedupe, eventKey } = require('./dedupe');
const handle = require('./handle'); // called as handle.handleEvent so it can be swapped in tests

const WABA_OBJECT = 'whatsapp_business_account';

function send(res, status, body = '', extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  for (const [name, value] of Object.entries(extraHeaders)) res.setHeader(name, value);
  res.end(body);
}

function handleGet(req, res) {
  // Parse only the query part: the path can be anything (e.g. '//') and must never make this throw
  const params = new URLSearchParams(String(req.url || '').split('?')[1] || '');
  const result = checkHandshake(params, process.env.WA_VERIFY_TOKEN);
  return send(res, result.status, result.status === 200 ? result.challenge : '');
}

// One bad event must not stop the rest of the batch, and must not make Meta retry.
// If handling fails the key is forgotten, so a later retry of the same event is processed.
async function processEvent(event) {
  let key = null;
  try {
    key = eventKey(event);
    if (key && dedupe.seen(key)) return;
    await handle.handleEvent(event);
  } catch (err) {
    if (key) dedupe.forget(key);
    console.error('[whatsapp] handler failed:', err && err.name, err && err.message);
  }
}

async function processPayload(payload) {
  if (payload.object !== WABA_OBJECT) {
    console.info('[whatsapp] ignored payload with unexpected object type');
    return;
  }
  for (const event of parsePayload(payload)) await processEvent(event);
}

// Cheap rejections that need no body: fail closed without a secret, bad signature header shape
function statusBeforeRead(req) {
  if (!process.env.WA_APP_SECRET) {
    console.error('[whatsapp] WA_APP_SECRET is not set: rejecting webhook events (Meta will retry)');
    return 500;
  }
  return hasSignatureFormat(req.headers['x-hub-signature-256']) ? null : 401;
}

function readFailure(err) {
  if (err instanceof BodyTooLargeError) return { status: 413, headers: { Connection: 'close' } };
  if (err instanceof ReadTimeoutError) return { status: 408, headers: { Connection: 'close' } };
  return { status: 400, headers: {} };
}

// Resolves to the raw body, or to null after answering with an error status
async function readVerifiedBody(req, res) {
  const early = statusBeforeRead(req);
  if (early) return void send(res, early);

  let raw;
  try {
    raw = await readRawBody(req);
  } catch (err) {
    const failure = readFailure(err);
    return void send(res, failure.status, '', failure.headers);
  }
  if (isValidSignature(raw, req.headers['x-hub-signature-256'], process.env.WA_APP_SECRET)) return raw;
  return void send(res, 401);
}

async function handlePost(req, res) {
  const raw = await readVerifiedBody(req, res);
  if (!raw) return;

  let payload;
  try { payload = JSON.parse(raw.toString('utf8')); } catch { payload = null; }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return send(res, 400);

  try {
    await processPayload(payload);
  } catch (err) {
    console.error('[whatsapp] processing failed:', err && err.name, err && err.message);
  }
  return send(res, 200, 'EVENT_RECEIVED');
}

module.exports = async (req, res) => {
  try {
    if (req.method === 'GET') return handleGet(req, res);
    if (req.method === 'POST') return await handlePost(req, res);
    return send(res, 405, '', { Allow: 'GET, POST' });
  } catch (err) {
    console.error('[whatsapp] unexpected error:', err && err.name, err && err.message);
    if (!res.headersSent) send(res, 500);
  }
};
