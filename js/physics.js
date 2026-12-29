'use strict';
// Rigid-body 4x4: four sprung wheels, combined-slip tyres, water drag, hull contacts.
// Driveline: diesel > single-plate clutch > 6R320M 6-speed manual > part-time transfer case (2H / 4H / 4L, 2.48:1 low).
// The driver's clutch foot and gear changes are automated: feet off, change, back in.
//   2H  rear axle only.
//   4H  front and rear shafts locked together, no centre differential, so tight turns wind the shafts up.
//   4L  the same lock through the reduction gears: 2.48x torque, 2.48x slower, idle crawl and engine braking.
// Rear axle: automatic locking differential. Front axle: open, with brake traction control.
{
  const { clamp, damp, smooth } = G, V = THREE.Vector3, W = G.world;
  const M = 1820, IX = 2900, IY = 3100, IZ = 1050, CG = .66, WR = .394, TR = .762, WB = 1.225;
  const K = 37000, CB = 3300, CR = 4300, DROOP = .13, TRAVEL = .27, ARB = 12500, IW = 2.4;
  const GEARS = [3.963, 2.21, 1.422, 1, .799, .716], REV = 3.553, FD = 4.3, LOW = 2.48, IE = .30, RPM = 9.549;
  const HULL = [[.72, .52, 1.88], [-.72, .52, 1.88], [.74, .50, -1.88], [-.74, .50, -1.88], [.78, .50, .1], [-.78, .50, .1], [0, .36, .9], [0, .36, -.4], [.62, 1.12, 1.7], [-.62, 1.12, 1.7], [.70, 1.80, .35], [-.70, 1.80, .35], [.70, 1.80, -1.75], [-.70, 1.80, -1.75], [.80, 1.12, -.3], [-.80, 1.12, -.3]].map(p => new V(p[0], p[1] - CG, p[2]));

  G.Car = class {
    constructor() {
      this.p = new V(); this.q = new THREE.Quaternion(); this.v = new V(); this.w = new V();
      this.wh = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([s, f]) => ({ s, f, om: 0, tq: 0, spin: 0, c: DROOP, hy: WR, on: false, slip: 0, steer: 0, water: 0, cp: new V(), n: new V(0, 1, 0), N: 0, trail: 0 }));
      this.steer = 0; this.gear = 1; this.rpm = 850; this.mode = '4H'; this.pend = null; this.bind = false; this.we = 88; this.wtf = 0; this.fl = 0; this.tw = 0; this.ts = 0; this.lock = 0; this.held = true; this.ht = 0; this.tout = 0; this.ev = []; this.shift = 0; this.cool = 0; this.clutch = 0; this.throttle = 0; this.brake = 0; this.water = 0; this.hit = 0; this.air = 0; this.up = 1; this.speed = 0;
    }
    place(x, z, dx, dz) {
      const y = Math.max(W.height(x, z), W.height(x + dx, z + dz), W.height(x - dx, z - dz)); this.p.set(x, y + CG + .12, z); this.q.setFromAxisAngle(new V(0, 1, 0), Math.atan2(dx, dz)); this.v.set(0, 0, 0); this.w.set(0, 0, 0);
      for (const w of this.wh) { w.om = 0; w.c = DROOP; } this.steer = 0; this.gear = 1; this.tw = this.ts = this.wtf = 0; this.lock = 0; this.held = true;
    }
    get low() { return this.mode === '4L'; }
    /* Move the transfer-case lever. Returns a refusal message, or null once the shift has begun. */
    request(m) {
      if (this.pend || m === this.mode) return null; const v = Math.abs(this.speed) * 3.6, lo = m === '4L' || this.low, o = this.wh;
      if (lo && v > 3) { this.ev.push('grind'); return m === '4L' ? 'Stop first, then select 4L' : 'Stop first, then leave 4L'; }
      if (v > 80) return 'Slow below 80 km/h to change drive mode';
      if (this.mode === '2H' && !lo && Math.abs(o[2].om + o[3].om - o[0].om - o[1].om) > 16) { this.ev.push('grind'); return 'Rear wheels are spinning. Ease off, then select 4H'; }
      this.pend = { m, t: lo ? 1.3 : .6, lo }; this.ev.push('lever'); return null;
    }
    /* input: {steer -1..1, gas 0..1, brake 0..1, hand bool} — brake at standstill selects reverse */
    step(dt, inp) {
      const n = Math.max(1, Math.round(dt / (1 / 360))), h = dt / n; this.hit = 0;
      const vf = this.fwd().dot(this.v), a = Math.abs(vf);
      const target = inp.steer * (.60 - .44 * smooth(3, 26, a)); this.steer += clamp(target - this.steer, -dt * 1.9, dt * 1.9);
      let gas = inp.gas, brk = inp.brake;
      if (this.gear > 0 && brk > .1 && vf < .6 && gas < .1) this.gear = -1; else if (this.gear < 0 && gas > .1 && vf > -.6) this.gear = 1;
      if (this.gear < 0) { gas = inp.brake; brk = inp.gas; }
      // Hill hold. In 4L it only sets after the brake is used, so lifting off the pedal leaves the car crawling at idle.
      if (gas > .05) { // release once the wheels carry the slope, or after 0.9 s
        this.ht += dt; if (this.ht > .9 || Math.abs(this.tout) > M * 9.81 * WR * Math.abs(this.fwd().y) * 1.05 + 150) this.held = false;
      } else { this.ht = 0; if (a < .7 && (!this.low || brk > .1 || inp.hand)) this.held = true; }
      const P = this.pend; if (P) {
        P.t -= dt; if (P.lo) { gas = 0; this.held = true; }
        if (P.t <= 0) { this.bind = P.m === '2H' && Math.abs(this.ts) > 1400; if (!this.bind) { this.mode = P.m; this.pend = null; this.tw = this.ts = 0; this.gear = this.gear < 0 ? -1 : Math.min(this.gear, 3); this.ev.push('engaged'); } }
      } else this.bind = false;
      if (this.held) brk = Math.max(brk, .6);
      if (this.shift > 0) gas = 0;
      this.throttle = damp(this.throttle, gas, this.shift > 0 ? 18 : 9, dt); this.brake = brk; this.hand = inp.hand;
      const w = this.wh, out = (w[2].om + w[3].om) / 2, gr = k => (k < 0 ? -REV : GEARS[k - 1]) * FD * (this.low ? LOW : 1), ratio = P && P.lo ? 0 : gr(this.gear), rpm = Math.abs(out * ratio) * RPM;
      this.shift = Math.max(0, this.shift - dt); this.cool = Math.max(0, this.cool - dt);
      if (this.gear > 0 && !this.shift && ratio) {
        const g = Math.min(rpm, Math.abs(vf / WR * ratio) * RPM * 1.25), t = gas, up = t < .12 ? (this.low ? 4300 : 2600) : 2100 + 1800 * t;
        // Change up only if the next gear can still pull the slope; a manual loses way while the clutch is down.
        const pull = 285 * (GEARS[this.gear] || 0) * FD * (this.low ? LOW : 1) * .9, load = (M * 9.81 * Math.max(0, this.fwd().y) * 1.2 + 500) * WR, land = Math.max(0, vf - 9.81 * Math.max(0, this.fwd().y) * .6) / WR * (GEARS[this.gear] || 0) * FD * (this.low ? LOW : 1) * RPM;
        if (g > up && this.gear < (this.low ? 3 : 6) && pull > load * 1.15 && land > 1150 + 700 * t) { this.gear++; this.shift = .42; this.cool = 1.1; }
        else if (this.gear > 1 && a < 1.2) { this.gear = 1; this.shift = .2; }
        else if (this.gear > 1 && rpm < (this.cool ? 850 : 1100 + 700 * t)) { this.gear--; this.shift = .34; this.cool = .5; }
      }
      // Rear locking differential: flyweights trip on a ~100 rpm wheel-speed difference, only at low speed.
      const dr = Math.abs(w[2].om - w[3].om); if (a < 9 && dr > 10.5 && this.throttle > .05) this.lock = 1.2; else this.lock = a > 11 || this.throttle < .05 ? 0 : Math.max(0, this.lock - dt * (dr < .5 && this.throttle < .3 ? 1 : 0));
      for (let i = 0; i < n; i++) this.sub(h, ratio);
      this.rpm = this.we * RPM;
      this.speed = this.fwd().dot(this.v); this.up = new V(0, 1, 0).applyQuaternion(this.q).y;
      for (const w of this.wh) w.spin = (w.spin + w.om * dt) % 6.28318;
    }
    fwd(o = new V()) { return o.set(0, 0, 1).applyQuaternion(this.q); }
    toModel() { return new V(0, -CG, 0).applyQuaternion(this.q).add(this.p); }

    sub(h, ratio) {
      const { p, q, v, w } = this, F = this._F || (this._F = new V()), T = this._T || (this._T = new V()), t = this._t || (this._t = [...Array(12)].map(() => new V())), [R, U, D, a, r, vc, f, s, fo, nn, b, c] = t;
      F.set(0, -9.81 * M, 0); T.set(0, 0, 0);
      R.set(1, 0, 0).applyQuaternion(q); U.set(0, 1, 0).applyQuaternion(q); D.set(0, 0, 1).applyQuaternion(q);
      const force = (fv, rx) => { F.add(fv); T.add(c.crossVectors(rx, fv)); };
      // ---- Engine and clutch ----
      const W4 = this.wh, wf = (W4[0].om + W4[1].om) / 2, wr = (W4[2].om + W4[3].om) / 2, wt = ratio * wr, thr = this.throttle; let we = this.we; const rpm = we * RPM;
      this.wtf += (wt - this.wtf) * Math.min(1, h / .02);
      const te = (rpm > 4600 ? 0 : Math.min(160 + 150 * smooth(900, 1700, rpm) - 110 * smooth(3000, 4600, rpm), 330 * thr)) + clamp((84 - we) * 9, 0, 170) - (15 + .16 * we) * (1 - thr);
      const sr = clamp(this.wtf / we, 0, 1.5), f0 = ratio && !this.shift ? clamp((we - 70 - 85 * thr) * 6, 0, 430) * clamp((1 - sr) / .1, 0, 1) : 0; this.fl += (f0 - this.fl) * Math.min(1, h / .03);
      const lk = ratio && !this.shift && (sr > .9 || wt > we) ? 12 * (we - wt) / (1 + h * 12 * (1 / IE + ratio * ratio / (2 * IW))) : 0;
      this.we = we = clamp(we + h * (te - this.fl - lk) / IE, 60, 495);
      this.clutch = !ratio || this.shift ? 1 : lk ? 0 : 1 - .6 * clamp(this.fl / 120, 0, 1); const tout = (this.fl + lk) * ratio * .9; this.tout = tout;
      // ---- Transfer case: a stiff shaft joins the axles in 4H and 4L ----
      let ts = 0; if (this.mode !== '2H') { this.tw = clamp(this.tw + h * (wr - wf), -.9, .9); ts = clamp(this.tw * 6000 + (wr - wf) * 300, -5500, 5500); } this.ts = ts;
      const dw = W4[2].om - W4[3].om, lt = this.lock > 0 ? clamp(3000 * dw / (1 + h * 6000 / IW), -3200, 3200) : 0, TQ = this._tq || (this._tq = [0, 0, 0, 0]); TQ[0] = TQ[1] = ts / 2; TQ[2] = (tout - ts) / 2 - lt; TQ[3] = (tout - ts) / 2 + lt;
      const df = W4[0].om - W4[1].om, bld = thr > .1 && v.lengthSq() < 200;
      let ground = 0, depth = 0;

      // Suspension travel from a rolling-circle probe, so tyres climb rocks and ruts.
      for (const o of this.wh) {
        const st = o.f > 0 ? this.steer / (1 + .28 * this.steer * o.s * -1) : 0; o.steer = st;
        a.set(o.s * TR, WR - DROOP - CG, o.f * WB).applyQuaternion(q).add(p);                    // hub at full droop
        f.copy(D).multiplyScalar(Math.cos(st)).addScaledVector(R, Math.sin(st)); const fl_ = Math.hypot(f.x, f.z) || 1, hx = f.x / fl_, hz = f.z / fl_; let need = -1e9, bk = 0; const Y = this._Y || (this._Y = new Float64Array(7));
        for (let k = 0; k < 7; k++) { const d = (k - 3) * .125, y = Y[k] = W.height(a.x + hx * d, a.z + hz * d) + Math.sqrt(WR * WR - d * d); if (y > need) { need = y; bk = k; } }
        let bx = (bk - 3) * .125; if (bk > 0 && bk < 6) { const l = Y[bk - 1], m = Y[bk + 1], q = l - 2 * need + m; if (q < -1e-6) { const e = clamp((l - m) / (2 * q), -.5, .5); bx += e * .125; need -= (l - m) * e / 4; } }
        const pen = (need - a.y) / Math.max(.35, U.y); o.pc = o.c; o.on = pen > 0 && U.y > .15; o.c = o.on ? Math.min(pen, TRAVEL + .06) : Math.max(0, o.c - h * 2.5);
        o.hy = WR - DROOP + Math.min(o.c, TRAVEL); o.fx = f.x; o.fy = f.y; o.fz = f.z;
        const ry = Math.sqrt(WR * WR - bx * bx); o.cp.set(a.x + hx * bx, a.y + U.y * o.c - ry, a.z + hz * bx);
        // Contact normal: rolling direction from where the tyre touches, sideways from the ground itself.
        if (o.on) { ground++; W.normal(o.cp.x, o.cp.z, nn); const gf = clamp(bx / ry, -1.3, 1.3), gs = -(nn.x * hz - nn.z * hx) / nn.y; o.n.set(-(hx * gf + hz * gs), 1, -(hz * gf - hx * gs)).normalize(); }
      }
      for (let i = 0; i < 4; i++) {
        const o = this.wh[i], m = this.wh[i ^ 1]; o.slip = 0; o.N = 0;
        let Tb = this.brake * (o.f > 0 ? 2600 : 1700) + (this.hand && o.f < 0 ? 4200 : 0); const Td = TQ[i]; o.tq = Td; if (bld && o.f > 0 && Math.abs(df) > 5 && (df > 0) === (i === 0) && this.mode !== '2H') Tb += Math.min(1100, (Math.abs(df) - 5) * 140);
        const wd = clamp(-W.gridH(o.cp.x, o.cp.z), 0, 3); o.water = o.cp.y < .1 ? wd : 0; depth = Math.max(depth, o.water);
        if (!o.on) { o.om += h * Td / IW; o.om -= Math.sign(o.om) * Math.min(Math.abs(o.om), h * (Tb + 8) / IW); o.om = clamp(o.om, -140, 140); continue; }
        const cv = clamp((o.c - o.pc) / h, -6, 6); let N = K * o.c + (cv > 0 ? CB : CR) * cv + ARB * (o.c - m.c); if (o.c > TRAVEL - .05) N += (o.c - TRAVEL + .05) * 260000; N = clamp(N / Math.max(.6, o.n.dot(U)), 0, 42000); o.N = N;
        r.copy(o.cp).sub(p); vc.crossVectors(w, r).add(v); nn.copy(o.n);
        f.set(o.fx, o.fy, o.fz).addScaledVector(nn, -(o.fx * nn.x + o.fy * nn.y + o.fz * nn.z)).normalize(); s.crossVectors(nn, f);
        const vl = vc.dot(f), vs = vc.dot(s), den = Math.max(Math.abs(vl), Math.abs(o.om * WR) * .6, 1.1), on = 1 - smooth(1.8, 4.2, W.trailDist(o.cp.x, o.cp.z)), mu = o.water > .05 ? .74 : .80 + .14 * on;
        const sx = (o.om * WR - vl) / den, sy = -vs / den, sl = Math.hypot(sx * 1.05, sy) + 1e-5, g = mu * Math.sin(1.45 * Math.atan(7.5 * sl)), kf = N * g / (sl * den);
        // implicit wheel-speed solve keeps low range stable
        const rr = (.022 + .02 * (1 - on)) * N * WR; let om = (IW * o.om + h * (Td + kf * WR * vl)) / (IW + h * kf * WR * WR); om -= Math.sign(om) * Math.min(Math.abs(om), h * (Tb + rr) / (IW + h * kf * WR * WR)); o.om = clamp(om, -140, 140);
        let fx = kf * (o.om * WR - vl), fy = -kf * vs; const L = N * mu, l = Math.hypot(fx, fy); if (l > L) { fx *= L / l; fy *= L / l; }
        o.slip = Math.hypot(o.om * WR - vl, vs); o.trail = on;
        force(fo.copy(nn).multiplyScalar(N), r);
        force(fo.copy(f).multiplyScalar(fx), r); r.addScaledVector(U, .37);                          // side load acts at the roll centre
        force(fo.copy(s).multiplyScalar(fy), r);
        if (o.water > .02) force(fo.copy(vc).multiplyScalar(-Math.min(o.water, 1.1) * 210), r);
      }
      // Hull: scraping contacts and buoyancy
      for (const l of HULL) {
        r.copy(l).applyQuaternion(q); a.copy(r).add(p); const y = W.height(a.x, a.z), pen = y - a.y;
        if (pen > 0) {
          W.normal(a.x, a.z, nn); vc.crossVectors(w, r).add(v); const vn = vc.dot(nn), N = clamp(pen * 95000 - vn * 5200, 0, 90000); if (vn < -2) this.hit = Math.max(this.hit, -vn);
          force(fo.copy(nn).multiplyScalar(N), r); b.copy(vc).addScaledVector(nn, -vn); const sp = b.length(); if (sp > .01) force(fo.copy(b).multiplyScalar(-Math.min(N * .42, sp * 4500) / sp), r);
        }
        if (a.y < 0 && y < 0) force(fo.set(0, Math.min(-a.y, .9) * 1700, 0).addScaledVector(v, -Math.min(-a.y, .9) * 95), r);
      }
      const sp = v.length(); F.addScaledVector(v, -.75 * sp - 18); T.addScaledVector(w, ground ? -900 : -500);
      if (ground < 2) T.addScaledVector(D, -w.dot(D) * 2200);
      this.air = ground ? 0 : this.air + h; this.water = depth;

      v.addScaledVector(F, h / M);
      // body-frame angular update (diagonal inertia)
      const tx = T.dot(R) / IX, ty = T.dot(U) / IY, tz = T.dot(D) / IZ; w.addScaledVector(R, tx * h).addScaledVector(U, ty * h).addScaledVector(D, tz * h);
      const wl = w.length(); if (wl > 7) w.multiplyScalar(7 / wl);
      p.addScaledVector(v, h); const l = w.length(); if (l > 1e-6) { const dq = this._dq || (this._dq = new THREE.Quaternion()); dq.setFromAxisAngle(a.copy(w).divideScalar(l), l * h); q.premultiply(dq).normalize(); }

      // Trees, boulders and gate posts against three circles along the body
      for (const z of [1.12, 0, -1.12]) {
        const x = p.x + D.x * z, y = p.z + D.z * z, list = W.near(W.colliders, x, y); if (!list) continue;
        for (const o of list) {
          const dx = x - o.x, dz = y - o.z, R_ = .86 + o.r, d = Math.hypot(dx, dz); if (d > R_ || d < 1e-4 || (o.top !== undefined && p.y - .45 > o.top)) continue;
          const nx = dx / d, nz = dz / d; p.x += nx * (R_ - d) * .6; p.z += nz * (R_ - d) * .6; r.set(D.x * z - nx * .8, -.1, D.z * z - nz * .8); vc.crossVectors(w, r).add(v); const vn = vc.x * nx + vc.z * nz;
          if (vn < 0) { const rn = r.x * nz - r.z * nx, J = -(1.18 * vn) / (1 / M + rn * rn / IY); v.x += nx * J / M; v.z += nz * J / M; w.y += (r.z * nx - r.x * nz) * J / IY; if (vn < -1) this.hit = Math.max(this.hit, -vn * 1.4); }
        }
      }
      const B = G.WS / 2 - 9; if (Math.abs(p.x) > B) { p.x = clamp(p.x, -B, B); v.x *= .5; } if (Math.abs(p.z) > B) { p.z = clamp(p.z, -B, B); v.z *= .5; }
      if (!isFinite(p.x + p.y + p.z + q.w)) throw Error('physics diverged');
    }
  };
  G.CG = CG;
}
