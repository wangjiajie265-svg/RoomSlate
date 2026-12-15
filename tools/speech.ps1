# Optional Windows validation fixture. No audio is checked into the repository.
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech
$folder = Join-Path $PSScriptRoot "../build"
[void](New-Item -ItemType Directory -Path $folder -Force)
$voice = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
  $voice.SelectVoice("Microsoft Huihui Desktop")
  $voice.SetOutputToWaveFile((Join-Path $folder "voice.wav"))
  $voice.Speak("演出将在下午三点开始。请把门口的海报移到窗边，给来访的观众留出一条走廊。第一段是钢琴独奏，随后有一场简短的访谈。中场休息的时候，可以去大厅领取今天的节目单。请确认最后一排的朋友也能听清楚。录音结束后，记得给两台机器的文件分别命名。明天我们会把全部素材带到工作室，按照上台的顺序整理成片。")
} finally {
  $voice.Dispose()
}
