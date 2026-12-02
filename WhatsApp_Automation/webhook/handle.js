// What we do with each webhook event. For now: one compact log line, no personal data
// (no message text, phone numbers or user ids). This is the hook point for reply automation.
const crypto = require('crypto');

// Values come from the payload: keep them to a harmless alphabet and length so a log line stays one line
const safe = (value) => String(value).replace(/[^\w.=-]/g, '?').slice(0, 100);

// A message id (wamid) is base64 and embeds the phone number, so it is never logged as is:
// a short digest still lets us match log lines for the same message.
const ref = (id) => (typeof id === 'string' ? crypto.createHash('sha256').update(id).digest('hex').slice(0, 12) : 'none');

function errorCodes(errors) {
  const codes = (Array.isArray(errors) ? errors : []).map((e) => e && e.code).filter((c) => c !== undefined);
  return codes.length ? ` error=${codes.map(safe).join(',')}` : '';
}

function summarise(event) {
  switch (event.kind) {
    case 'message': return `message type=${safe(event.type)} ref=${ref(event.id)}`;
    case 'status': return `status=${safe(event.status)} ref=${ref(event.id)}${errorCodes(event.errors)}`;
    case 'error': return `error code=${safe(event.code)}`;
    default: return `other field=${safe(event.field)}`;
  }
}

async function handleEvent(event) {
  console.info(`[whatsapp] ${summarise(event)}`);
}

module.exports = { handleEvent };
