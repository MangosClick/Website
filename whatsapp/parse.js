// Flattens a webhook payload into a list of simple events. Defensive: missing or wrongly
// typed fields become undefined (never trusted, never coerced), and nothing here throws.

const asArray = (value) => (Array.isArray(value) ? value : []);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const objects = (value) => asArray(value).filter(isObject);
const str = (value) => (typeof value === 'string' ? value : undefined);
const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

const messageEvent = (m, value) => ({
  kind: 'message',
  id: str(m.id),
  from: str(m.from_user_id) || str(m.from),
  type: str(m.type),
  timestamp: str(m.timestamp),
  phoneNumberId: isObject(value.metadata) ? str(value.metadata.phone_number_id) : undefined,
  text: isObject(m.text) ? str(m.text.body) : undefined,
});

const statusEvent = (s) => ({
  kind: 'status',
  id: str(s.id),
  status: str(s.status),
  recipient: str(s.recipient_user_id) || str(s.recipient_id),
  timestamp: str(s.timestamp),
  errors: Array.isArray(s.errors) ? s.errors : undefined,
});

const errorEvent = (e) => ({ kind: 'error', code: num(e.code), title: str(e.title) });

function messagesFieldEvents(value) {
  return [
    ...objects(value.messages).map((m) => messageEvent(m, value)),
    ...objects(value.statuses).map(statusEvent),
    ...objects(value.errors).map(errorEvent),
  ];
}

function changeEvents(change) {
  if (change.field !== 'messages') return [{ kind: 'other', field: str(change.field) }];
  return messagesFieldEvents(isObject(change.value) ? change.value : {});
}

function parsePayload(payload) {
  if (!isObject(payload)) return [];
  return objects(payload.entry).flatMap((entry) => objects(entry.changes).flatMap(changeEvents));
}

module.exports = { parsePayload };
