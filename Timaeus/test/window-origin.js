'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Optional desktop origin in Electron logical pixels. Only seed a fresh
// test profile. Child windows then follow the ordinary application path.
module.exports = function testWindowBounds(profile, width = 1240, height = 840) {
  const origin = process.env.TIMAEUS_TEST_ORIGIN;
  if (!origin) return { width, height };
  if (!/^-?\d+,-?\d+$/.test(origin)) throw new Error('Expected TIMAEUS_TEST_ORIGIN=x,y');
  const [x, y] = origin.split(',').map(Number);
  if (![x, y].every(Number.isSafeInteger)) throw new Error('Invalid test display coordinates');
  const bounds = { x, y, width, height };
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'window-state.json'), JSON.stringify(bounds), { flag: 'wx' });
  return bounds;
};
