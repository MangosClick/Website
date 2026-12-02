// Reads the raw request bytes. The signature is computed over exactly these bytes,
// so req.body must never be used (on Vercel its parsing is lazy and would re-serialise).
//
// Vercel's @vercel/node helper pre-reads the body when a content-type is present and replays
// it by overriding req.on / req.addListener for 'data' and 'end'. So this file may only use
// req.on (plus removeListener / pause): never once, pipe, read or for-await, which would see
// the already drained original stream and get an empty body.
const MAX_BODY_BYTES = 4 * 1024 * 1024; // Meta's maximum payload is 3 MB
const READ_TIMEOUT_MS = 10 * 1000;

class BodyTooLargeError extends Error {
  constructor() {
    super('Request body too large');
    this.name = 'BodyTooLargeError';
  }
}

class ReadTimeoutError extends Error {
  constructor() {
    super('Timed out reading request body');
    this.name = 'ReadTimeoutError';
  }
}

// Resolves to a Buffer. Rejects with BodyTooLargeError (and stops reading) once the cap is
// passed, with ReadTimeoutError if the body does not finish in time, or with the stream error.
function readRawBody(req, limit = MAX_BODY_BYTES, timeoutMs = READ_TIMEOUT_MS) {
  const declared = Number(req.headers['content-length']);
  if (declared > limit) return Promise.reject(new BodyTooLargeError());

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let timer;

    const finish = (settle, value) => {
      clearTimeout(timer);
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      settle(value);
    };
    function onData(chunk) {
      size += chunk.length;
      if (size <= limit) return void chunks.push(chunk);
      req.pause();
      finish(reject, new BodyTooLargeError());
    }
    function onEnd() { finish(resolve, Buffer.concat(chunks)); }
    function onError(err) { finish(reject, err); }

    timer = setTimeout(() => finish(reject, new ReadTimeoutError()), timeoutMs);
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
  });
}

module.exports = { readRawBody, BodyTooLargeError, ReadTimeoutError, MAX_BODY_BYTES, READ_TIMEOUT_MS };
