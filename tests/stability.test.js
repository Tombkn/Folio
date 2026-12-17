const test = require('node:test');
const assert = require('node:assert/strict');
require('../stability.js');

const points = [];
for (const y of [.05, .95]) {
  for (const x of [.05, .275, .5, .725, .95]) points.push([x, y]);
}
points.push([.05, .5], [.5, .5], [.95, .5]);
const detection = { points, confidence: 1 };

// Seeded rows of short strokes give each page a distinct ink pattern.
function page(seed, width = 480) {
  const height = Math.round(width * 2 / 3);
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 31; y < height - 31; y += 14) {
    for (let x = 33; x < width - 35; x += 3 + Math.floor(random() * 8)) {
      const bottom = y + 3 + Math.floor(random() * 5);
      for (let row = y; row < bottom; row++) {
        const offset = (row * width + x) * 4;
        data.fill(32, offset, offset + 3);
      }
    }
  }
  return { width, height, data };
}

function softenTop(frame) {
  const { width, height } = frame;
  const data = frame.data.slice(), weights = [1, 4, 6, 4, 1];
  for (let y = 2; y < height / 3; y++) for (let x = 2; x < width - 2; x++) {
    let light = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      light += weights[dy + 2] * weights[dx + 2] * frame.data[((y + dy) * width + x + dx) * 4];
    }
    const offset = (y * width + x) * 4;
    data.fill(light / 256, offset, offset + 3);
  }
  return { width, height, data };
}

test('soft print in one part of a page blocks both automatic checks', () => {
  const frame = softenTop(page(1)), gate = new ScanGate();
  for (let time = 0; time <= 1000; time += 100) {
    assert.equal(gate.step(frame, detection, time).ready, false);
  }
  assert.deepEqual(ScanGate.assess(frame, detection), { hint: 'Auf den Text scharf stellen', signature: null });
});

test('heavily blurred strokes remain distinguishable from a blank band', () => {
  for (const width of [480, 960]) {
    let frame = page(1, width);
    for (let pass = 0; pass < 6; pass++) frame = softenTop(frame);
    const gate = new ScanGate();
    for (let time = 0; time <= 1000; time += 125) {
      assert.equal(gate.step(frame, detection, time).ready, false);
    }
    assert.equal(ScanGate.assess(frame, detection).signature, null);
  }
});

test('a blank band does not prevent timely capture of the printed area', () => {
  const frame = page(1), gate = new ScanGate();
  frame.data.fill(255, 0, 4 * frame.width * Math.floor(frame.height / 3));
  assert.ok(ScanGate.assess(frame, detection).signature);
  for (const time of [0, 110]) assert.equal(gate.step(frame, detection, time).ready, false);
  assert.equal(gate.step(frame, detection, 250).ready, true);
});

test('the lock survives a long hold and releases for a different stable page', () => {
  const first = page(1), next = page(2), gate = new ScanGate();
  for (const time of [0, 125, 250]) gate.step(first, detection, time);
  gate.captured(ScanGate.signature(first, detection), 250, true);
  for (let time = 350; time <= 1550; time += 100) {
    assert.equal(gate.step(first, detection, time).ready, false);
  }
  assert.equal(gate.step(next, detection, 1650).ready, false);
  let captured = false;
  for (let time = 1750; time <= 2250; time += 100) {
    if (gate.step(next, detection, time).ready) captured = true;
  }
  assert.equal(captured, true);
});

test('motion interrupts a nearly finished hold', () => {
  const frame = page(1), gate = new ScanGate();
  const shifted = { ...detection, points: points.map(([x, y]) => [x + .025, y]) };
  for (const time of [0, 100, 200]) gate.step(frame, detection, time);
  assert.equal(gate.step(frame, shifted, 250).ready, false);
  assert.equal(gate.step(frame, shifted, 360).ready, false);
  assert.equal(gate.step(frame, shifted, 500).ready, true);
});

test('the still must meet the same lighting and framing checks as the preview', () => {
  const frame = page(1), dark = page(1);
  dark.data.fill(50);
  const clipped = points.map(([x, y]) => [x - .05, y]);
  const small = points.map(([x, y]) => [.25 + x * .5, y]);
  for (const [image, detected, expected] of [
    [dark, detection, 'Mehr Licht aufs Buch'],
    [frame, { ...detection, confidence: .3 }, 'Buch vor dunklem Hintergrund ausrichten'],
    [frame, { ...detection, points: clipped }, 'Alle vier Ecken ins Bild nehmen'],
    [frame, { ...detection, points: small }, 'Etwas näher ans Buch'],
  ]) {
    assert.equal(new ScanGate().step(image, detected, 0).hint, expected);
    assert.deepEqual(ScanGate.assess(image, detected), { hint: expected, signature: null });
  }
});
