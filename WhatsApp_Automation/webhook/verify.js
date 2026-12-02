// Webhook verification: the GET handshake and the POST signature.
const crypto = require('crypto');

const CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;
const SIGNATURE_PATTERN = /^sha256=([0-9a-f]{64})$/;

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest();

// Constant-time string compare that is safe for unequal lengths (compares fixed-size digests)
function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

// Meta's verification request. Returns { status, challenge? }: 403 reveals nothing, 400 means a bad challenge.
function checkHandshake(params, verifyToken) {
  const mode = params.get('hub.mode');
  const token = params.get('hub.verify_token') || '';
  if (mode !== 'subscribe' || !verifyToken || !safeEqual(token, verifyToken)) return { status: 403 };
  const challenge = params.get('hub.challenge') || '';
  if (!CHALLENGE_PATTERN.test(challenge)) return { status: 400 };
  return { status: 200, challenge };
}

// Cheap shape check, so a missing or malformed header is rejected before the body is read
const hasSignatureFormat = (header) => typeof header === 'string' && SIGNATURE_PATTERN.test(header);

// header must be `sha256=<64 lowercase hex>` and match HMAC-SHA256(rawBody, appSecret)
function isValidSignature(rawBody, header, appSecret) {
  const match = SIGNATURE_PATTERN.exec(typeof header === 'string' ? header : '');
  if (!match || !appSecret) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest();
  return crypto.timingSafeEqual(Buffer.from(match[1], 'hex'), expected);
}

module.exports = { checkHandshake, hasSignatureFormat, isValidSignature, safeEqual };
