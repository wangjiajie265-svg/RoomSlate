"use strict";
const R = RoomSlate,
  $ = (id) => document.getElementById(id),
  sr = R.rate;
let a,
  b,
  aligned,
  report,
  worker,
  ctx,
  playing,
  playStart = 0,
  position = 0,
  raf,
  side;
let revision = 0,
  playSerial = 0,
  reading = 0,
  corrected = true,
  sample = true;
const mint = "#61dfbf",
  gold = "#f9c752",
  muted = "#a2b7c1";
function state(s, warn = false) {
  $("state").textContent = s;
  $("state").classList.toggle("warn", warn);
}
function time(t) {
  const frames = Math.round(t * 100);
  return (
    String(Math.floor(frames / 6000)).padStart(2, "0") +
    ":" +
    ((frames % 6000) / 100).toFixed(2).padStart(5, "0")
  );
}
const sec = (t) => t.toFixed(3);
const label = (x, y, s, c = muted, px = 12, anchor = "start") =>
  '<text x="' +
  x +
  '" y="' +
  y +
  '" text-anchor="' +
  anchor +
  '" font-size="' +
  px +
  '" font-family="Consolas,monospace" fill="' +
  c +
  '">' +
  s +
  "</text>";
const line = (x, y, u, v, c, w = 1, dash = "") =>
  '<path d="M' +
  x +
  " " +
  y +
  "L" +
  u +
  " " +
  v +
  '" stroke="' +
  c +
  '" stroke-width="' +
  w +
  '" stroke-dasharray="' +
  dash +
  '"/>';
const rect = (x, y, w, h, c) =>
  '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + c + '"/>';
