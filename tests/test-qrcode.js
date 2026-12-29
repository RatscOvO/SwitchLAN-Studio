'use strict';
const assert = require('node:assert/strict');
require('../js/qrcode.js');

const { svg, limit } = globalThis.SL_QR;
for (const payload of ['192.168.10.2:25565', '\\\\192.168.10.20\\共享', '中文 🎮\n<svg>']) {
  const code = svg(payload);
  assert.match(code, /^<svg .*viewBox="0 0 (\d+) \1"/);
  assert.match(code, /<rect[^>]+fill="#fff"/);
  assert.match(code, /<path d="M\d+ \d+h\d+v1h-\d+z/);
  assert.equal(code.includes(payload), false, 'payload must be encoded only as modules');
}
assert.match(svg('a'.repeat(limit)), /viewBox="0 0 113 113"/);
assert.doesNotThrow(() => svg('🎮'.repeat(limit / 4)));
assert.throws(() => svg('🎮'.repeat(limit / 4) + '中'), RangeError);
assert.throws(() => svg(''), RangeError);
console.log('Offline SVG QR checks passed.');
