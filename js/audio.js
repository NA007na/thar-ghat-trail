'use strict';
// Synthesised sound: diesel engine, tyres on gravel, wind, water, horn, impacts.
{
  const A = G.audio = { on: true, ready: false };
  let c, out, eng, sub, engF, engG, tyre, tyreF, wind, water, clat, whn, whG;
  const noise = () => { const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.start(0, Math.random()); return s; };
  const gain = (v, to) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
  const filt = (t, f, q, to) => { const n = c.createBiquadFilter(); n.type = t; n.frequency.value = f; n.Q.value = q; n.connect(to); return n; };
  A.start = () => {
    if (A.ready) { c.resume(); return; }
    try { c = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    out = gain(.55, c.destination); engG = gain(.0, out); engF = filt('lowpass', 500, .8, engG);
    const wave = k => { const n = 24, re = new Float32Array(n), im = new Float32Array(n); for (let i = 1; i < n; i++) im[i] = (i % 2 ? 1 : .75) / Math.pow(i, k) * (i % 4 === 0 ? 1.5 : 1); return c.createPeriodicWave(re, im); };
    eng = c.createOscillator(); eng.setPeriodicWave(wave(.85)); eng.connect(gain(.5, engF)); eng.start(); sub = c.createOscillator(); sub.setPeriodicWave(wave(1.3)); sub.connect(gain(.55, engF)); sub.start();
    clat = gain(0, filt('bandpass', 1900, 1.4, out)); const am = gain(0, clat.gain); eng.connect(am); A.am = am; noise().connect(clat);
    tyre = gain(0, out); tyreF = filt('bandpass', 420, .7, tyre); noise().connect(tyreF); wind = gain(0, out); noise().connect(filt('lowpass', 480, .4, wind)); water = gain(0, out); noise().connect(filt('bandpass', 950, .5, water));
    whn = c.createOscillator(); whn.type = 'triangle'; whG = gain(0, filt('lowpass', 1800, .7, out)); whn.connect(whG); whn.start();
    A.ready = true;
  };
  A.update = (car, active) => {
    if (!A.ready) return; const t = c.currentTime, s = (p, v, k = .06) => p.setTargetAtTime(v, t, k), on = A.on && active ? 1 : 0, f = car.rpm / 60 * 2, sp = car.v.length(), gr = car.wh.reduce((a, w) => a + (w.on ? 1 : 0), 0) / 4, sl = car.wh.reduce((a, w) => a + Math.min(w.slip, 8), 0) / 4;
    const ps = Math.abs(car.wh[2].om + car.wh[3].om) / 2 * 3.73, lo = car.low ? 1 : .22; s(whn.frequency, 60 + ps * (car.low ? 13 : 6)); s(whG.gain, on * lo * Math.min(.05, ps * .0011) * (.5 + car.throttle * .5)); s(eng.frequency, f); s(sub.frequency, f / 2); s(engF.frequency, 260 + car.throttle * 900 + car.rpm * .16); s(engG.gain, on * (.13 + car.throttle * .13)); s(A.am.gain, on * .028);
    s(tyre.gain, on * gr * Math.min(.34, sp * .010 + sl * .045)); s(tyreF.frequency, 280 + sp * 16 + sl * 40); s(wind.gain, on * Math.min(.3, sp * sp * .00035)); s(water.gain, on * (car.water > .04 ? Math.min(.42, .04 + sp * .06) : 0), .1);
  };
  const burst = (type, f, q, v, d) => { if (!A.ready || !A.on) return; const g = gain(0, out), n = noise(), t = c.currentTime; n.connect(filt(type, f, q, g)); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d); n.stop(t + d); };
  A.thud = v => burst('lowpass', 170, 1, Math.min(1.1, v * .17), .32);
  A.grind = () => { for (let i = 0; i < 6; i++) setTimeout(() => burst('bandpass', 700 + i % 2 * 420, 5, .8, .09), i * 55); };
  A.clunk = () => { burst('lowpass', 210, 2, .7, .12); setTimeout(() => burst('bandpass', 900, 3, .35, .06), 40); };
  A.tick = on => burst('bandpass', on ? 2300 : 1700, 6, .5, .035);
  A.splash = v => burst('bandpass', 1300, .4, Math.min(.5, v * .06), .7);
  A.beep = (...fs) => { if (!A.ready || !A.on) return; fs.forEach((f, i) => { const o = c.createOscillator(), g = gain(0, out), t = c.currentTime + i * .11; o.type = 'triangle'; o.frequency.value = f; o.connect(g); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(.2, t + .015); g.gain.exponentialRampToValueAtTime(.001, t + .32); o.start(t); o.stop(t + .35); }); };
  let hn = null;
  A.horn = d => { if (!A.ready || !A.on) d = false; if (d && !hn) { hn = [415, 522].map(f => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const g = gain(.09, out); o.connect(filt('lowpass', 2200, 1, g)); o.start(); return o; }); } else if (!d && hn) { hn.forEach(o => o.stop()); hn = null; } };
}