function duration() {
  return corrected && report ? report.duration : Math.max(a?.length || 0, b?.length || 0) / sr;
}
function cursor(t) {
  const width = $("timeline").clientWidth,
    full = duration();
  $("time").textContent = time(t);
  $("cursor").style.left = 34 + Math.min(1, full ? t / full : 0) * (width - 34) + "px";
}
function wave() {
  const node = $("timeline"),
    W = node.clientWidth,
    H = node.clientHeight,
    X = 34,
    w = W - X,
    n = duration(),
    bands = (H - 24) / 2;
  $("waves").setAttribute("viewBox", "0 0 " + W + " " + H);
  $("duration").textContent = "/ " + time(n);
  let s =
    '<defs><pattern id="gap" width="7" height="7" patternTransform="rotate(35)" patternUnits="userSpaceOnUse"><rect width="7" height="7" fill="#3b2d38"/><path d="M0 0V7" stroke="#b2635e" stroke-width="2"/></pattern></defs>';
  for (let j = 0; j <= (W > 500 ? 8 : 4); j++) {
    const z = j / (W > 500 ? 8 : 4),
      x = X + z * w;
    s += label(x, 12, (z * n).toFixed(1) + "s", muted, 11, z === 0 ? "start" : z === 1 ? "end" : "middle");
    s += line(x, 22, x, H, "#30444e", 1, "3 3");
  }
  for (const [k, c] of [a, corrected && report ? aligned : b].entries()) {
    const col = k ? gold : mint,
      top = 21 + k * bands,
      y = top + bands / 2;
    s +=
      label(4, y + 6, k ? "B" : "A", col, 18) +
      rect(X, top + 2, w, bands - 4, k ? "#fec3460b" : "#49debe0c");
    if (k && report && corrected) {
      for (const region of report.spans)
        if (region.source < 0)
          s += rect(
            X + (w * region.start) / n,
            top + 2,
            (w * (region.end - region.start)) / n,
            bands - 4,
            "url(#gap)",
          );
    }
    s += line(X, y, W, y, "#4a5a62");
    if (!c) continue;
    let d = "",
      peak = 0;
    const bins = [];
    for (let i = 0; i < w; i += 2) {
      let h = 0;
      const end = Math.min(c.length, Math.floor(((i + 2) / w) * n * sr));
      for (let z = Math.floor((i / w) * n * sr); z < end; z++) h = Math.max(h, Math.abs(c[z]));
      peak = Math.max(peak, h);
      bins.push(h);
    }
    for (let j = 0; j < bins.length; j++) {
      const size = Math.pow(bins[j] / (peak || 1), 0.78) * bands * 0.44;
      if (size > 0.1)
        d += "M" + (X + 0.8 + j * 2) + " " + (y - size).toFixed(2) + "v" + (size * 2).toFixed(2);
    }
    s += '<path d="' + d + '" stroke="' + col + '" stroke-width="1.55"/>';
  }
  $("waves").innerHTML = s;
  if (!playing) cursor(position);
}
function evidence() {
  if (!report) {
    $("evidence").textContent = "等待可用录音";
    return;
  }
  const W = $("evidence").clientWidth,
    H = $("evidence").clientHeight;
  const valid = report.matches.filter((p) => !p.reason);
  const values = [0, ...valid.map((p) => p.lag)],
    min = Math.min(...values),
    max = Math.max(...values);
  const spread = Math.max(0.08, max - min),
    lo = (min + max - spread) / 2,
    hi = lo + spread;
  const X = (t) => 47 + (t * (W - 53)) / report.sourceDuration;
  const Y = (d) => 10 + ((hi - d) / spread) * (H - 34);
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="B 时间与偏移量证据图">';
  for (let i = 0; i <= 2; i++) {
    const cur = lo + (i * spread) / 2;
    s +=
      label(0, Y(cur) + 4, cur.toFixed(2) + "s", muted, 11) +
      line(47, Y(cur), W - 5, Y(cur), "#365060", 1, "4 4");
  }
  for (let i = 0; i <= 4; i++) {
    const t = (report.sourceDuration * i) / 4;
    s += label(X(t), H - 2, t.toFixed(1) + "s", muted, 11, i === 0 ? "start" : i === 4 ? "end" : "middle");
  }
  for (const q of report.segments)
    s += line(X(q.b0), Y(R.lagAt(q, q.b0)), X(q.b1), Y(R.lagAt(q, q.b1)), mint, 2.3);
  for (const p of report.matches) {
    const y = p.lag === undefined ? H - 18 : Math.min(H - 19, Math.max(6, Y(p.lag)));
    s +=
      '<circle cx="' +
      X(p.t) +
      '" cy="' +
      y +
      '" r="' +
      (p.reason ? 2.3 : 3) +
      '" fill="' +
      (p.reason ? "#7892a0" : mint) +
      '"><title>B ' +
      sec(p.t) +
      "s · " +
      (p.reason || "used") +
      "</title></circle>";
  }
  $("evidence").innerHTML = s + "</svg>";
}
function render() {
  $("before").classList.toggle("on", !corrected);
  $("after").classList.toggle("on", corrected);
  wave();
  evidence();
  requestAnimationFrame(evidence);
  if (!report) return;
  const used = report.matches.filter((p) => !p.reason).length;
  const holes = report.spans.filter((s) => s.source < 0),
    internal = holes.filter((s) => s.start > 0.001 && s.end < report.duration - 0.001);
  const total = holes.reduce((sum, q) => sum + q.end - q.start, 0);
  $("coverage").textContent =
    "覆盖 " +
    (100 * (1 - total / report.duration)).toFixed(1) +
    "% · " +
    used +
    " / " +
    report.matches.length +
    " 窗";
  $("caption").innerHTML = internal.length
    ? "内部留空 " +
      internal.length +
      " 段　" +
      internal
        .slice(0, 6)
        .map(
          (s) =>
            '<button data-time="' +
            Math.max(0, s.start - 0.5) +
            '">▶ ' +
            (s.end - s.start).toFixed(2) +
            " s</button>",
        )
        .join("")
    : "横轴 B 时间 · 纵轴偏移（秒）";
  if (!report.segments.length) {
    $("results").textContent =
      "没有找到足够稳定的分段。请检查两条录音是否有共同声音，以及偏移是否超过搜索范围。";
    state("证据不足，已禁用音频导出", true);
    return;
  }
  let html =
    "<table><thead><tr><th>试听</th><th>B 源区间 / s</th><th>A 参考区间 / s</th><th>段首偏移</th><th>漂移</th><th>锚点数</th><th>拟合残差 RMS</th></tr></thead><tbody>";
  report.segments.forEach((q, i) => {
    html +=
      '<tr><td><button data-time="' +
      q.a0 +
      '">▶ ' +
      String(i + 1).padStart(2, "0") +
      "</button></td><td>" +
      sec(q.b0) +
      " – " +
      sec(q.b1) +
      "</td><td>" +
      sec(q.a0) +
      " – " +
      sec(q.a1) +
      "</td><td>" +
      sec(q.a0 - q.b0) +
      " s</td><td>" +
      Math.round(q.slope * 1e6) +
      " ppm</td><td>" +
      q.votes +
      "</td><td>" +
      (q.residual * 1000).toFixed(3) +
      " ms</td></tr>";
  });
  $("results").innerHTML = html + "</tbody></table>";
  state(report.segments.length + " 个分段　/　留空 " + total.toFixed(2) + " 秒");
}
function invalidate() {
  stop(true);
  revision++;
  worker?.terminate();
  worker = null;
  aligned = report = null;
  corrected = false;
  for (const id of ["single", "split", "report", "after"]) $(id).disabled = true;
  $("analyze").disabled = $("play").disabled = !(a && b);
  for (const id of ["results", "coverage", "caption"]) $(id).textContent = "";
  render();
}
function scan() {
  invalidate();
  if (!a || !b) return;
  state("分析中…");
  const id = revision;
  const url = URL.createObjectURL(
    new Blob(
      [
        $("engine").textContent +
          "\nself.onmessage=e=>{try{const {a,b,config}=e.data;const report=RoomSlate.analyze(a,b,config,p=>postMessage({progress:p}));const aligned=RoomSlate.aligned(b,report);postMessage({report,aligned},[aligned.buffer])}catch(e){postMessage({error:e.message})}}",
      ],
      { type: "text/javascript" },
    ),
  );
  worker = new Worker(url);
  URL.revokeObjectURL(url);
  worker.onmessage = (e) => {
    if (id !== revision) return;
    if (e.data.progress) {
      state("匹配进度 " + Math.round(e.data.progress * 100) + "%");
      return;
    }
    worker.terminate();
    worker = null;
    if (e.data.error) {
      state(e.data.error, true);
      return;
    }
    stop(true);
    report = e.data.report;
    aligned = e.data.aligned;
    corrected = true;
    $("report").disabled = $("after").disabled = false;
    $("single").disabled = $("split").disabled = !report.spans.some((r) => r.source >= 0);
    render();
  };
  worker.onerror = () => {
    if (id === revision) state("计算失败，请使用支持 Worker 的现代浏览器。", true);
  };
  worker.postMessage({ a, b, config: { radius: +$("radius").value, threshold: +$("threshold").value } });
}
function audio() {
  if (!ctx) ctx = new AudioContext({ sampleRate: sr });
  return ctx;
}
function stop(reset = false) {
  playSerial++;
  cancelAnimationFrame(raf);
  if (playing) {
    position = Math.min(duration(), Math.max(0, ctx.currentTime - playStart));
    playing.onended = null;
    playing.stop();
    playing.disconnect();
    playing = null;
  }
  if (reset) position = 0;
  cursor(position);
  $("play").textContent = "▶";
}
async function play() {
  if (!a || !b) return;
  stop();
  const id = playSerial;
  try {
    const ac = audio();
    await ac.resume();
    if (playSerial !== id) return;
    const mode = $("listen").value,
      B = corrected ? aligned : b;
    const out = ac.createBuffer(2, Math.round(duration() * sr), sr);
    if (mode === "mix") {
      const mix = out.getChannelData(0);
      for (let i = 0; i < mix.length; i++) mix[i] = ((a[i] || 0) + (B[i] || 0)) * 0.5;
      out.copyToChannel(mix, 1);
    } else {
      out.copyToChannel(mode === "b" ? B : a, 0);
      out.copyToChannel(mode === "a" ? a : B, 1);
    }
    playing = ac.createBufferSource();
    playing.buffer = out;
    const gain = ac.createGain();
    gain.gain.value = 0.7;
    playing.connect(gain);
    gain.connect(ac.destination);
    if (position >= duration() - 0.01) position = 0;
    playStart = ac.currentTime - position;
    playing.onended = () => {
      if (playSerial === id) stop(true);
    };
    playing.start(0, position);
    $("play").textContent = "Ⅱ";
    function tick() {
      cursor(Math.max(0, ac.currentTime - playStart));
      raf = requestAnimationFrame(tick);
    }
    tick();
  } catch {
    stop(true);
    state("无法播放，请检查音频权限。", true);
  }
}
function seek(t, autoplay = false) {
  const resume = !!playing || autoplay;
  stop(true);
  position = Math.min(duration(), Math.max(0, t));
  cursor(position);
  if (resume) play();
}
$("play").onclick = () => (playing ? stop() : play());
$("stop").onclick = () => stop(true);
$("listen").onchange = () => {
  if (playing) play();
};
$("timeline").onclick = (e) => {
  const box = $("timeline").getBoundingClientRect();
  seek(((e.clientX - box.left - 34) / (box.width - 34)) * duration());
};
for (const key of ["before", "after"])
  $(key).onclick = () => {
    const resume = !!playing;
    stop();
    corrected = key === "after";
    position = Math.min(position, duration());
    render();
    if (resume) play();
  };
