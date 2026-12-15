"use strict";
const RoomSlate = (() => {
  const rate = 24000,
    low = 2000,
    stride = 12,
    hop = 800,
    windowSize = 800;
  // Table-driven, in-place complex FFT. The two real input signals are
  // packed into one transform before multiplying their recovered spectra.
  const tables = new Map();
  function fft(x, y, reverse = false) {
    const n = x.length;
    if (!tables.has(n)) {
      const rev = new Uint32Array(n),
        cos = new Float64Array(n / 2),
        sin = new Float64Array(n / 2);
      for (let i = 0; i < n; i++) rev[i] = (rev[i >> 1] >> 1) | (i & 1 ? n >> 1 : 0);
      for (let i = 0; i < n / 2; i++) {
        cos[i] = Math.cos((2 * Math.PI * i) / n);
        sin[i] = Math.sin((2 * Math.PI * i) / n);
      }
      tables.set(n, { rev, cos, sin });
    }
    const { rev, cos, sin } = tables.get(n);
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j <= i) continue;
      let t = x[i];
      x[i] = x[j];
      x[j] = t;
      t = y[i];
      y[i] = y[j];
      y[j] = t;
    }
    for (let len = 2; len <= n; len *= 2) {
      const half = len / 2,
        step = n / len;
      for (let i = 0; i < n; i += len)
        for (let j = 0; j < half; j++) {
          const a = i + j,
            b = a + half,
            c = cos[j * step],
            s = reverse ? sin[j * step] : -sin[j * step];
          const u = x[b] * c - y[b] * s,
            v = x[b] * s + y[b] * c;
          x[b] = x[a] - u;
          y[b] = y[a] - v;
          x[a] += u;
          y[a] += v;
        }
    }
    if (reverse)
      for (let i = 0; i < n; i++) {
        x[i] /= n;
        y[i] /= n;
      }
  }
  function convolve(x, y, phase = false) {
    fft(x, y);
    const n = x.length;
    for (let i = 0; i <= n / 2; i++) {
      const j = (n - i) % n;
      const ar = (x[i] + x[j]) / 2,
        ai = (y[i] - y[j]) / 2;
      const br = (y[i] + y[j]) / 2,
        bi = (x[j] - x[i]) / 2;
      const norm = phase ? Math.max(1e-12, Math.sqrt((ar * ar + ai * ai) * (br * br + bi * bi))) : 1;
      x[i] = x[j] = (ar * br - ai * bi) / norm;
      const im = (ar * bi + ai * br) / norm;
      y[i] = im;
      y[j] = -im;
    }
    fft(x, y, true);
  }
  function filtered(raw) {
    const a = new Float64Array(Math.floor(raw.length / stride));
    let prior = 0;
    for (let i = 0; i < a.length; i++) {
      let sum = 0;
      for (let j = 0; j < stride; j++) sum += raw[i * stride + j];
      const value = sum / stride;
      a[i] = value - 0.97 * prior;
      prior = value;
    }
    return a;
  }
  function sums(x) {
    const s = new Float64Array(x.length + 1);
    for (let i = 0; i < x.length; i++) s[i + 1] = s[i] + x[i] * x[i];
    return s;
  }
  function ncc(a, b, j, i, length) {
    if (j < 0 || i < 0 || j + length > a.length || i + length > b.length) return 0;
    let ab = 0,
      aa = 0,
      bb = 0,
      sa = 0,
      sb = 0;
    for (let k = 0; k < length; k++) {
      const u = a[j + k],
        v = b[i + k];
      ab += u * v;
      aa += u * u;
      bb += v * v;
      sa += u;
      sb += v;
    }
    const energy = (aa - (sa * sa) / length) * (bb - (sb * sb) / length);
    return energy < 1e-14 ? 0 : (ab - (sa * sb) / length) / Math.sqrt(energy);
  }
  function peaks(master, other, radius, threshold, progress) {
    const a = filtered(master),
      b = filtered(other),
      power = sums(a),
      powerB = sums(b);
    const lag = Math.round(radius * low),
      m = windowSize;
    let n = 1;
    while (n < 2 * lag + 2 * m) n *= 2;
    const x = new Float64Array(n),
      y = new Float64Array(n);
    const matches = [];
    const high = (s) => s.map((v, k) => (k ? v - s[k - 1] : 0));
    const da = high(master),
      db = high(other);
    for (let i = 0; i + m <= b.length; i += hop) {
      const t = (i + m / 2) / low;
      const l = Math.max(0, i - lag),
        r = Math.min(a.length - m, i + lag);
      const eb = powerB[i + m] - powerB[i];
      if (r < l || eb / m < 1e-10) {
        matches.push({ t, reason: r < l ? "outside" : "quiet" });
        continue;
      }
      x.fill(0);
      y.fill(0);
      x.set(a.subarray(l, r + m));
      for (let j = 0; j < m; j++) y[j] = b[i + m - j - 1];
      convolve(x, y);
      let best = 0,
        j0 = l,
        runner = 0;
      for (let j = l; j <= r; j++) {
        const ea = power[j + m] - power[j];
        const v = ea / m < 1e-10 ? 0 : Math.min(1, Math.abs(x[j - l + m - 1]) / Math.sqrt(ea * eb));
        x[j - l] = v;
        if (v > best) {
          best = v;
          j0 = j;
        }
      }
      for (let j = l; j <= r; j++) if (Math.abs(j - j0) > low * 0.02) runner = Math.max(runner, x[j - l]);
      const item = {
        t,
        peak: best,
        runner,
        lag: (j0 - i) / low,
        reason: best < threshold ? "weak" : best - runner < 0.07 ? "ambiguous" : null,
      };
      if (item.reason && item.peak > 0.1 && runner < 0.988 && runner < best * 0.99995) {
        // Fall back to phase-only correlation where a narrow-band signal
        // dominates the energy score. Verify at original sample rate.
        x.fill(0);
        y.fill(0);
        x.set(a.subarray(l, r + m));
        for (let j = 0; j < m; j++) y[j] = b[i + m - j - 1];
        convolve(x, y, true);
        let peak = 0,
          second = 0,
          idx = j0,
          total = 0;
        for (let j = l; j <= r; j++) {
          const v = Math.abs(x[j - l + m - 1]);
          total += v * v;
          if (v > peak) {
            peak = v;
            idx = j;
          }
        }
        for (let j = l; j <= r; j++)
          if (Math.abs(j - idx) > low * 0.02) second = Math.max(second, Math.abs(x[j - l + m - 1]));
        const prominence = peak / Math.max(1e-10, Math.sqrt(total / (r - l + 1)));
        if (peak > second * 1.27 && prominence > 7) {
          j0 = idx;
          item.lag = (j0 - i) / low;
          item.reason = null;
          item.phase = prominence;
        }
      }
      if (!item.reason) {
        const pos = Math.round(t * rate) - 1200,
          base = pos + (j0 - i) * stride;
        let corr = 0,
          delta = 0,
          quality = 0;
        for (let j = -30; j <= 30; j++) {
          const value = ncc(master, other, base + j, pos, 2400);
          const q =
            0.55 * Math.abs(value) +
            0.45 * Math.max(0, Math.sign(value) * ncc(da, db, base + j, pos, 2400));
          if (q > quality) {
            corr = value;
            delta = j;
            quality = q;
          }
        }
        if (Math.abs(corr) < threshold) item.reason = "fine";
        item.lag += delta / rate;
        item.corr = corr;
      }
      matches.push(item);
      if (progress && matches.length % 12 === 0) progress((i + m) / b.length);
    }
    return matches;
  }
  function fit(group) {
    let t0 = 0,
      d0 = 0;
    for (const p of group) {
      t0 += p.t;
      d0 += p.lag;
    }
    t0 /= group.length;
    d0 /= group.length;
    let cross = 0,
      sq = 0;
    for (const p of group) {
      cross += (p.t - t0) * (p.lag - d0);
      sq += (p.t - t0) ** 2;
    }
    const slope = sq ? cross / sq : 0,
      delay = d0 - slope * t0;
    return { delay, slope };
  }
  const lagAt = (fit, t) => fit.delay + fit.slope * t;
  function groups(matches) {
    const eligible = matches.filter((p) => !p.reason);
    const supported = eligible.filter((p, i) => {
      let count = 0;
      for (let j = Math.max(0, i - 4); j <= Math.min(eligible.length - 1, i + 4); j++) {
        const q = eligible[j],
          dt = Math.abs(q.t - p.t);
        if (j !== i && dt <= 1.67 && Math.abs(q.lag - p.lag) <= 0.003 + dt * 0.003) count++;
      }
      if (count < 2) {
        p.reason = "isolated";
        return false;
      }
      return true;
    });
    const pieces = [];
    for (const [i, p] of supported.entries()) {
      const prev = supported[i - 1],
        following = supported[i + 1];
      if (
        prev &&
        following &&
        following.t - prev.t <= 1.65 &&
        Math.abs(prev.lag - following.lag) <= 0.001 + 0.003 * (following.t - prev.t)
      ) {
        const expected = prev.lag + ((following.lag - prev.lag) * (p.t - prev.t)) / (following.t - prev.t);
        if (Math.abs(p.lag - expected) > 0.0025) {
          p.reason = "outlier";
          continue;
        }
      }
      const last = pieces.at(-1)?.at(-1);
      if (!last || p.t - last.t > 2.05 || Math.abs(p.lag - last.lag) > 0.005 + 0.0035 * (p.t - last.t))
        pieces.push([]);
      pieces.at(-1).push(p);
    }
    const out = [];
    for (const group of pieces) {
      let chosen = group;
      if (group.length >= 5) {
        const median = (items) => items.sort((a, b) => a - b)[Math.floor(items.length / 2)];
        const slopes = [];
        for (let i = 0; i < group.length; i++)
          for (let j = 0; j < i; j++)
            slopes.push((group[i].lag - group[j].lag) / (group[i].t - group[j].t));
        const drift = median(slopes),
          offset = median(group.map((p) => p.lag - drift * p.t));
        chosen = group.filter((p) => Math.abs(p.lag - (offset + drift * p.t)) < 0.00125);
      }
      for (let pass = 0; pass < 2 && chosen.length >= 4; pass++) {
        const model = fit(chosen);
        chosen = chosen.filter((p) => Math.abs(p.lag - lagAt(model, p.t)) <= 0.002);
      }
      const model = fit(chosen.length ? chosen : group);
      if (chosen.length < 4 || Math.abs(model.slope) > 0.003) chosen = [];
      const keep = new Set(chosen);
      for (const p of group) if (!keep.has(p)) p.reason = "unstable";
      if (chosen.length)
        out.push({
          ...model,
          first: chosen[0].t,
          last: chosen.at(-1).t,
          votes: chosen.length,
          residual: Math.sqrt(
            chosen.reduce((s, p) => s + (p.lag - lagAt(model, p.t)) ** 2, 0) / chosen.length,
          ),
        });
    }
    return out;
  }
  function boundary(master, other, a, b) {
    const block = 240;
    const start = Math.round(a.last * rate),
      end = Math.round(b.first * rate);
    const score = (fit, i) =>
      Math.abs(ncc(master, other, i + Math.round(lagAt(fit, (i + block * 0.5) / rate) * rate), i, block));
    let sum = 0,
      max = 0,
      best = start,
      clear = 0;
    for (let i = start; i + block <= end; i += block) {
      const delta = score(a, i) - score(b, i);
      if (Math.abs(delta) > 0.2) clear++;
      sum += delta;
      if (sum > max) {
        max = sum;
        best = i + block;
      }
    }
    if (clear < 6) return null;
    const trace = [];
    for (
      let i = Math.max(start, best - block * 2);
      i + block <= Math.min(end, best + block * 2);
      i += block
    ) {
      trace.push(score(a, i) - score(b, i));
    }
    if (!trace.some((x) => x > 0.12) || !trace.some((x) => x < -0.12)) return null;
    return best / rate;
  }
  function analyze(a, b, { radius = 5, threshold = 0.27 } = {}, progress) {
    if (!(radius >= 0.5 && radius <= 15 && threshold >= 0.12 && threshold <= 0.85))
      throw Error("参数超出范围。");
    for (const data of [a, b]) {
      if (!data || data.length < rate * 3 || data.length > rate * 180)
        throw Error("请使用 3 至 180 秒的录音。");
      for (let i = 0; i < data.length; i++)
        if (!Number.isFinite(data[i])) throw Error("录音包含异常采样。");
    }
    const matches = peaks(a, b, radius, threshold, progress),
      segments = groups(matches);
    const duration = a.length / rate,
      sourceDuration = b.length / rate;
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i],
        next = segments[i + 1];
      s.b0 = s.first < 0.61 ? 0 : s.first - 0.2;
      s.b1 = sourceDuration - s.last < 0.61 ? sourceDuration : s.last + 0.2;
      if (i && segments[i - 1].cut != null) s.b0 = segments[i - 1].cut;
      if (next && next.first - s.last <= 2.05 && lagAt(next, next.first) - lagAt(s, s.last) > 0.01) {
        const cut = boundary(a, b, s, next);
        if (cut !== null) {
          s.cut = cut;
          s.b1 = cut;
        }
      }
      s.a0 = Math.max(0, s.b0 + lagAt(s, s.b0));
      s.a1 = Math.min(duration, s.b1 + lagAt(s, s.b1));
    }
    // Do not guess a source in overlaps produced by repeated or inserted audio.
    const edges = [...new Set([0, duration, ...segments.flatMap((s) => [s.a0, s.a1])])].sort(
      (x, y) => x - y,
    );
    const spans = [];
    for (let i = 0; i < edges.length - 1; i++) {
      const start = edges[i],
        end = edges[i + 1],
        mid = (start + end) / 2;
      if (end - start < 1 / rate) continue;
      const active = segments.filter((s) => mid >= s.a0 && mid < s.a1);
      const source = active.length === 1 ? segments.indexOf(active[0]) : active.length === 0 ? -1 : -2;
      const prev = spans.at(-1);
      if (prev && prev.source === source) prev.end = end;
      else spans.push({ start, end, source });
    }
    return { duration, sourceDuration, rate, threshold, radius, matches, segments, spans };
  }
  function aligned(b, report) {
    const out = new Float32Array(Math.round(report.duration * rate));
    for (const region of report.spans) {
      if (region.source < 0) continue;
      const fit = report.segments[region.source],
        start = Math.ceil(region.start * rate),
        end = Math.ceil(region.end * rate);
      for (let i = start; i < end; i++) {
        const t = (i - fit.delay * rate) / (1 + fit.slope),
          k = Math.floor(t);
        if (k < 0 || k >= b.length) continue;
        const v = b[k] + ((b[k + 1] ?? b[k]) - b[k]) * (t - k);
        const fade = Math.min(1, (i - start) / 120, (end - 1 - i) / 120);
        out[i] = v * fade;
      }
    }
    return out;
  }
  function wav(signals) {
    const count = signals.length,
      n = signals[0].length,
      len = n * count * 2;
    const buf = new ArrayBuffer(44 + len),
      data = new DataView(buf);
    const label = (pos, s) => {
      for (let i = 0; i < s.length; i++) data.setUint8(pos + i, s.charCodeAt(i));
    };
    const put32 = (pos, n) => data.setUint32(pos, n, true),
      put16 = (pos, n) => data.setUint16(pos, n, true);
    label(0, "RIFF");
    put32(4, len + 36);
    label(8, "WAVEfmt ");
    put32(16, 16);
    put16(20, 1);
    put16(22, count);
    put32(24, rate);
    put32(28, rate * count * 2);
    put16(32, count * 2);
    put16(34, 16);
    label(36, "data");
    put32(40, len);
    for (let i = 0; i < n; i++)
      for (let k = 0; k < count; k++)
        data.setInt16(
          44 + (i * count + k) * 2,
          Math.round(Math.max(-1, Math.min(1, signals[k][i])) * 32767),
          true,
        );
    return buf;
  }
  function demo({
    seed = 407,
    delay = 0.42,
    ppm = 720,
    pauses = [
      [9.73, 1.26],
      [17.82, 1.58],
    ],
    duration = 30,
    noise = 0.012,
  } = {}) {
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2147483648 - 1;
    };
    const master = new Float32Array(rate * duration);
    const melody = [0, 4, 7, 9, 12, 14, 16, 19, 21];
    for (let time = 0; time < duration; time += 0.21 + Math.abs(rnd()) * 0.33) {
      const note = melody[Math.floor((rnd() + 1) * 0.5 * melody.length)];
      const freq = 196 * 2 ** (note / 12),
        gain = 0.095 + rnd() * 0.033;
      for (let j = 0; j < rate * 1.4 && j + Math.round(time * rate) < master.length; j++) {
        const t = j / rate,
          phase = 2 * Math.PI * freq * t;
        master[j + Math.round(time * rate)] +=
          gain *
          (1 - Math.exp(-360 * t)) *
          Math.exp(-5 * t) *
          (Math.sin(phase) +
            0.46 * Math.sin(phase * 2.005) +
            0.19 * Math.sin(phase * 3.01) +
            rnd() * Math.exp(-28 * t));
      }
    }
    let slow = 0;
    for (let i = 0; i < master.length; i++) {
      const t = i / rate;
      slow = 0.93 * slow + 0.07 * rnd();
      master[i] +=
        slow * (0.14 + 0.07 * Math.sin(3 * t)) + 0.035 * rnd() * (0.65 + 0.32 * Math.cos(t * 1.6));
    }
    const slope = ppm / 1e6,
      end = (duration - delay - pauses.reduce((s, p) => s + p[1], 0)) / (1 + slope);
    const other = new Float32Array(Math.floor(end * rate));
    const at = (t) =>
      t * (1 + slope) + delay + pauses.reduce((sum, [cut, gap]) => sum + (t >= cut ? gap : 0), 0);
    for (let i = 0; i < other.length; i++) {
      const pos = at(i / rate) * rate,
        j = Math.floor(pos);
      other[i] =
        0.84 * ((master[j] || 0) * (1 - (pos - j)) + (master[j + 1] || 0) * (pos - j)) +
        0.09 * (master[j - 5] || 0) +
        noise * rnd();
    }
    return { master, other, at, delay, ppm, pauses };
  }
  return { rate, fft, convolve, analyze, groups, aligned, wav, demo, lagAt };
})();
if (typeof module !== "undefined") module.exports = RoomSlate;
