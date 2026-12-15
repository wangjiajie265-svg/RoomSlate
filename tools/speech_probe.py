"""Local Windows speech smoke test with simulated delays and reflections."""
import json
import subprocess
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

root = Path(__file__).resolve().parents[1]
src = root/"build"
sample_rate, data = wavfile.read(src/"voice.wav")
rate = 24000
voice = resample_poly(data.astype(float), rate, sample_rate)
voice *= .72/max(abs(voice))
rng = np.random.default_rng(502)
delay = .375
slope = 1.00046
jumps = [(7.47,.86),(15.76,1.34)]
clock = np.arange(len(voice))/rate
ma = voice+rng.normal(0,.002,len(voice))
t = np.arange(int((len(voice)/rate-delay-sum(j for _,j in jumps))*rate/slope))/rate
target = delay+slope*t+sum((t>=at)*gap for at,gap in jumps)
b = .81*np.interp(target,clock,voice)
for ms,level in [(8,.17),(27,.12),(43,-.08)]:
    b += level*np.interp(target-ms/1000,clock,voice,left=0)
b += rng.normal(0,.004,len(t))
for name,track in [("a",ma),("b",b)]:
    track.astype("<f4").tofile(src/(name+".f32"))
program = """
const fs=require('node:fs'),R=require('./web/core');
const track=k=>{const bytes=fs.readFileSync('build/'+k+'.f32');return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)};
process.stdout.write(JSON.stringify(R.analyze(track('a'),track('b'))));
"""
result = json.loads(subprocess.check_output(["node","-e",program],cwd=root))
estimate=np.full_like(target,np.nan)
for i,q in enumerate(result["segments"]):
    predicted=q["delay"]+(1+q["slope"])*t
    for region in result["spans"]:
        if region["source"]==i:
            valid=(region["start"]<=predicted)&(predicted<region["end"])
            estimate[valid]=predicted[valid]
errors=abs(estimate-target)[::1200]
print("Speech duration",round(clock[-1],3),"seconds")
print("Mapped points",int(np.isfinite(errors).sum()),"of",len(errors))
print("Within 5 ms",int((errors<=.005).sum()),"of",len(errors))
print("Segments",len(result["segments"]))
print("Estimated breaks",[q.get("cut") for q in result["segments"][:-1]])