for (const key of ["results", "caption"])
  $(key).onclick = (e) => {
    const b = e.target.closest("[data-time]");
    if (!b) return;
    corrected = true;
    render();
    seek(+b.dataset.time, true);
  };
$("guide").onclick = () => $("info").showModal();
$("close").onclick = () => $("info").close();
$("analyze").onclick = scan;
for (const key of ["radius", "threshold"]) $(key).onchange = scan;
for (const id of ["a", "b"])
  $(id).onclick = () => {
    side = id;
    $("file").click();
  };
$("file").onchange = async (e) => {
  const f = e.target.files[0],
    key = side;
  e.target.value = "";
  if (!f) return;
  const token = ++reading;
  try {
    stop(true);
    if (f.size > 64 * 1024 * 1024) throw Error("请导入不超过 64 MiB 的录音。");
    state("正在解码…");
    const raw = await audio().decodeAudioData(await f.arrayBuffer());
    if (token !== reading) return;
    if (raw.numberOfChannels > 2 || raw.duration < 3 || raw.duration > 180 || raw.sampleRate !== sr)
      throw Error("请使用 3–180 秒的单声道或双声道文件。");
    const samples = raw.getChannelData(0).slice();
    if (raw.numberOfChannels === 2) {
      const channel = raw.getChannelData(1);
      for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] + channel[i]) * 0.5;
    }
    if (sample) {
      sample = false;
      a = b = null;
      $("aFile").textContent = $("bFile").textContent = "点击载入录音";
    }
    if (key === "a") a = samples;
    else b = samples;
    $(key + "File").textContent = f.name;
    if (a && b) scan();
    else {
      invalidate();
      state("请载入另一条录音");
    }
  } catch (err) {
    state(err.message || "无法读取录音，请尝试 WAV 文件。", true);
  }
};
function demo() {
  reading++;
  sample = true;
  const data = R.demo();
  a = data.master;
  b = data.other;
  $("aFile").textContent = "现场录音 · 全程.wav";
  $("bFile").textContent = "相机收音 · 暂停两次.wav";
  $("radius").value = "5";
  $("threshold").value = ".27";
  scan();
}
$("demo").onclick = demo;
function save(name, type, body) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([body], { type }));
  link.download = "RoomSlate-" + name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
$("single").onclick = () => save("aligned.wav", "audio/wav", R.wav([aligned]));
$("split").onclick = () => save("review.wav", "audio/wav", R.wav([a, aligned]));
$("report").onclick = () =>
  save("timeline.json", "application/json", JSON.stringify({ version: 1, ...report }, null, 2));
let sizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(sizeTimer);
  sizeTimer = setTimeout(() => {
    wave();
    evidence();
  }, 50);
});
demo();
