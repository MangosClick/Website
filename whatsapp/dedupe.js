// Best-effort in-memory duplicate filter. Meta retries can deliver the same event twice.
// Per serverless instance only: a cold start or another instance forgets earlier keys.
const DEFAULT_MAX_KEYS = 5000;

function createDedupe(maxKeys = DEFAULT_MAX_KEYS) {
  const keys = new Set(); // a Set iterates in insertion order, so the first key is the oldest

  return {
    // true if the key was seen before; otherwise remembers it and returns false
    seen(key) {
      if (keys.has(key)) return true;
      keys.add(key);
      if (keys.size > maxKeys) keys.delete(keys.values().next().value);
      return false;
    },
    // lets a later retry through, e.g. after handling failed
    forget: (key) => keys.delete(key),
    size: () => keys.size,
    clear: () => keys.clear(),
  };
}

// null means "can't dedupe this event" (errors, other fields, or a missing id)
function eventKey(event) {
  if (event.kind === 'message' && event.id) return `message:${event.id}`;
  if (event.kind === 'status' && event.id) return `status:${event.id}:${event.status}`;
  return null;
}

module.exports = { createDedupe, eventKey, shared: createDedupe() };
