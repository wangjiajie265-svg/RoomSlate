const A = require("../web/core");
const ms = (x) => Math.round(x * 100000) / 100;
console.log(
  "seed,ppm,input_noise,polarity,segments,mapped_points,total_points,within_5ms,median_error_ms,p95_error_ms,one_offset_oracle_5ms",
);
for (let seed = 1; seed <= 24; seed++) {
  const noise = [0.008, 0.015, 0.026, 0.042][Math.floor((seed - 1) / 6)];
  const ppm = [-940, -300, 0, 250, 680, 1140][(seed - 1) % 6],
    sign = seed % 2 ? 1 : -1;
  const pauses = [
    [6.52, 0.96],
    [12.31, 1.43],
  ];
  const data = A.demo({ seed, ppm, noise, pauses, delay: 0.34, duration: 21 });
  const r = A.analyze(
    data.master,
    data.other.map((v) => v * sign),
    { radius: 4 },
  );
  const errors = [],
    offsets = [];
  for (let i = 0; i < data.other.length; i += 1200) {
    const t = i / A.rate,
      target = data.at(t);
    offsets.push(target - t);
    const q = r.segments.find((s) => s.b0 <= t && s.b1 > t);
    if (!q) continue;
    const mapped = t + A.lagAt(q, t);
    if (!r.spans.some((s) => s.source === r.segments.indexOf(q) && mapped >= s.start && mapped < s.end))
      continue;
    errors.push(Math.abs(mapped - target));
  }
  errors.sort((a, b) => a - b);
  offsets.sort((a, b) => a - b);
  const quant = (p) => (errors.length ? ms(errors[Math.floor(errors.length * p)]) : "");
  // Oracle for constant delay knows the true mapping, including all cuts.
  let oracle = 0;
  for (let i = 0, j = 0; i < offsets.length; i++) {
    while (j < offsets.length && offsets[j] - offsets[i] <= 0.01 + 1e-12) j++;
    oracle = Math.max(oracle, j - i);
  }
  console.log(
    [
      seed,
      ppm,
      noise,
      sign,
      r.segments.length,
      errors.length,
      offsets.length,
      errors.filter((x) => x <= 0.005).length,
      quant(0.5),
      quant(0.95),
      oracle,
    ].join(","),
  );
}
