'use strict';
// Game loop: lighting moods, cameras, effects, HUD, input and the checkpoint run.
{
  const $ = id => document.getElementById(id), { clamp, lerp, damp, smooth } = G, W = G.world, V3 = THREE.Vector3;
  const C = c => new THREE.Color().setRGB(...c);
  // Linear HDR colours. el/az = sun elevation/azimuth in degrees.
  const TODS = {
    dawn: { name: 'Misty dawn', el: 13, az: 196, sun: [1, .66, .40], k: 5.4, zen: [.13, .25, .50], hor: [.74, .56, .46], gnd: [.055, .06, .035], amb: [.17, .22, .31], fog: .0052, fall: .075, cloud: .42, mie: .5, ex: 1.0, stars: 0, tint: [1.03, 1, .96] },
    noon: { name: 'Clear noon', el: 54, az: 215, sun: [1, .93, .80], k: 7.6, zen: [.07, .20, .54], hor: [.36, .52, .74], gnd: [.10, .10, .055], amb: [.24, .33, .44], fog: .0011, fall: .05, cloud: .5, mie: .3, ex: .80, stars: 0, tint: [1, 1, 1] },
    dusk: { name: 'Golden dusk', el: 10, az: 162, sun: [1, .54, .28], k: 5.2, zen: [.10, .15, .36], hor: [.84, .44, .29], gnd: [.06, .05, .03], amb: [.19, .15, .20], fog: .0048, fall: .07, cloud: .55, mie: .6, ex: .98, stars: .15, tint: [1.04, .99, .95] },
    night: { name: 'Night', el: 38, az: 185, sun: [.42, .58, 1], k: .55, zen: [.007, .015, .042], hor: [.024, .040, .075], gnd: [.004, .005, .004], amb: [.010, .016, .028], fog: .0085, fall: .08, cloud: .3, mie: .8, ex: 1.75, stars: 1, tint: [.97, 1, 1.05] }
  };
  const QUAL = {
    low: { name: 'Low', msaa: 0, refl: .35, steps: 18, sh: 1024, grass: .3, dpr: 1, max: .8 },
    med: { name: 'Medium', msaa: 4, refl: .7, steps: 26, sh: 2048, grass: .55, dpr: 1, max: 1 },
    high: { name: 'High', msaa: 4, refl: .8, steps: 38, sh: 4096, grass: 1, dpr: 1.5, max: 1 }
  };
  const store = { get: k => { try { return localStorage.getItem('thar.' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('thar.' + k, v); } catch { } } };

  let slow = 0, fast = 0, warm = 0, trial = null, locked = false;
  let r, scene, cam, sun, spot, pipe, thar, car, body, pm, envRT, T, tod = 'dawn', qual = 'high', scale = 1, time = 0, mode = 'load', race = false, runT = 0, started = false, cp = 0, camMode = 0, lights = false, bar = false, shake = 0, mud = 0, wet = .4, flood = 0;
  const S = G.state = { get mode() { return mode; }, get cp() { return cp; }, get car() { return car; }, get runT() { return runT; } };

  const applyTod = k => {
    tod = k; T = TODS[k]; const e = T.el * Math.PI / 180, a = T.az * Math.PI / 180, U = G.U, s = W.skyU;
    U.uSunDir.value.set(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)); U.uSunCol.value.copy(C(T.sun)).multiplyScalar(T.k); sun.color.copy(C(T.sun)); sun.intensity = T.k;
    s.uZen.value.copy(C(T.zen)); s.uHor.value.copy(C(T.hor)); s.uGnd.value.copy(C(T.gnd)); s.uStars.value = T.stars; s.uCloud.value = T.cloud; s.uMie.value = T.mie;
    U.uFogDen.value = T.fog; U.uFogFall.value = T.fall; U.uFogCol.value.copy(C(T.amb)).lerp(C(T.hor), .35).multiplyScalar(.9); W.bakeSunShadow(U.uSunDir.value);
    s.uDisc.value = 0; const es = new THREE.Scene(); es.add(W.sky); const n = pm.fromScene(es, 0, .1, 100); scene.add(W.sky); s.uDisc.value = k === 'night' ? .4 : 1; if (envRT) envRT.dispose(); envRT = n; scene.environment = n.texture;
    W.water.material.uniforms.uAmb.value.copy(C(T.amb)); pipe.fogU.uAmb.value.copy(C(T.amb)); pipe.fogU.uSky.value.copy(C(T.hor)).multiplyScalar(.7); pipe.fogU.uSun.value.copy(U.uSunCol.value); pipe.mFin.uniforms.uEx.value = T.ex; pipe.mFin.uniforms.uTint.value.copy(C(T.tint));
    W.flies.visible = k === 'night' || k === 'dusk'; lights = k !== 'noon'; parts.mat.uniforms.uL.value.copy(U.uSunCol.value).multiplyScalar(.13).add(C(T.amb));
    document.querySelectorAll('#tods .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k)); store.set('tod', k);
  };
  const applyQual = k => {
    qual = k; warm = slow = fast = 0; trial = null; locked = false; const q = QUAL[k]; Object.assign(pipe.cfg, { msaa: q.msaa, refl: q.refl, steps: q.steps }); scale = q.max; sun.shadow.normalBias = 170 / q.sh; if (sun.shadow.mapSize.x !== q.sh) { sun.shadow.mapSize.set(q.sh, q.sh); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    W.grass.forEach(g => g.geometry.instanceCount = Math.round(g.full * q.grass)); resize(); document.querySelectorAll('#quals .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k)); store.set('qual', k);
  };
  const resize = () => { const w = innerWidth || 1280, h = innerHeight || 720, q = QUAL[qual], d = Math.min(devicePixelRatio || 1, q.dpr); r.setPixelRatio(d); r.setSize(w, h, false); pipe.size(w * d, h * d, scale); cam.aspect = w / h; cam.updateProjectionMatrix(); };

  // ---- Particles: dust, mud clods, spray ----
  const parts = { n: 700, i: 0 };
  const buildParts = () => {
    const n = parts.n, g = new THREE.BufferGeometry(); parts.d = [...Array(n)].map(() => ({ life: 0, p: new V3(), v: new V3() }));
    for (const [k, s] of [['position', 3], ['aS', 3], ['aC', 3]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * s), s).setUsage(THREE.DynamicDrawUsage));
    parts.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uL: { value: new THREE.Color(1, 1, 1) }, uH: { value: 700 } },
      vertexShader: 'attribute vec3 aS,aC;varying vec3 vC;varying vec2 vA;uniform float uH;void main(){vC=aC;vA=aS.yz;vec4 p=viewMatrix*vec4(position,1.);gl_PointSize=clamp(aS.x*uH/-p.z,0.,420.);gl_Position=projectionMatrix*p;}',
      fragmentShader: 'varying vec3 vC;varying vec2 vA;uniform vec3 uL;float h(vec2 p){return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}void main(){vec2 u=gl_PointCoord-.5;float d=length(u)*2.,k=n(u*4.+vA.y*37.)*.6+n(u*9.+vA.y*91.)*.4,a=vA.y<0.?smoothstep(1.,.5,d):smoothstep(1.,.15,d+(k-.5)*.7);if(a*vA.x<.004)discard;gl_FragColor=vec4(vC*uL*(.8+.4*k),a*vA.x);}'
    });
    parts.m = new THREE.Points(g, parts.mat); parts.m.frustumCulled = false; parts.m.layers.set(1); parts.m.renderOrder = 6; scene.add(parts.m);
  };
  const emit = (p, v, s, grow, life, alpha, col, grav, drag, hard) => { const o = parts.d[parts.i = (parts.i + 1) % parts.n]; o.p.copy(p); o.v.copy(v); Object.assign(o, { s, grow, life, max: life, alpha, col, grav, drag, seed: hard ? -1 : Math.random() }); };
  const DUST = [.62, .33, .2], CLOD = [.24, .09, .04], SPRAY = [1.5, 1.45, 1.35], SOOT = [.05, .05, .05], pv = new V3(), vv = new V3(), R = () => Math.random() - .5;
  const stepParts = dt => {
    const a = parts.m.geometry.attributes, P = a.position.array, Q = a.aS.array, K = a.aC.array;
    parts.d.forEach((o, i) => { if (o.life > 0) { o.life -= dt; o.v.y -= o.grav * dt; o.v.multiplyScalar(Math.exp(-o.drag * dt)); o.p.addScaledVector(o.v, dt); o.s += o.grow * dt; if (o.seed < 0 && o.p.y < Math.max(0, W.gridH(o.p.x, o.p.z)) - .05) o.life = 0; } const t = o.life > 0 ? o.life / o.max : 0; P[i * 3] = o.p.x; P[i * 3 + 1] = o.p.y; P[i * 3 + 2] = o.p.z; Q[i * 3] = t > 0 ? o.s : 0; Q[i * 3 + 1] = t > 0 ? o.alpha * Math.min(1, t * 1.6) * Math.min(1, (1 - t) * 8 + .1) : 0; Q[i * 3 + 2] = o.seed || 0; if (o.col) K.set(o.col, i * 3); });
    a.position.needsUpdate = a.aS.needsUpdate = a.aC.needsUpdate = true;
  };

  // ---- Tyre tracks pressed into the ground ----
  const TK = { n: 420 };
  const buildTracks = () => {
    const q = TK.n * 4, g = new THREE.BufferGeometry(), ix = []; for (let i = 0; i < q; i++) { const a = i * 4; ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(q * 12), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(q * 12).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(q * 8), 2)); g.setIndex(ix);
    const m = G.patch(new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), { key: 'track', vpars: 'varying vec2 vTk;', vert: 'vTk=uv;', fpars: 'varying vec2 vTk;', surf: `float x=abs(vTk.x*2.-1.),y=vTk.y*9.;float l=smoothstep(.12,.3,abs(fract(y+x*1.2)-.5)*2.)*smoothstep(.03,.10,abs(x-.38))*smoothstep(.02,.07,abs(x-.74));
      diffuseColor.rgb=mix(vec3(.035,.014,.007),vec3(.12,.045,.02),l);diffuseColor.a=smoothstep(1.,.86,x)*(.42+.38*(1.-l));gR=mix(.35,.8,l);gHN=true;gN=normalize(vWN+vec3(dFdx(l),0.,dFdy(l))*.5);` });
    TK.g = g; TK.w = car.wh.map(() => ({ i: 0, last: null, d: 0 })); const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.receiveShadow = true; o.renderOrder = 1; o.layers.set(1); scene.add(o);
  };
  const stepTracks = () => {
    const P = TK.g.attributes.position, N = TK.g.attributes.normal, U = TK.g.attributes.uv; let ch = false;
    car.wh.forEach((w, k) => {
      const t = TK.w[k]; if (!w.on || w.water > .02 || w.trail < .15) { t.last = null; return; } const x = w.cp.x, z = w.cp.z;
      const l = t.last; if (l && (x - l.x) ** 2 + (z - l.z) ** 2 < .06) return; const sx = w.fz * .125, sz = -w.fx * .125, y = (a, b) => W.height(a, b) + .012, c = { x, z, a: [x + sx, y(x + sx, z + sz), z + sz], b: [x - sx, y(x - sx, z - sz), z - sz], n: w.n.clone(), d: 0 };
      if (l) { const st = Math.hypot(x - l.x, z - l.z); if (st < 1.5) { c.d = l.d + st; const q = (k * TK.n + t.i) * 4; t.i = (t.i + 1) % TK.n;[[l.a, l.n, 0, l.d], [l.b, l.n, 1, l.d], [c.a, c.n, 0, c.d], [c.b, c.n, 1, c.d]].forEach(([p, n, u, d], j) => { P.setXYZ(q + j, ...p); N.setXYZ(q + j, n.x, n.y, n.z); U.setXY(q + j, u, d); }); ch = true; } } t.last = c;
    }); if (ch) P.needsUpdate = N.needsUpdate = U.needsUpdate = true;
  };

  // ---- Input ----
  const keys = {}, touch = {}, drag = { on: false, x: 0, y: 0, yaw: 0, pit: 0, t: 9 };
  const input = dt => {
    let s = (keys.KeyA || keys.ArrowLeft || touch.tL ? 1 : 0) - (keys.KeyD || keys.ArrowRight || touch.tR ? 1 : 0), g = keys.KeyW || keys.ArrowUp || touch.tG ? 1 : 0, b = keys.KeyS || keys.ArrowDown || touch.tB ? 1 : 0, h = !!keys.Space;
    const p = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
    if (p) { const a = p.axes[0] || 0; if (Math.abs(a) > .12) s = -a; g = Math.max(g, p.buttons[7]?.value || 0); b = Math.max(b, p.buttons[6]?.value || 0); h = h || !!p.buttons[0]?.pressed; const e = i => { const d = !!p.buttons[i]?.pressed, was = keys['g' + i]; keys['g' + i] = d; return d && !was; }; if (e(3)) act('KeyC'); if (e(1)) act('KeyR'); if (e(2)) act('KeyL'); if (e(12)) drive(MODES[Math.max(0, MODES.indexOf(car.mode) - 1)]); if (e(13)) drive(MODES[Math.min(2, MODES.indexOf(car.mode) + 1)]); if (e(14)) act('KeyQ'); if (e(15)) act('KeyE'); if (e(9)) act('Escape'); }
    if (G.auto) { const n = nearestTrail(), L = W.trail.length, v = Math.abs(car.speed), q = W.trail[(n + Math.round(5 + v * .75)) % L], q2 = W.trail[(n + Math.round(12 + v * 1.6)) % L], f = car.fwd(), dx = q.x - car.p.x, dz = q.z - car.p.z, l = Math.hypot(dx, dz), lat = (f.z * dx - f.x * dz) / l, bend = 1 - (q2.dx * f.x + q2.dz * f.z), want = lerp(G.autoSpeed || 14, 5, clamp(bend * 2.5, 0, 1)); s = clamp(lat * 2.4, -1, 1); g = v < want ? .85 : 0; b = v > want + 3 ? .6 : 0; h = false; }
    return { steer: s, gas: g, brake: b, hand: h };
  };
  const nearestTrail = () => { let b = 0, d = 1e9; W.trail.forEach((t, i) => { const q = (t.x - car.p.x) ** 2 + (t.z - car.p.z) ** 2; if (q < d) { d = q; b = i; } }); return b; };
  const recover = () => { const t = W.trail[nearestTrail()]; car.place(t.x, t.z, t.dx, t.dz); flood = 0; TK.w.forEach(w => w.last = null); toast('Back on the trail'); };
  const CAMS = ['Chase camera', 'Bonnet camera', 'Driver camera', 'Trackside camera'];
  const MODES = ['2H', '4H', '4L'], MODE_TXT = { '2H': '2H   Rear-wheel drive', '4H': '4H   Four-wheel drive, high range', '4L': '4L   Four-wheel drive, low range' };
  const drive = q => { if (q === car.mode) { toast(MODE_TXT[q]); return; } const no = car.request(q); if (no) toast(no); else if (car.pend) toast('Shifting to ' + q); };
  // Indicators: L, R or H (hazards). A turn signal cancels itself once the wheel has gone over and come back.
  const sig = { m: '', t: 0, arm: 0, on: false, L: false, R: false }, SIG = { L: 'Left indicator', R: 'Right indicator', H: 'Hazard lights' };
  const signal = q => { const off = sig.m === q; sig.m = off ? '' : q; sig.t = sig.arm = 0; sig.on = false; toast(off ? SIG[q] + ' off' : SIG[q]); };
  const stepSignal = (dt, steer) => {
    if (sig.m === 'L' || sig.m === 'R') { const d = sig.m === 'L' ? 1 : -1; if (steer * d > .3) sig.arm += dt; else if (sig.arm > .45 && Math.abs(car.steer) < .04) { sig.m = ''; sig.arm = 0; } }
    const on = !!sig.m && sig.t % .7 < .36; sig.t += dt; if (on !== sig.on) { sig.on = on; G.audio.tick(on); } sig.L = on && sig.m !== 'R'; sig.R = on && sig.m !== 'L';
  };
  const act = k => {
    if (k === 'Escape' || k === 'KeyP') { if (mode === 'play') setMode('pause'); else if (mode === 'pause') setMode('play'); return; }
    if (k === 'KeyT') { const a = Object.keys(TODS); applyTod(a[(a.indexOf(tod) + 1) % a.length]); toast(T.name); }
    if (k === 'KeyL') lights = !lights; if (k === 'KeyB') { bar = !bar; if (bar) lights = true; toast(bar ? 'High beam' : 'Low beam'); }
    if (k === 'KeyM') { G.audio.on = !G.audio.on; toast(G.audio.on ? 'Sound on' : 'Sound off'); }
    if (mode !== 'play') return;
    if (k === 'KeyC') { camMode = (camMode + 1) % 4; side = null; drag.yaw = drag.pit = 0; toast(CAMS[camMode]); }
    if (k === 'KeyQ') signal('L'); if (k === 'KeyE') signal('R'); if (k === 'KeyZ') signal('H');
    if (k === 'KeyR') recover(); const dm = { Digit1: '2H', Digit2: '4H', Digit3: '4L', KeyF: MODES[(MODES.indexOf(car.mode) + 1) % 3] }[k]; if (dm) drive(dm); if (k === 'KeyU') $('hud').classList.toggle('off') || 0, $('hud').style.opacity = $('hud').classList.contains('off') ? 0 : 1;
  };
  let tt = 0; const toast = m => { const e = $('toast'); e.textContent = m; e.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), 1700); };
  const bind = () => {
    addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey) return; const btn = document.activeElement?.tagName === 'BUTTON'; if (/^(Arrow|Space)/.test(e.code) && mode === 'play') e.preventDefault(); if (btn && mode !== 'play' && /Space|Enter|Tab/.test(e.code)) return; if (!e.repeat) { keys[e.code] = true; act(e.code); if (e.code === 'KeyH') G.audio.horn(true); } });
    addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyH') G.audio.horn(false); });
    addEventListener('blur', () => { for (const k in keys) keys[k] = false; G.audio.horn(false); }); document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play' && !G.manual) setMode('pause'); }); addEventListener('resize', resize);
    const c = $('c'); c.addEventListener('pointerdown', e => { drag.on = true; drag.x = e.clientX; drag.y = e.clientY; c.setPointerCapture(e.pointerId); }); c.addEventListener('pointermove', e => { if (!drag.on) return; drag.yaw -= (e.clientX - drag.x) * .005; drag.pit = clamp(drag.pit + (e.clientY - drag.y) * .004, -.35, 1.1); drag.x = e.clientX; drag.y = e.clientY; drag.t = 0; }); for (const e of ['pointerup', 'pointercancel']) c.addEventListener(e, () => drag.on = false);
    if (matchMedia('(pointer:coarse)').matches) $('touch').hidden = false;
    for (const b of document.querySelectorAll('#touch button')) { b.addEventListener('pointerdown', e => { e.preventDefault(); touch[b.id] = true; if (b.id === 'tP') act('Escape'); const q = { tM: 'KeyF', tC: 'KeyC', tH: 'KeyL', tQ: 'KeyQ', tE: 'KeyE' }[b.id]; if (q) act(q); }); for (const e of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(e, () => touch[b.id] = false); }
    const chips = (box, obj, fn) => { for (const [k, v] of Object.entries(obj)) { const b = document.createElement('button'); b.className = 'chip'; b.dataset.k = k; b.textContent = v.name; b.onclick = () => fn(k); $(box).append(b); } }; chips('tods', TODS, applyTod); chips('quals', QUAL, applyQual); document.querySelectorAll('#modes button').forEach(b => b.onclick = () => { drive(b.dataset.m); $('c').focus(); });
    G.PAINTS.forEach(([n, c], i) => { const b = document.createElement('button'); b.className = 'paint'; b.style.background = c; b.title = n; b.setAttribute('aria-label', n); b.onclick = () => paint(i); $('paints').append(b); });
    $('race').onclick = () => begin(true); $('roam').onclick = () => begin(false); $('again').onclick = () => begin(true); $('resume').onclick = () => setMode('play'); $('recover').onclick = () => { recover(); setMode('play'); }; $('quit').onclick = $('fmenu').onclick = () => toMenu();
  };
  const paint = i => { thar.setPaint(i); $('pname').textContent = G.PAINTS[i][0]; document.querySelectorAll('.paint').forEach((b, j) => b.setAttribute('aria-pressed', i === j)); store.set('paint', i); };

  // ---- Modes ----
  const setMode = m => { mode = m; $('menu').hidden = m !== 'menu'; $('hud').hidden = m !== 'play' && m !== 'pause'; $('pause').hidden = m !== 'pause'; $('fin').hidden = m !== 'fin'; if (m === 'play') { $('c').focus(); G.audio.start(); } };
  const gates = () => W.gates.forEach((g, i) => { g.e.material = !race ? W.gateMats.idle : i < cp ? W.gateMats.done : i === cp ? W.gateMats.next : W.gateMats.idle; });
  const spawn = () => { const t = W.trail[12]; car.place(t.x, t.z, t.dx, t.dz); mud = .03; wet = .3; };
  const begin = rc => { race = rc; cp = 0; runT = 0; started = false; flood = 0; gates(); spawn(); camYaw = Math.atan2(W.trail[12].dx, W.trail[12].dz); drag.yaw = drag.pit = 0; bar = false; sig.m = ''; sig.L = sig.R = sig.on = false; setMode('play'); toast(rc ? 'Timer starts when you move' : 'Free roam'); };
  const toMenu = () => { race = false; gates(); spawn(); setMode('menu'); };
  const fmt = t => Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0');
  const finish = () => {
    const L = W.trailLen, m = runT < L / 13 ? 'Gold run' : runT < L / 10.5 ? 'Silver run' : runT < L / 8 ? 'Bronze run' : 'Trail complete', b = +store.get('best') || 0, rec = !b || runT < b; if (rec) store.set('best', runT.toFixed(2));
    $('fhead').textContent = m; $('ftime').textContent = fmt(runT); $('fbest').textContent = rec ? 'New best time. Gold is under ' + fmt(L / 13) + '.' : 'Best ' + fmt(b) + '. Gold is under ' + fmt(L / 13) + '.'; G.audio.beep(523, 659, 784, 1046); race = false; setMode('fin');
  };

  // ---- Cameras ----
  let camYaw = 0, side = null; const look = new V3(), cp3 = new V3(), camY = { v: 0 };
  const stepCam = dt => {
    const m = thar.group.position, f = car.fwd(), sp = car.v.length(), up = new V3(0, 1, 0).applyQuaternion(car.q); let fov = 58; cam.up.set(0, 1, 0);
    drag.t += dt; if (mode === 'play' && camMode === 0 && drag.t > 2.5 && sp > 3) { drag.yaw = damp(drag.yaw, 0, 2.5, dt); drag.pit = damp(drag.pit, 0, 2.5, dt); }
    if (mode === 'menu' || mode === 'load' || mode === 'fin') {
      const wide = innerWidth / innerHeight > 1.1, a = Math.atan2(f.x, f.z) + .62 + Math.sin(time * .07) * .34 + drag.yaw, d = wide ? 6.6 : 9.5, y = .95 + drag.pit * 4 + Math.sin(time * .11) * .15; fov = 36;
      cp3.set(m.x + Math.sin(a) * d, Math.max(m.y + y, Math.max(0, W.height(m.x + Math.sin(a) * d, m.z + Math.cos(a) * d)) + .35), m.z + Math.cos(a) * d); look.set(m.x, m.y + .82, m.z); if (wide && mode !== 'fin') { const s = 1.45; look.x -= Math.cos(a) * s * 1; look.z += Math.sin(a) * s * 1; } cam.position.copy(cp3); cam.lookAt(look);
    } else if (camMode === 0) {
      const vy = sp > 2.5 && car.speed > 0 ? Math.atan2(car.v.x + f.x * 6, car.v.z + f.z * 6) : Math.atan2(f.x, f.z); let d = vy - camYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); camYaw += d * (1 - Math.exp(-dt * (1.8 + sp * .16))); camY.v = Math.abs(camY.v - m.y) > 5 ? m.y : damp(camY.v, m.y, 9, dt);
      const a = camYaw + drag.yaw, dist = 5.35 + sp * .05, h = 1.9 + drag.pit * 4.5, sl = clamp((W.gridH(m.x + Math.sin(camYaw) * 7, m.z + Math.cos(camYaw) * 7) - W.gridH(m.x - Math.sin(camYaw) * 6, m.z - Math.cos(camYaw) * 6)) / 13, -.4, .4);
      cp3.set(m.x - Math.sin(a) * dist, camY.v + h - sl * 2.6, m.z - Math.cos(a) * dist); cp3.y = Math.max(cp3.y, Math.max(0, W.height(cp3.x, cp3.z)) + .75); cam.position.copy(cp3); look.set(m.x + Math.sin(a) * 1.8, camY.v + 1.22 + sl * 1.4, m.z + Math.cos(a) * 1.8); fov = 56 + Math.min(16, sp * .55); cam.lookAt(look);
    } else if (camMode < 3) {
      const o = camMode === 1 ? [0, 1.40, .75] : [-.37, 1.475, -.33]; cam.position.set(...o).applyQuaternion(car.q).add(m); cam.up.copy(up); const a = drag.yaw, p = (camMode === 2 ? -.20 : -.05) - drag.pit * .7; look.set(Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p)).applyQuaternion(car.q).add(cam.position); cam.lookAt(look); fov = camMode === 1 ? 66 : 70;
    } else {
      if (!side || side.distanceTo(m) > 38) { const n = W.trail[(nearestTrail() + 22) % W.trail.length], s = Math.random() < .5 ? -1 : 1; side = new V3(n.x + n.dz * 6.5 * s, 0, n.z - n.dx * 6.5 * s); side.y = Math.max(0, W.height(side.x, side.z)) + .9; } cam.position.copy(side); cam.lookAt(m.x, m.y + .9, m.z); fov = clamp(900 / (side.distanceTo(m) + 8), 18, 62);
    }
    shake = damp(shake, 0, 6, dt); if (shake > .01) { cam.position.x += R() * shake * .1; cam.position.y += R() * shake * .1; }
    if (Math.abs(cam.fov - fov) > .05) { cam.fov = mode === 'play' ? damp(cam.fov, fov, 5, dt) : fov; cam.updateProjectionMatrix(); }
  };

  // ---- HUD ----
  let mapBase, hudT = 0, fpsA = 16;
  const buildMap = () => {
    const n = 768, c = mapBase = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), im = g.createImageData(n, n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = i - n / 2, z = j - n / 2, h = W.gridH(x, z), s = clamp(.75 + (W.gridH(x + 2, z + 2) - h) * -.22, .4, 1.3), o = (j * n + i) * 4, q = h < 0 ? [52, 92, 102] : W.slope(x, z) > .25 ? [104 * s, 98 * s, 88 * s] : [62 * s, 88 * s, 44 * s]; im.data.set([...q, 255], o); } g.putImageData(im, 0, 0);
    g.strokeStyle = '#e8b48c'; g.lineWidth = 5; g.lineJoin = 'round'; g.beginPath(); W.trail.forEach((t, i) => i ? g.lineTo(t.x + n / 2, t.z + n / 2) : g.moveTo(t.x + n / 2, t.z + n / 2)); g.closePath(); g.stroke();
  };
  const hud = dt => {
    if ((hudT += dt) < .05) return; hudT = 0; const f = car.fwd(), hd = Math.atan2(f.x, f.z), kmh = Math.round(Math.abs(car.speed) * 3.6);
    const gt = car.pend && car.pend.lo ? 'N' : car.gear < 0 ? 'R' : '' + car.gear; $('iL').style.opacity = sig.L ? 1 : .12; $('iR').style.opacity = sig.R ? 1 : .12; $('spd').textContent = kmh; $('rpm').setAttribute('stroke-dasharray', clamp((car.rpm - 400) / 43, 0, 100).toFixed(1) + ' 120'); $('gear').textContent = gt + '  ' + car.mode;
    const pd = car.pend; document.querySelectorAll('#modes button').forEach(b => { b.classList.toggle('sel', b.dataset.m === car.mode && !pd); b.classList.toggle('wait', !!pd && b.dataset.m === pd.m); });
    const four = car.mode !== '2H' && !(pd && pd.lo); $('shF').style.stroke = four ? '#fff' : 'rgba(255,255,255,.22)'; $('shR').style.stroke = pd && pd.lo ? 'rgba(255,255,255,.22)' : '#fff'; $('tc').style.fill = car.low ? '#ffb02e' : four ? '#58e39a' : '#fff'; $('dl').style.opacity = car.lock > 0 ? 1 : 0; if (car.bind && !hud.b) toast('Shafts are wound up. Drive straight to release 4H'); hud.b = car.bind;
    car.wh.forEach((w, i) => { const e = $('w' + i).style, s = Math.abs(w.om * .394 - car.speed); e.fill = !w.on ? 'transparent' : s > 2.5 ? '#ff5a3c' : s > .9 ? '#ffb02e' : '#fff'; });
    $('hud').classList.toggle('cab', camMode === 2); if (camMode === 2) thar.cluster(kmh, car.rpm, gt, car.pend && time % .5 < .25 ? '' : car.pend ? car.pend.m : car.mode, car.low || car.pend, sig.L, sig.R); $('time').hidden = !race; $('time').textContent = fmt(runT); $('cp').textContent = race ? 'Gate ' + (cp + 1) + ' of ' + W.gates.length : 'Free roam'; $('next').hidden = !race;
    if (race) { const g = W.gates[cp], dx = g.x - car.p.x, dz = g.z - car.p.z, vd = cam.getWorldDirection(pv), a = Math.atan2(dx, dz) - Math.atan2(vd.x, vd.z); $('arrow').style.transform = `rotate(${-a}rad)`; $('dist').textContent = Math.round(Math.hypot(dx, dz)) + ' m'; }
    const pit = Math.asin(clamp(f.y, -1, 1)) * 57.3, l = new V3(1, 0, 0).applyQuaternion(car.q), rl = Math.asin(clamp(l.y, -1, 1)) * 57.3; $('pit').setAttribute('transform', `rotate(${-pit})`); $('rol').setAttribute('transform', `rotate(${rl})`); $('pt').textContent = Math.round(pit) + '° pitch'; $('rl').textContent = Math.round(Math.abs(rl)) + '° roll'; $('rl').style.color = Math.abs(rl) > 32 ? '#ffb3a8' : '';
    const w = car.water; $('wade').hidden = w < .1; if (w >= .1) { $('wtx').textContent = `Water ${Math.round(w * 1000)} mm of 650`; const b = document.querySelector('#wade b'); b.style.width = clamp(w / .65 * 100, 0, 100) + '%'; b.style.background = w > .65 ? '#ff5a4d' : '#fff'; }
    const c = $('map'), g = c.getContext('2d'), n = c.width, z = 1.35; g.save(); g.fillStyle = '#39423a'; g.fillRect(0, 0, n, n); g.translate(n / 2, n / 2); g.rotate(hd + Math.PI); g.scale(-1 * -1, 1); g.scale(z, z); g.translate(-car.p.x, -car.p.z); g.drawImage(mapBase, -384, -384);
    if (race) W.gates.forEach((q, i) => { g.fillStyle = i < cp ? '#58e39a' : i === cp ? '#ff2b1c' : '#fff'; g.beginPath(); g.arc(q.x, q.z, i === cp ? 8 : 4.5, 0, 7); g.fill(); }); g.restore(); g.save(); g.translate(n / 2, n / 2); g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -17); g.lineTo(12, 14); g.lineTo(0, 7); g.lineTo(-12, 14); g.closePath(); g.stroke(); g.fill(); g.restore();
    $('fps').textContent = Math.round(1000 / fpsA) + ' fps';
  };

  // ---- Per-frame world state ----
  const lb = { x: new V3(), y: new V3() }, tmp = new V3(), hl = new V3();
  const sync = dt => {
    const U = G.U; thar.group.position.copy(car.toModel()); thar.group.quaternion.copy(car.q); thar.pose(car.wh.map(w => w.hy), car.wh.map(w => w.steer), car.wh.map(w => w.spin)); thar.flags.visible = mode === 'menu' || mode === 'load'; thar.controls({ mode: MODES.indexOf(car.pend ? car.pend.m : car.mode), gear: car.pend && car.pend.lo ? 0 : car.gear, clutch: car.clutch, brake: car.held ? .5 : car.brake, gas: car.throttle }, dt); thar.group.updateMatrixWorld(true);
    U.uTime.value = time; cam.getWorldDirection(pv); U.uGF.value.set(pv.x, pv.z).normalize(); U.uCarInv.value.copy(thar.group.matrixWorld).invert(); U.uCarPos.value.copy(car.p); U.uMud.value = mud; U.uWet.value = wet;
    thar.lamps({ lights, high: bar, brake: mode !== 'menu' && mode !== 'load' && car.brake > .1, reverse: car.gear < 0, left: sig.L, right: sig.R });
    const D = U.uSunDir.value, sz = 104, tx = sz / sun.shadow.mapSize.x; lb.x.set(D.z, 0, -D.x).normalize(); lb.y.crossVectors(D, lb.x); tmp.copy(car.p).addScaledVector(car.fwd(), mode === 'play' ? 12 : 0); const a = tmp.dot(lb.x), b = tmp.dot(lb.y); tmp.addScaledVector(lb.x, Math.round(a / tx) * tx - a).addScaledVector(lb.y, Math.round(b / tx) * tx - b); sun.target.position.copy(tmp); sun.position.copy(tmp).addScaledVector(D, 130); sun.target.updateMatrixWorld();
    const F = pipe.fogU, m = thar.group.matrixWorld; F.uHL.value[0].set(.505, .945, 1.79).applyMatrix4(m); F.uHL.value[1].set(-.505, .945, 1.79).applyMatrix4(m); hl.set(0, bar ? -.02 : -.07, 1).applyQuaternion(car.q).normalize(); F.uHD.value.copy(hl); const nt = tod === 'night'; F.uHI.value = lights ? (nt ? 2.4 : 1.5) * (bar ? 1.8 : 1) : 0;
    spot.position.set(0, 1.0, 2.02).applyMatrix4(m); spot.target.position.copy(spot.position).addScaledVector(hl, 10); spot.target.updateMatrixWorld(); spot.intensity = lights ? (bar ? 230 : 120) : 0; spot.angle = bar ? .66 : .62; spot.shadow.autoUpdate = lights && nt; spot.shadow.intensity = nt ? 1 : 0;
    const fl = .8 + .2 * Math.sin(time * 11) * Math.sin(time * 7.3); W.fireLight.intensity = (nt ? 60 : 26) * fl; F.uLp.value[0].set(W.fire.x, W.fire.y + .3, W.fire.z, .5); F.uLc.value[0].setRGB(3.2 * fl, 1.2 * fl, .3 * fl); const g = race ? W.gates[cp] : null; if (g) { F.uLp.value[1].set(g.x, g.y + 2.6, g.z, .16); F.uLc.value[1].setRGB(1.5, .26, .10); } else F.uLc.value[1].setRGB(0, 0, 0);
    W.bulbMat.emissiveIntensity = tod === 'noon' ? 2 : 9; W.gateMats.next.emissiveIntensity = 8 + 3 * Math.sin(time * 4);
    W.water.material.uniforms.uWh.value.forEach((v, i) => { const w = car.wh[i], s = Math.min(1, Math.abs(w.om) * .06); v.set(w.cp.x, w.cp.z, w.water > .01 ? .12 + s * .9 : 0, w.water > .01 ? s : 0); });
  };
  const wheelFx = dt => {
    const sp = car.v.length(); let any = 0;
    for (const w of car.wh) {
      if (!w.on) continue; any = Math.max(any, w.water); pv.copy(w.cp).addScaledVector(car.fwd(), -.25); const back = -Math.sign(w.om) * Math.min(6, Math.abs(w.om * .394) * .35);
      if (w.water > .04) { const n = Math.min(4, sp * .5 + w.slip * .4); for (let i = 0; i < n; i++) if (Math.random() < dt * 60 * .8) { pv.y = .03; vv.set(w.fz * w.s * (1 + sp * .22) * Math.random() + w.fx * back * .3 + R() * 1.5 + car.v.x * .35, 1 + Math.random() * (1.2 + sp * .28), -w.fx * w.s * (1 + sp * .22) * Math.random() + w.fz * back * .3 + R() * 1.5 + car.v.z * .35); if (Math.random() < .6) emit(pv, vv, .035 + Math.random() * .05, 0, .9, .75, SPRAY, 9.8, .3, true); else emit(pv, vv, .3, 1.3, .7, .16, SPRAY, 6, 1.4); } }
      else {
        const k = w.trail, s = w.slip + sp * .10; if (k > .2 && s > .8 && Math.random() < dt * Math.min(48, s * 7)) { vv.set(R() * .8 + w.fx * back * .35 + car.v.x * .25, .35 + Math.random() * .7, R() * .8 + w.fz * back * .35 + car.v.z * .25); emit(pv, vv, .4, 1.7, 1.5, Math.min(.17, .035 + s * .011), DUST, -.12, 1.5); }
        if (w.slip > 1.2 && Math.random() < dt * Math.min(70, w.slip * 14)) { vv.set(R() * 1.6 + w.fx * back * .8, 1.4 + Math.random() * 2.6, R() * 1.6 + w.fz * back * .8); emit(pv, vv, .02 + Math.random() * .05, 0, 1.3, .95, CLOD, 9.8, .15, true); }
      }
    }
    if (Math.random() < dt * (3 + car.throttle * 14)) { pv.set(.52, .445, -1.98).applyMatrix4(thar.group.matrixWorld); vv.copy(car.v).multiplyScalar(.6).addScaledVector(car.fwd(), -.8); vv.y += .25; emit(pv, vv, .10, .7, .8, .05 + car.throttle * .06, SOOT, -.3, 1.6); }
    if (any > .05) { mud = damp(mud, .10, any * .8 * Math.min(1, sp / 3), dt); wet = damp(wet, 1, 2, dt); } else { mud = Math.min(1, mud + dt * sp * .0011 * (car.wh[2].trail > .3 ? 1 : .35) + dt * Math.min(car.wh[2].slip, 6) * .004); wet = damp(wet, .12, .06, dt); }
    if (any > .1 && !wheelFx.in && sp > 3) G.audio.splash(sp); wheelFx.in = any > .1;
  };
  const step = dt => {
    time += dt;
    if (mode === 'play') {
      const inp = input(dt); if (!started && (inp.gas || inp.brake)) started = true; if (race && started) runT += dt;
      stepSignal(dt, inp.steer); car.step(dt, inp); if (car.hit > 1.6) { G.audio.thud(car.hit); shake = Math.min(3, shake + car.hit * .3); }
      for (const e of car.ev) { if (e === 'grind') { G.audio.grind(); shake = Math.min(2, shake + .5); } else { G.audio.clunk(); if (e === 'engaged') toast(MODE_TXT[car.mode]); } } car.ev.length = 0;
      wheelFx(dt); stepTracks();
      if (race) { const g = W.gates[cp], dx = car.p.x - g.x, dz = car.p.z - g.z; if (dx * dx + dz * dz < 34 && dx * g.dx + dz * g.dz > -1) { cp++; if (cp >= W.gates.length) { cp = W.gates.length - 1; finish(); } else { toast('Gate ' + cp + '   ' + fmt(runT)); G.audio.beep(660, 880); } gates(); } }
      if (car.water > 1.05) { flood += dt; if (flood > 2.2) { recover(); toast('Engine flooded. Recovered to the trail.'); } } else flood = Math.max(0, flood - dt);
      if (car.up < .25 && car.v.length() < 1.5) { flip += dt; if (flip > 1.6) { toast('Rolled over. Press R to recover.'); flip = 0; } } else flip = 0;
      hud(dt);
    } else if (mode !== 'pause') car.step(dt, { steer: mode === 'menu' ? .42 : 0, gas: 0, brake: mode === 'fin' ? .6 : 0, hand: true });
    if (mode !== 'pause') stepParts(dt);
    sync(dt); stepCam(dt); cam.updateMatrixWorld(); W.updateLOD(cam.position); W.updatePools(cam.position); parts.mat.uniforms.uH.value = pipe.main.height / (2 * Math.tan(cam.fov * .00873)); G.audio.update(car, mode === 'play');
  };
  let flip = 0;
  const draw = () => pipe.render({ water: W.water.material, waterVisible: seesWater(), time });
  const fr = new THREE.Frustum(), pm4 = new THREE.Matrix4(), seesWater = () => { fr.setFromProjectionMatrix(pm4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); return W.wet.some(s => s.center.distanceToSquared(cam.position) < 9e4 && fr.intersectsSphere(s)); };
  G.sim = (dt, n) => { for (let i = 0; i < n; i++) step(dt); };
  G.begin = rc => begin(rc);
  G.frame = (dt, n = 1) => { for (let i = 0; i < n; i++) step(dt); draw(); };

  let prev = 0;
  const loop = t => {
    requestAnimationFrame(loop); if (G.manual) { prev = t; return; } const ms = t - prev; prev = t; const dt = clamp(ms / 1000, .001, .05); step(dt); draw(); if (ms > 250) return; fpsA = lerp(fpsA, ms, .05);
    // Dynamic resolution: step down when slow, but undo it if pixels were not the bottleneck.
    if (++warm < 90) return;
    if (trial) { if (++trial.n > 70) { if (fpsA > trial.ms * .93) { scale = trial.s; locked = true; resize(); } trial = null; slow = 0; } return; }
    if (fpsA > 24) { slow++; fast = 0; } else if (fpsA < 14) { fast++; slow = 0; } else slow = fast = 0;
    if (slow > 60 && scale > .6 && !locked) { trial = { s: scale, ms: fpsA, n: 0 }; scale = Math.max(.6, scale - .15); slow = 0; resize(); }
    else if (fast > 400 && scale < QUAL[qual].max) { scale = Math.min(QUAL[qual].max, scale + .1); fast = 0; resize(); }
  };

  G.boot = async () => {
    const msg = $('lmsg'), bar_ = document.querySelector('#bar i'), tick = (m, p) => { msg.textContent = m; bar_.style.width = p + '%'; return new Promise(k => setTimeout(k, 30)); };
    await tick('Baking mud, rock and bark', 8);
    r = new THREE.WebGLRenderer({ canvas: $('c'), antialias: false, powerPreference: 'high-performance', stencil: false, depth: false }); r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false; r.info.autoReset = false; G.renderer = r;
    G.bakeTextures(r); try { await Promise.race([Promise.all([document.fonts.load('900 96px Saira'), document.fonts.load('italic 900 96px Saira'), document.fonts.load('96px "Saira Stencil One"')]), new Promise(k => setTimeout(k, 2500))]); } catch { }
    scene = G.scene = new THREE.Scene(); cam = G.cam = new THREE.PerspectiveCamera(58, 1, .12, 4500); cam.layers.enable(1); pm = new THREE.PMREMGenerator(r);
    for (let i = 0; i < W.steps.length; i++) { await tick(W.steps[i][0], 18 + i * 14); W.steps[i][1](scene); }
    await tick('Assembling the Thar', 74); thar = G.thar = G.buildThar(); scene.add(thar.group); car = new G.Car();
    sun = new THREE.DirectionalLight('#fff', 4); sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 1, far: 290 }); sun.shadow.bias = -.00025; sun.shadow.normalBias = .035; sun.shadow.radius = 1.6; scene.add(sun, sun.target);
    spot = new THREE.SpotLight('#ffe7c4', 0, 95, .62, .8, 1.02); spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); spot.shadow.camera.near = .3; spot.shadow.bias = -.002; spot.shadow.normalBias = .03; spot.shadow.needsUpdate = true; scene.add(spot, spot.target);
    pipe = G.pipe = new G.Pipeline(r, scene, cam, sun); buildParts(); buildTracks(); buildMap(); bind();
    await tick('Warming up the diesel', 88); const gl = r.getContext(), di = gl.getExtension('WEBGL_debug_renderer_info'), gpu = di ? gl.getParameter(di.UNMASKED_RENDERER_WEBGL) : ''; G.gpu = gpu;
    const sq = store.get('qual'), st = store.get('tod'); applyTod(TODS[st] ? st : 'dawn'); applyQual(QUAL[sq] ? sq : /RTX|GTX|Radeon RX|Apple M|Arc/i.test(gpu) ? 'high' : /SwiftShader|llvmpipe/i.test(gpu) || matchMedia('(pointer:coarse)').matches ? 'low' : 'med'); paint(clamp(+store.get('paint') || 0, 0, G.PAINTS.length - 1));
    toMenu(); W.updateLOD(car.p, 60); W.updatePools(car.p, true); G.frame(1 / 60, 40); await tick('Ready', 100); $('load').style.opacity = 0; setTimeout(() => $('load').remove(), 750); requestAnimationFrame(loop);
  };
}
