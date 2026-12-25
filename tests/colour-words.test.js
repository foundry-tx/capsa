const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers/extract');
const Colour = require('../renderer/color');

const det = load('renderer/detect.js', {
  consts: ['COLOR_TABLE', 'dLab', 'TABLE_LAB', 'nameCache', 'THING_WORDS', 'FAMILIES'],
  functions: ['rgbToLab', 'nearestColor', 'colorMatches'],
  globals: { Colour, hexToRgb: Colour.hexToRgb },
});
const pic = (hex) => ({ palette: [{ hex, pct: 100 }] });

test('a word that is also a thing does not pull in every picture of that colour', () => {
  const brownDog = pic('#6f4e37');
  for (const w of ['coffee', 'Coffee', 'chocolate']) assert.ok(!det.colorMatches(brownDog, w), w);
  assert.ok(!det.colorMatches(pic('#6b7a1f'), 'olive'));
});

test('the colour is still there when asked for as a colour', () => {
  assert.ok(det.colorMatches(pic('#6f4e37'), 'color:coffee'));
  assert.ok(det.colorMatches(pic('#6f4e37'), 'colour:coffee'));
  assert.ok(det.colorMatches(pic('#6f4e37'), '#6f4e37'));
});

test('plain colour words like "blue" still find pictures by colour', () => {
  assert.ok(det.colorMatches(pic('#1546a2'), 'blue'));
  assert.ok(det.colorMatches(pic('#7b4a26'), 'brown'));
  assert.ok(det.colorMatches(pic('#f77f1e'), 'orange'));
  assert.ok(!det.colorMatches(pic('#1546a2'), 'red'));
});
