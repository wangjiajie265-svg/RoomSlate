# RoomSlate · 断录对齐

**One recording is continuous. The other recorder stopped twice.** Estimate a separate clock map for each supported section, inspect the evidence and export a stereo review file with unresolved regions left silent. The browser runs the analysis locally in a Web Worker. Chinese UI.

[Download RoomSlate.html](https://github.com/wangjiajie265-svg/RoomSlate/releases/download/v0.1.0/RoomSlate.html) · [Mobile preview](docs/mobile.png) · [24 test recordings](docs/benchmark.csv) · [Independent speech fixture](tools/speech_probe.py)

![RoomSlate showing three matches separated by two recording interruptions](docs/preview.png)

## 先听一次断录

1. 下载 HTML 后用浏览器打开。内置示例是一段程序生成的旋律。B 晚开始 420 毫秒，并有两次暂停。点播放，切换「原始」和「已对齐」。
2. 点击波形可跳转。粉色斜线是 B 轨无法可靠覆盖的区域。点击缺口按钮可从前半秒开始试听。时间映射表中的拟合残差只反映所用锚点的一致程度。
3. 用自己的录音时，把连续录音放在 A，把可能中断的放在 B。两者需有足够长的共同声音。搜索范围要覆盖初始偏移、累计暂停和漂移。较长的范围计算较慢，也可能遇到相似的重复片段。
4. 双轨 WAV 左声道为参考 A，右声道为对齐后的 B。也可以单独导出 B 或下载 JSON 时间映射。试听切换不改变导出内容。原始文件保持不变。

**限制**　每个文件 3–180 秒，最多 64 MiB。使用浏览器解码器，单声道或双声道输入，解码到 24 kHz。双声道取均值，因此反相立体声可能抵消。输出为 16 位 PCM 审听文件，分段线性重采样并在片段两端做约 5 毫秒淡化。不会补造丢失的声音。请保留原始文件，在专业剪辑前试听核对。

## From local matches to a split timeline

- Downsample to 2 kHz and pre-emphasize. For each 400 ms B window, search a bounded interval on A with normalized cross-correlation. Two real arrays share a forward complex FFT. A phase-only fallback can reconsider ambiguous energy peaks, with a repetition veto and peak-prominence checks.
- Refine at 24 kHz, considering both waveform and first-difference correlation. Correlation magnitude allows inverted polarity. The exported audio retains its source polarity.
- Require neighboring support, remove isolated jumps and fit each stable group with a median pairwise slope initialization followed by least-squares refinement. Each retained piece has at least four votes, or 1.6 seconds of anchor windows. Slopes exceeding ±3,000 ppm are rejected.
- For a positive delay jump with nearby evidence, compare both time maps in 10 ms windows around the suspected interruption. Require evidence on both sides before choosing a cut. Otherwise leave unsupported margins silent. The anchors are samples of evidence. The line between them is an estimate.
- Every mapping has the form `tA = delay + (1 + slope) * tB`. Export B only where exactly one supported segment covers A. Uncovered and multiply covered regions are zero-filled. In the JSON, non-negative span sources index the segments, −1 denotes no coverage and −2 denotes competing segments.

Weak evidence, repeated material, changing acoustics, edit boundaries, long silences and overlapping sources may cause errors or omissions. A gap alone cannot establish that somebody paused a recorder. This tool targets review and edit preparation. It does not guarantee phase-coherent mixing.

## Measurements

[Reproduce the sweep](tools/bench.js) using 24 generated 21-second recordings. The second channel is resampled at rates ranging from −940 to +1,140 ppm, has two interruptions, four noise settings and alternating polarity. Evaluate every 50 ms on the B clock against the known source map. Unmapped points count against the success rate. The constant-delay comparator knows the true offsets and chooses the single offset that covers the most points within ±5 ms.

| Method | Points within 5 ms | All points |
|---|---:|---:|
| Best single shift with ground truth | 3,144 | 8,780 |
| RoomSlate piecewise mapping | 8,733 | 8,780 |

42 points had no mapping and five mapped points exceeded 5 ms. The constant-shift comparison illustrates the cost of ignoring interruptions. It is not a comparison against other multi-segment tools.

A separate, locally generated Chinese speech fixture added 460 ppm drift, three delayed reflections, noise and two missing intervals. In the reference run, 676 of 694 probes were within 5 ms, 15 were unmapped, and three were outside tolerance. The estimator localized the first cut at 7.47 seconds and abstained on the second boundary. No microphone recordings were used for these benchmarks. Results on physical recordings have not been established.

## Build and verify

Use Node.js 22+ and Python 3.12. Only the browser test needs Playwright.

```sh
python build.py
node --test tests/core.test.js
node tools/bench.js
python -m pip install playwright
python -m playwright install chromium
python tests/browser.py
```

Optional Windows speech probe with PowerShell 7 and the Microsoft Huihui Desktop voice installed. Audio stays in the ignored build directory.

```powershell
python -m pip install numpy scipy
pwsh -File tools/speech.ps1
python tools/speech_probe.py
```

Tests cover packed convolution versus direct summation, positive and negative offsets, inverted polarity, drift, a repeating tone, silence, unrelated noise, the two pauses, WAV channels, file import and offline browser use.

## Related work

[audio-drift-sync](https://github.com/groundroot/audio-drift-sync) addresses clock drift. [PolySync](https://github.com/jianshuo/polysync) explores multicamera workflows. RoomSlate focuses on interrupted short recordings, displaying evidence, showing unsupported time explicitly and exporting a two-channel review track.

[MIT License](LICENSE)
