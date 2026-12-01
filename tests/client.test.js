// Checks on assets/js/chat.js (browser code), read as text so nothing is copied.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'chat.js'), 'utf8');

// The LINKABLE regex literal, as written in chat.js
const linkable = () => {
  const literal = SOURCE.match(/const LINKABLE = (\/.*\/g);/);
  assert.ok(literal, 'LINKABLE literal not found in chat.js');
  return new Function('return ' + literal[1])();
};
const linked = (text) => [...text.matchAll(linkable())].map((m) => m[0]);

test('linkify: a trailing full stop is not part of the email address', () => {
  assert.deepEqual(linked('Email awin@mangos.click.'), ['awin@mangos.click']);
});

test('linkify: an email without punctuation is matched whole', () => {
  assert.deepEqual(linked('awin@mangos.click'), ['awin@mangos.click']);
});

test('linkify: emails with a longer domain, a comma or a bracket after them', () => {
  assert.deepEqual(linked('Write to a.b+c@mail.mangos.co.in, please'), ['a.b+c@mail.mangos.co.in']);
  assert.deepEqual(linked('(awin@mangos.click)'), ['awin@mangos.click']);
});

test('linkify: the phone number is still matched', () => {
  assert.deepEqual(linked('+91 6238486584'), ['+91 6238486584']);
  assert.deepEqual(linked('Call +91 6238486584.'), ['+91 6238486584']);
});

test('tip: the rotating idle tip is not a live region', () => {
  const tip = SOURCE.match(/<div class="mchat__tip"[^>]*>/);
  assert.ok(tip, 'tip container not found in chat.js');
  assert.doesNotMatch(tip[0], /aria-live/);
});
