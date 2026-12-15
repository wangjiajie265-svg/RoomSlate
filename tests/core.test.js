const { test } = require("node:test");
const assert = require("node:assert/strict");
const R = require("../web/core");
const sr = R.rate;
test("real-pair packed convolution matches direct summation", () => {
  for (const n of [16, 64, 256]) {
    const x = Float64Array.from({ length: n }, (_, i) => (i < n / 2 ? Math.sin(i * 0.41) : 0));
    const y = Float64Array.from({ length: n }, (_, i) => (i < n / 2 ? Math.cos(i * 0.83) : 0));
    const z = x.map((_, k) => y.slice(0, k + 1).reduce((s, v, i) => s + v * x[k - i], 0));
    R.convolve(x, y);
    x.forEach((a, i) => assert.ok(Math.abs(a - z[i]) < 1e-10));
  }
});
test("two pauses, clock drift and independently audible holes", () => {
  const m = R.demo(),
    r = R.analyze(m.master, m.other);
  assert.equal(r.segments.length, 3);
  for (const q of r.segments) {
    assert.ok(Math.abs(q.slope * 1e6 - m.ppm) < 8);
    assert.ok(q.votes >= 4);
    for (let t = q.b0 + 0.05; t < q.b1 - 0.05; t += 0.3)
      assert.ok(Math.abs(t + R.lagAt(q, t) - m.at(t)) < 0.0003);
  }
  const holes = r.spans.filter((s) => s.source === -1 && s.start > 0 && s.end < r.duration);
  assert.equal(holes.length, 2);
  const audio = R.aligned(m.other, r);
  assert.equal(audio.length, m.master.length);
  for (let i = 0; i < 2; i++) {
    const { start, end } = holes[i];
    assert.ok(Math.abs(end - start - m.pauses[i][1]) < 0.001);
    assert.ok(Math.abs(r.segments[i].cut - m.pauses[i][0]) < 0.011);
    assert.ok(audio.slice(Math.ceil(start * sr), Math.floor(end * sr)).every((x) => x === 0));
  }
});
test("inverted signal and negative drift", () => {
  const m = R.demo({ duration: 12, seed: 121, pauses: [], delay: 1.04, ppm: -590 });
  const r = R.analyze(
    m.master,
    m.other.map((v) => -v),
    { radius: 2 },
  );
  assert.ok(r.segments.length);
  const s = r.segments[0];
  assert.ok(Math.abs(s.delay - 1.04) < 0.002);
  assert.ok(Math.abs(s.slope * 1e6 + 590) < 30);
});
test("no false alignment on silence, a repeating tone and unrelated noise", () => {
  const zero = new Float32Array(sr * 8);
  const tone = zero.map((_, i) => 0.2 * Math.sin((2 * Math.PI * 220 * i) / sr));
  let seed = 331;
  const noise = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };
  for (const [a, b] of [
    [zero, zero],
    [tone, tone],
    [zero.map(noise), zero.map(noise)],
  ]) {
    const r = R.analyze(a, b, { radius: 2 });
    assert.equal(r.segments.length, 0);
    assert.equal(r.spans[0].source, -1);
  }
});
test("reverse offset from source longer than reference", () => {
  const m = R.demo({ duration: 12, pauses: [], ppm: 0, delay: 0.65 });
  const r = R.analyze(m.other, m.master, { radius: 2 });
  assert.ok(r.segments.some((q) => Math.abs(q.delay + 0.65) < 0.001));
});
test("overlap and unsupported spans are never populated", () => {
  const b = new Float32Array(2 * sr).fill(0.3);
  const out = R.aligned(b, {
    duration: 2,
    segments: [{ delay: 0, slope: 0 }],
    spans: [
      { start: 0, end: 0.5, source: 0 },
      { start: 0.5, end: 1, source: -2 },
      { start: 1, end: 2, source: -1 },
    ],
  });
  assert.ok(out[200] > 0.29);
  assert.ok(out.slice(sr / 2).every((v) => v === 0));
});
test("WAV interleaving, clipping and validation", () => {
  const wav = R.wav([
      [2, 0],
      [-2, 0.25],
    ]),
    v = new DataView(wav);
  assert.equal(v.getUint32(24, true), sr);
  assert.equal(v.getUint16(22, true), 2);
  assert.equal(v.getUint32(40, true), 8);
  assert.deepEqual(
    [44, 46, 48, 50].map((i) => v.getInt16(i, true)),
    [32767, -32767, 0, 8192],
  );
  assert.throws(() => R.analyze([], []));
  assert.throws(() => R.analyze([], [], { radius: 100 }));
});
