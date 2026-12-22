'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Optional desktop origin in Electron logical pixels. Only seed a fresh
// test profile. Child windows then follow the ordinary application path.
function testWindowBounds(profile, width = 1240, height = 840) {
  const origin = process.env.TIMAEUS_TEST_ORIGIN;
  if (!origin) return { width, height };
  if (!/^-?\d+,-?\d+$/.test(origin)) throw new Error('Expected TIMAEUS_TEST_ORIGIN=x,y');
  const [x, y] = origin.split(',').map(Number);
  if (![x, y].every(Number.isSafeInteger)) throw new Error('Invalid test display coordinates');
  const bounds = { x, y, width, height };
  if (profile) {
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(path.join(profile, 'window-state.json'), JSON.stringify(bounds), { flag: 'wx' });
  }
  return bounds;
}

// Isolated benchmarks deliberately ignore window-state.json. Place each
// hidden window (including the reopen check) before its first paint.
function place(win, bounds = testWindowBounds()) {
  if (bounds.x === undefined) return;
  const {screen} = require('electron');
  const target = screen.getDisplayMatching(bounds);
  // On the first move between two different DPIs Windows can also rescale
  // the requested size. Apply it once more on the destination if necessary.
  const matches = rect => Object.keys(bounds).every(key => Math.abs(rect[key] - bounds[key]) <= 2);
  win.setBounds(bounds);
  if (!matches(win.getBounds())) win.setBounds(bounds);
  const actual = win.getBounds();
  if (screen.getDisplayMatching(actual).id !== target.id || !matches(actual)) {
    win.destroy();
    throw Error('Test window outside requested bounds: ' + JSON.stringify(actual));
  }
  console.log('Test display', target.id, actual, target.scaleFactor, target.displayFrequency);
}

module.exports = testWindowBounds;
module.exports.place = place;
