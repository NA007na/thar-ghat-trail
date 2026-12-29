'use strict';
// The valley: heightfield, trail, water, sky, vegetation, rocks, camp and checkpoint gates.
{
  const W = G.world = {}, WS = G.WS, N = 1537, C = WS / (N - 1), HALF = WS / 2;
  const { clamp, lerp, smooth, fbm, ridge, noise2 } = G;
  let H, NX, NZ, TD, TS, TL;                      // height, normals, trail distance / arc position / lateral offset
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

  const TRAIL = [[-40, 143], [40, 158], [120, 172], [190, 128], [238, 62], [205, -28], [252, -120], [205, -205], [120, -188], [60, -248], [-40, -212], [-120, -262], [-205, -205], [-172, -120], [-245, -60], [-205, 30], [-262, 105], [-190, 178], [-112, 150]];
  const RIVERS = [[[-420, 48], [-300, 18], [-215, 44], [-120, 82]], [[60, 72], [130, 24], [222, 22], [300, -22], [420, -8]]];

  const raw = (x, z) => {
    const r = Math.hypot(x, z), m = smooth(265, 500, r);
    let h = 7.5 + fbm(x / 130 + 3.1, z / 130 - 1.7, 5) * 15 + fbm(x / 27, z / 27, 3) * 1.5;
    if (m > 0) h += m * (ridge(x / 210 + 1.4, z / 210 + 6.2, 6) * 155 + 8) * (1 - .45 * smooth(1300, 2600, r));
    return h < 1.6 ? 1.6 + (h - 1.6) * .25 : h;
  };

  // Stamp distance, arc length and signed lateral offset of a polyline into grids.
  const stamp = (pts, rad, D, S, L) => {
    let s = 0; const R = rad / C;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz, l = Math.sqrt(l2);
      const ci = (a.x + HALF) / C, cj = (a.z + HALF) / C, i0 = Math.max(0, Math.floor(ci - R)), i1 = Math.min(N - 1, Math.ceil(ci + R)), j0 = Math.max(0, Math.floor(cj - R)), j1 = Math.min(N - 1, Math.ceil(cj + R));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = i * C - HALF - a.x, pz = j * C - HALF - a.z, t = clamp((px * dx + pz * dz) / l2, 0, 1), d = Math.hypot(px - dx * t, pz - dz * t), q = j * N + i;
        if (d < D[q]) { D[q] = d; if (S) { S[q] = s + t * l; L[q] = px * dz - pz * dx > 0 ? d : -d; } }
      }
      s += l;
    }
    return s;
  };

  W.generate = () => {
    H = W.H = new Float32Array(N * N); TD = new Float32Array(N * N).fill(99); TS = new Float32Array(N * N); TL = new Float32Array(N * N);
    const RD = new Float32Array(N * N).fill(99);
    for (const r of RIVERS) stamp(new THREE.CatmullRomCurve3(r.map(p => V3(p[0], 0, p[1]))).getSpacedPoints(160), 42, RD);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i * C - HALF, z = j * C - HALF, k = j * N + i; let h = raw(x, z);
      const rd = RD[k]; if (rd < 42) h = lerp(clamp((rd - 7 - noise2(x / 9, z / 9) * 2) * .24, -1.7, 9), h, smooth(9, 42, rd));
      const q = Math.hypot((x + 30) / 112, (z - 85) / 62) + noise2(x / 26, z / 26) * .09;
      if (q < 1.9) h = lerp(Math.min(clamp((q - 1) * 6, -4.2, 5), h), h, smooth(1.02, 1.9, q));
      H[k] = h;
    }
    // Trail height profile: smoothed terrain, dipping into fords where it meets water.
    const curve = new THREE.CatmullRomCurve3(TRAIL.map(p => V3(p[0], 0, p[1])), true, 'centripetal'), n = Math.round(curve.getLength()), pts = curve.getSpacedPoints(n);
    const y = pts.map(p => gridH(p.x, p.z)); let sm = y;
    const blur = (a, w) => a.map((_, i) => { let s = 0; for (let k = -w; k <= w; k++) s += a[(i + k + n) % n]; return s / (2 * w + 1); });
    y.length = n; sm = blur(blur(y, 9), 6);
    sm = sm.map((h, i) => Math.max(h, i < 45 || i > n - 45 ? -.2 : -.42)); sm = blur(sm, 3);
    W.trailLen = stamp(pts, 15, TD, TS, TL);
    const twist = [[.13, .17], [.47, .51], [.80, .835]].map(a => a.map(t => t * W.trailLen));
    for (let k = 0; k < N * N; k++) {
      const x = (k % N) * C - HALF, z = (k / N | 0) * C - HALF, d = TD[k]; let on = 0;
      if (d < 15) {
        const s = TS[k], i = Math.floor(s) % n, t = s - Math.floor(s), L = TL[k]; let p = lerp(sm[i], sm[(i + 1) % n], t);
        on = 1 - smooth(2.4, 4.6, d);
        p -= .1 * Math.exp(-(((Math.abs(L) - .78) / .3) ** 2)) * clamp(noise2(s / 14, 3.3) * 1.5 + .7, 0, 1);
        for (const [a, b] of twist) { const w = smooth(a, a + 6, s) * smooth(b, b - 6, s); if (w) p += .20 * w * Math.sin(s / 5.4 * 6.283) * clamp(L / .8, -1, 1); }
        H[k] = lerp(p, H[k], smooth(3.4, 13.5, d));
      }
      H[k] += noise2(x / 2.7, z / 2.7) * .09 * (1 - on * .6) + noise2(x / 1.1, z / 1.1) * .025;
    }
    NX = new Float32Array(N * N); NZ = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, a = (H[j * N + Math.max(0, i - 1)] - H[j * N + Math.min(N - 1, i + 1)]), b = (H[Math.max(0, j - 1) * N + i] - H[Math.min(N - 1, j + 1) * N + i]), l = Math.hypot(a, 2 * C, b); NX[k] = a / l; NZ[k] = b / l;
    }
    const T = G.TN, d = new Uint16Array(T * T * 4), hf = THREE.DataUtils.toHalfFloat;
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const k = j * 2 * N + i * 2, o = (j * T + i) * 4; d[o] = hf(H[k]); d[o + 1] = hf(NX[k]); d[o + 2] = hf(NZ[k]); d[o + 3] = hf(1 - smooth(1.8, 4.4, TD[k])); }
    const tx = new THREE.DataTexture(d, T, T, THREE.RGBAFormat, THREE.HalfFloatType); tx.minFilter = tx.magFilter = THREE.LinearFilter; tx.needsUpdate = true; G.U.uTerr.value = tx;
    const q = 512, md = new Uint8Array(q * q * 2), nn = v => clamp(v * .5 + .5, 0, 1) * 255;
    for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) { const x = i / q * WS - HALF, z = j / q * WS - HALF, o = (j * q + i) * 2; md[o] = nn(fbm(x * .021 + 40, z * .021, 4) * 1.25); md[o + 1] = nn(fbm(x * .085, z * .085 + 70, 3) * 1.1); }
    const mt = new THREE.DataTexture(md, q, q, THREE.RGFormat); mt.minFilter = mt.magFilter = THREE.LinearFilter; mt.wrapS = mt.wrapT = THREE.RepeatWrapping; mt.unpackAlignment = 1; mt.needsUpdate = true; G.U.uMac.value = mt;
    // Coarse list of water cells, used to skip the mirror pass when no water is in view.
    W.wet = []; for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) { let m = 9; for (let b = 0; b < 48; b += 4) for (let a = 0; a < 48; a += 4) m = Math.min(m, H[(j * 48 + b) * N + i * 48 + a]); if (m < -.02) W.wet.push(new THREE.Sphere(V3((i + .5) * 24 - HALF, 0, (j + .5) * 24 - HALF), 17)); }
    // Trail lookup used by gameplay, minimap and spawn points.
    W.trail = pts.slice(0, n).map((p, i) => { const q = pts[(i + 1) % n]; const l = Math.hypot(q.x - p.x, q.z - p.z); return { x: p.x, z: p.z, y: gridH(p.x, p.z), dx: (q.x - p.x) / l, dz: (q.z - p.z) / l }; });
  };

  // Exactly matches the rendered triangles.
  const gridH = (x, z) => {
    const u = clamp((x + HALF) / C, 0, N - 1.001), v = clamp((z + HALF) / C, 0, N - 1.001), i = u | 0, j = v | 0, fx = u - i, fz = v - j, k = j * N + i;
    const b = H[k + 1], c = H[k + N];
    return fx + fz < 1 ? H[k] + (b - H[k]) * fx + (c - H[k]) * fz : H[k + N + 1] + (c - H[k + N + 1]) * (1 - fx) + (b - H[k + N + 1]) * (1 - fz);
  };
  const hash = new Map(), hk = (x, z) => Math.floor(x / 6) * 4096 + Math.floor(z / 6);
  W.colliders = new Map();
  const put = (map, o, r) => { for (let i = Math.floor((o.x - r) / 6); i <= Math.floor((o.x + r) / 6); i++) for (let j = Math.floor((o.z - r) / 6); j <= Math.floor((o.z + r) / 6); j++) { const k = i * 4096 + j; (map.get(k) || map.set(k, []).get(k)).push(o); } };
  W.near = (map, x, z) => map.get(hk(x, z));
  W.gridH = gridH;
  W.height = (x, z) => {
    let h = gridH(x, z); const a = hash.get(hk(x, z));
    if (a) for (const o of a) { const d2 = ((x - o.x) ** 2 + (z - o.z) ** 2) / (o.r * o.r); if (d2 < 1) { const y = o.y + o.h * Math.sqrt(1 - d2); if (y > h) h = y; } }
    return h;
  };
  W.normal = (x, z, out) => { const e = .22; return out.set(W.height(x - e, z) - W.height(x + e, z), 2 * e, W.height(x, z - e) - W.height(x, z + e)).normalize(); };
  const cellI = (x, z) => clamp(Math.round((z + HALF) / C), 0, N - 1) * N + clamp(Math.round((x + HALF) / C), 0, N - 1);
  W.trailDist = (x, z) => TD[cellI(x, z)];
  W.trailS = (x, z) => TS[cellI(x, z)];
  W.slope = (x, z) => { const k = cellI(x, z); return 1 - Math.sqrt(Math.max(0, 1 - NX[k] ** 2 - NZ[k] ** 2)); };

  // ---- Terrain rendering: 16x16 chunks, four detail levels with skirts ----
  const surfaceGLSL = `
    vec3 wn(vec4 b){vec2 q=b.xy*2.-1.;return vec3(q,sqrt(max(0.,1.-dot(q,q))));}
    void lay(sampler2D A,sampler2D B,vec2 u,out vec4 a,out vec4 b){a=texture2D(A,u);b=texture2D(B,u);a.rgb*=a.rgb;}
    void tri(sampler2D A,sampler2D B,vec3 p,vec3 n,out vec4 a,out vec4 b,out vec3 N_){
      vec3 w=pow(abs(n),vec3(5.));w/=w.x+w.y+w.z;
      vec4 ax=texture2D(A,p.zy),ay=texture2D(A,p.xz),az=texture2D(A,p.xy),bx=texture2D(B,p.zy),by=texture2D(B,p.xz),bz=texture2D(B,p.xy);
      a=ax*w.x+ay*w.y+az*w.z;a.rgb*=a.rgb;b=bx*w.x+by*w.y+bz*w.z;
      vec2 tx=bx.xy*2.-1.,ty=by.xy*2.-1.,tz=bz.xy*2.-1.;
      N_=normalize(n+vec3(0.,tx.y,tx.x)*w.x+vec3(ty.x,0.,ty.y)*w.y+vec3(tz.x,tz.y,0.)*w.z);}
  `;
  G.surfaceGLSL = surfaceGLSL;
  const terrainMat = far => {
    const T = G.tex, m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    return G.patch(m, {
      key: 'terrain' + far,
      uniforms: Object.fromEntries(['grass', 'mud', 'rock', 'gravel'].flatMap(k => [['t' + k + 'A', { value: T[k][0] }], ['t' + k + 'B', { value: T[k][1] }]])),
      fpars: surfaceGLSL + 'uniform sampler2D tgrassA,tgrassB,tmudA,tmudB,trockA,trockB,tgravelA,tgravelB;',
      surf: `
        vec3 n0=normalize(vWN);vec2 w=vWP.xz;float dist=distance(vWP,cameraPosition),near_=smoothstep(140.,25.,dist),tr=0.,mac=texture2D(uMac,w/WS+.5).r,mid=fb2(w*.17+5.);
        ${far ? '' : 'vec4 T_=texture2D(uTerr,tuv(w));tr=T_.w;n0=normalize(mix(normalize(vec3(T_.y,sqrt(max(.02,1.-dot(T_.yz,T_.yz))),T_.z)),n0,smoothstep(120.,40.,dist)));'}
        vec4 ga,gb,ma,mb,ra,rb,pa,pb,ga2,gb2;vec3 rn;
        lay(tgrassA,tgrassB,w*.36,ga,gb);lay(tgrassA,tgrassB,w.yx*.071+.3,ga2,gb2);ga=mix(ga2,ga,.35+.4*near_);gb.xy=mix(gb2.xy,gb.xy,.3+.5*near_);
        lay(tmudA,tmudB,w*.3,ma,mb);lay(tgravelA,tgravelB,w*.42,pa,pb);tri(trockA,trockB,vWP*(dist>160.?.035:.13),n0,ra,rb,rn);
        float slope=1.-n0.y;
        float kR=smoothstep(.17,.33,slope+(mid-.5)*.22),kM=smoothstep(.32,.62,tr+(mid-.5)*.5+(ma.a-.5)*.25),kP=smoothstep(1.15,.25,vWP.y+(mid-.5)*1.3)*(1.-kM*.35);
        kM=max(kM,smoothstep(.62,.72,fb2(w*.06+11.))*.75*smoothstep(.0,.3,ma.a));
        kR*=1.-tr*.7;
        // height-weighted blend keeps pebbles and clods poking through
        float a0=ga.a+.35,a1=ma.a*1.05+kM*1.6-.6,a2=ra.a+kR*1.8-.8,a3=pa.a+kP*1.8-.75;
        float top=max(max(a0,a1),max(a2,a3))-.22;vec4 k=max(vec4(a0,a1,a2,a3)-top,0.);k*=vec4(1.,step(.01,kM),step(.01,kR),step(.01,kP));k/=k.x+k.y+k.z+k.w+1e-4;
        vec3 gcol=ga.rgb*mix(vec3(.72,.86,.6),vec3(1.5,1.32,.72),smoothstep(.3,.72,mac))*(.75+.5*mid);
        if(dist>90.)gcol*=mix(1.,.5+.9*vn2(w*.16)*vn2(w*.41+4.)*2.,smoothstep(90.,260.,dist)*smoothstep(9.,30.,vWP.y));
        vec3 c=gcol*k.x+ma.rgb*(.75+.5*mac)*k.y+ra.rgb*(.7+.7*mac)*k.z+pa.rgb*k.w;
        vec4 b=gb*k.x+mb*k.y+rb*k.z+pb*k.w;
        vec2 q=(gb.xy*2.-1.)*k.x*.8+(mb.xy*2.-1.)*k.y+(pb.xy*2.-1.)*k.w;q*=.35+.65*near_;
        gN=normalize(vec3(n0.x+q.x,n0.y,n0.z+q.y)*(1.-k.z)+rn*k.z);gHN=true;
        gR=b.z;gAO=b.w*(1.-.25*k.x);
        // shoreline damp and standing puddles on the trail
        float wet=smoothstep(.75,.05,vWP.y+(mid-.5)*.5),pud=0.;${far ? '' : 'if(tr>.02){float gx=texture2D(uTerr,tuv(w+vec2(5.,0.))).x-texture2D(uTerr,tuv(w-vec2(5.,0.))).x,gz=texture2D(uTerr,tuv(w+vec2(0.,5.))).x-texture2D(uTerr,tuv(w-vec2(0.,5.))).x;pud=smoothstep(.60,.68,fb2(w*.31+2.)+(.5-ma.a)*.28)*smoothstep(.25,.85,tr)*smoothstep(.75,.25,length(vec2(gx,gz)));}'}
        float damp=max(wet,.35*k.y*smoothstep(.4,.65,mac));
        c*=1.-.52*damp;gR=mix(gR,gR*.42,damp);
        c=mix(c,c*.40,pud);gR=mix(gR,.05,pud);gN=normalize(mix(gN,vec3(0.,1.,0.),pud*.97));gAO=mix(gAO,.62,pud);
        // soft contact shadow under the vehicle and at each tyre
        vec3 cq=(uCarInv*vec4(vWP,1.)).xyz;if(abs(cq.x)<2.&&abs(cq.z)<3.&&abs(cq.y)<1.2){float up_=smoothstep(.7,.05,abs(cq.y)),b0=smoothstep(1.2,.5,abs(cq.x))*smoothstep(2.4,1.4,abs(cq.z))*up_,wc=smoothstep(.40,.06,length((abs(cq.xz)-vec2(.762,1.225))*vec2(1.45,1.)))*up_;gAO*=(1.-b0*.62)*(1.-wc*.7);c*=1.-max(b0*.25,wc*.5);}
        diffuseColor.rgb=c;`
    });
  };
  const CH = 16, CN = (N - 1) / CH, idxCache = {};
  const chunkGeo = (ci, cj, st) => {
    const n = CN / st, m = n + 3, pos = new Float32Array(m * m * 3), nor = new Float32Array(m * m * 3);   // +skirt ring
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const gi = ci * CN + clamp(i - 1, 0, n) * st, gj = cj * CN + clamp(j - 1, 0, n) * st, k = gj * N + gi, o = (j * m + i) * 3, sk = i === 0 || j === 0 || i === m - 1 || j === m - 1, rim = gi === 0 || gj === 0 || gi === N - 1 || gj === N - 1;
      pos[o] = gi * C - HALF; pos[o + 1] = H[k] - (sk ? rim ? 40 : .6 * st + .4 : 0); pos[o + 2] = gj * C - HALF; nor[o] = NX[k]; nor[o + 2] = NZ[k]; nor[o + 1] = Math.sqrt(Math.max(0, 1 - NX[k] ** 2 - NZ[k] ** 2));
    }
    if (!idxCache[st]) { const a = []; for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) { const p = j * m + i; a.push(p, p + m, p + 1, p + 1, p + m, p + m + 1); } idxCache[st] = new THREE.BufferAttribute(new Uint16Array(a), 1); }
    const g = new THREE.BufferGeometry(); g.setIndex(idxCache[st]); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.computeBoundingSphere(); return g;
  };
  const chunks = [];
  const buildTerrain = scene => {
    const mat = terrainMat(0);
    for (let j = 0; j < CH; j++) for (let i = 0; i < CH; i++) {
      const m = new THREE.Mesh(chunkGeo(i, j, 8), mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m);
      chunks.push({ m, i, j, x: (i + .5) * CN * C - HALF, z: (j + .5) * CN * C - HALF, lod: 3, g: [, , , m.geometry] });
    }
    // Mountains beyond the playable valley.
    const st = 24, q = 96, m = q * 2 + 1, p = [], ix = [];
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const x = (i - q) * st, z = (j - q) * st, a = Math.max(Math.abs(x), Math.abs(z)); p.push(x, a <= HALF ? gridH(x, z) : raw(x, z), z); }
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) { if (i >= q - 16 && i < q + 16 && j >= q - 16 && j < q + 16) continue; const a = j * m + i; ix.push(a, a + m, a + 1, a + 1, a + m, a + m + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, terrainMat(1)));
  };
  W.updateLOD = (c, budget = 2) => {
    const list = chunks.map(k => [k, Math.max(0, Math.hypot(k.x - c.x, k.z - c.z) - 34)]).sort((a, b) => a[1] - b[1]);
    for (const [k, d] of list) {
      const want = d < 60 ? 0 : d < 150 ? 1 : d < 300 ? 2 : 3; if (want === k.lod) continue;
      if (!k.g[want]) { if (budget-- <= 0) continue; k.g[want] = chunkGeo(k.i, k.j, 1 << want); }
      k.m.geometry = k.g[want]; k.lod = want;
      if (want > 1 && k.g[0]) { k.g[0].dispose(); k.g[0] = null; }
    }
  };

  // Height below which each point is in mountain shadow, for the current sun.
  const SN = 256, shData = new Uint16Array(SN * SN), shTex = new THREE.DataTexture(shData, SN, SN, THREE.RedFormat, THREE.HalfFloatType);
  shTex.minFilter = shTex.magFilter = THREE.LinearFilter; shTex.unpackAlignment = 2; G.U.uShH.value = shTex;
  W.bakeSunShadow = d => {
    const l = Math.hypot(d.x, d.z), dx = d.x / l, dz = d.z / l, tan = d.y / l, q = 8;
    for (let j = 0; j < SN; j++) for (let i = 0; i < SN; i++) {
      const x = (i + .5) / SN * WS - HALF, z = (j + .5) / SN * WS - HALF; let m = -50;
      for (let t = q; t < 700; t += t < 80 ? 5 : 12) { const px = x + dx * t, pz = z + dz * t; if (Math.abs(px) > HALF || Math.abs(pz) > HALF) break; const y = H[cellI(px, pz)] - t * tan; if (y > m) m = y; if (160 - t * tan < m) break; }
      shData[j * SN + i] = THREE.DataUtils.toHalfFloat(m);
    }
    shTex.needsUpdate = true;
  };

  // ---- Sky ----
  const skyGLSL = `
    uniform vec3 uZen,uHor,uGnd;uniform float uStars,uCloud,uDisc,uMie;
    vec3 sky(vec3 d){
      float y=max(d.y,0.),s=max(dot(d,uSunDir),0.);
      vec3 c=mix(uHor,uZen,pow(smoothstep(0.,.75,y),.55));
      c=mix(c,uHor*1.15+uSunCol*.05,exp(-y*9.)*.6);
      c+=uSunCol*uMie*(pow(s,6.)*.10+pow(s,48.)*.28+pow(s,400.)*.9);
      if(uStars>0.&&d.y>0.){vec3 q=d*170.;vec3 i=floor(q);float r=h31(i);vec3 f=fract(q)-.5;c+=uStars*step(.988,r)*smoothstep(.32,.0,length(f))*(.6+.4*sin(uTime*2.+r*900.))*vec3(.8,.9,1.2)*smoothstep(0.,.25,d.y)*3.;}
      if(d.y>.01){vec2 p=d.xz/(d.y+.12)*1.15+uTime*.003;float a=fb2(p*1.3)*.62+fb2(p*3.1+7.)*.38,k=smoothstep(1.-uCloud,1.25-uCloud,a+.12)*smoothstep(.02,.22,d.y);
        float l=smoothstep(.3,.9,fb2(p*1.3+uSunDir.xz*.35));vec3 cl=mix(uSunCol*.24+uHor*.55,uZen*.55+uHor*.28,l)+uSunCol*pow(s,8.)*.35*(1.-k*.6);c=mix(c,cl,k*.88);
        c+=uDisc*uSunCol*smoothstep(.99955,.99985,s)*55.*(1.-k*.9);}
      return mix(c,uGnd,smoothstep(0.,-.12,d.y));}
  `;
  const skyU = { uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGnd: { value: new THREE.Color() }, uStars: { value: 0 }, uCloud: { value: .4 }, uDisc: { value: 1 }, uMie: { value: 1 } };
  W.skyU = skyU;
  const buildSky = scene => {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: Object.assign({}, G.U, skyU),
      vertexShader: 'varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}',
      fragmentShader: G.GLSL + skyGLSL + 'varying vec3 vD;void main(){gl_FragColor=vec4(sky(normalize(vD)),1.);}'
    });
    const m = W.sky = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), mat); m.frustumCulled = false; m.renderOrder = -5; scene.add(m);
  };

  // ---- Water: planar reflection, depth absorption, shore foam, vehicle ripples ----
  const buildWater = scene => {
    const g = new THREE.PlaneGeometry(WS, WS, 1, 1); g.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true, premultipliedAlpha: true, depthWrite: true,
      uniforms: Object.assign({}, G.U, skyU, { tRefl: { value: null }, uReflM: { value: new THREE.Matrix4() }, tW: { value: G.tex.wave[1] }, tF: { value: G.tex.gravel[0] }, uAmb: { value: new THREE.Color() }, uCarV: { value: 0 }, uRip: { value: 0 }, uWh: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) } }),
      vertexShader: 'varying vec3 vP;varying vec4 vR;uniform mat4 uReflM;void main(){vP=position;vR=uReflM*vec4(position,1.);gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
      fragmentShader: G.GLSL + `
        varying vec3 vP;varying vec4 vR;uniform sampler2D tRefl,tW,tF;uniform vec3 uAmb;uniform vec4 uWh[4];uniform float uRip;
        vec2 wv(vec2 u){return texture2D(tW,u).xy*2.-1.;}
        void main(){
          vec2 w=vP.xz;vec4 T=texture2D(uTerr,tuv(w));float d=-T.x;if(d<-.03)discard;
          float t=uTime,dist=distance(vP,cameraPosition),calm=smoothstep(0.,1.2,d);
          vec2 n=wv(w*.045+t*vec2(.006,.004))*.55+wv(w.yx*.13-t*vec2(.011,.008))*.5+wv(w*.41+t*vec2(.02,-.013))*.35;
          n*=mix(.10,.26,calm)*(.45+.55*smoothstep(160.,10.,dist));
          float foamR=0.;
          for(int i=0;i<4;i++){vec2 q=w-uWh[i].xy;float r=length(q)+.001,a=uWh[i].z*exp(-r*.75)*smoothstep(.1,.5,r);n+=q/r*sin(r*11.-t*13.)*a*.5;foamR+=uWh[i].w*smoothstep(1.5,.2,r+vn2(w*6.+t*3.)*.7);}
          vec3 N=normalize(vec3(n.x,1.,n.y)),V=normalize(cameraPosition-vP);
          float F=.02+.98*pow(1.-max(dot(N,V),0.),5.);F=mix(F,1.,.03);
          vec2 uv=vR.xy/vR.w+n*vec2(.11,.16)*smoothstep(0.,6.,dist);vec3 refl=texture2D(tRefl,clamp(uv,.002,.998)).rgb;
          float sh=terrSun(vP+vec3(0.,.4,0.));vec3 Hh=normalize(V+uSunDir);refl+=uSunCol*sh*pow(max(dot(N,Hh),0.),900.)*22.;
          float path=d/max(V.y,.16);vec3 body=(uSunCol*.10*sh*max(uSunDir.y,.1)+uAmb*.55)*mix(vec3(.30,.24,.13),vec3(.07,.17,.13),smoothstep(.1,1.6,d));
          float a=1.-exp(-path*.85);
          float fn=texture2D(tF,w*.5+n*.2+t*.01).a,edge=smoothstep(.13+.05*sin(t*1.3+w.x*.7+w.y*.5),.0,d)*smoothstep(.25,.7,fn)*.5;
          float foam=clamp(edge+foamR*smoothstep(.1,.6,fn+.15),0.,1.);
          vec3 c=body*a*(1.-F)+refl*F;float al=F+(1.-F)*a;
          c=mix(c,(uSunCol*sh*.24+uAmb)*.62,foam);al=mix(al,.92,foam);al*=smoothstep(-.03,.03,d);c*=smoothstep(-.03,.03,d);
          gl_FragColor=vec4(c,al);}`
    });
    const m = W.water = new THREE.Mesh(g, mat); m.layers.set(1); m.frustumCulled = false; m.renderOrder = 2; scene.add(m);
  };

  // ---- Vegetation ----
  const colored = (g, f) => { const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const q = f(p.getX(i), p.getY(i), p.getZ(i)); c.set(q, i * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
  const card = (w, h, bend = 0) => { const g = new THREE.PlaneGeometry(w, h, 1, bend ? 6 : 1); if (bend) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getY(i) / h + .5; p.setZ(i, -bend * t * t); } } return g; };
  const foliageMat = (map, sway, key) => G.patch(new THREE.MeshStandardMaterial({ map, alphaTest: .42, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true, roughness: .62, metalness: 0 }), {
    key: 'fol' + key,
    vert: `{vec3 o_=vec3(0.);
      #ifdef USE_INSTANCING
        o_=instanceMatrix[3].xyz;
      #endif
      float k_=${sway}*max(position.y,0.);transformed.x+=k_*sin(uTime*1.3+o_.x*.3+position.y*.6)*.6;transformed.z+=k_*sin(uTime*1.7+o_.z*.4+position.x*1.3)*.5;}`,
    surf: 'gHN=true;gN=normalize(vWN);gAO=.35+.65*vColor.g;diffuseColor.rgb*=.82;',
    light: 'reflectedLight.directDiffuse+=diffuseColor.rgb*uSunCol*terrSun(vWP)*vColor.g*(.05+.30*pow(max(dot(-geometryViewDir,normalize((viewMatrix*vec4(uSunDir,0.)).xyz)),0.),3.));'
  });
  const broadleaf = (seed, hi) => {
    const R = G.rng(seed), bark = [], leaves = [], tips = [], v = (x, y, z) => new THREE.Vector3(x, y, z), h0 = 2.6 + R() * 1.2, lean = v(R() - .5, 0, R() - .5).multiplyScalar(.8);
    const top = v(lean.x, h0, lean.z); bark.push(G.limb([v(0, -.5, 0), v(lean.x * .2, h0 * .45, lean.z * .1), top], .34, .22, hi ? 8 : 4, hi ? 6 : 1));
    const nb = 5 + (R() * 2 | 0);
    for (let i = 0; i < nb; i++) {
      const a = i / nb * 6.283 + R() * .7, L = 2.2 + R() * 1.6, up = 1.6 + R() * 2.2, e = v(top.x + Math.cos(a) * L, top.y + up, top.z + Math.sin(a) * L), mid = top.clone().lerp(e, .5).add(v(0, .35, 0));
      bark.push(G.limb([top.clone().add(v(0, -.25, 0)), mid, e], .15, .05, hi ? 6 : 3, hi ? 5 : 1)); tips.push([e, 1.5 + R() * .5], [mid.clone().add(v(0, .9, 0)), 1.2]);
      if (hi) for (let k = 0; k < 3; k++) { const b = a + (k - 1) * .8 + R() * .3, q = e.clone().add(v(Math.cos(b) * 1.1, .3 + R() * .9, Math.sin(b) * 1.1)); bark.push(G.limb([mid, e.clone().lerp(q, .3), q], .06, .02, 3, 2)); }
    }
    tips.push([v(top.x, top.y + 3.6, top.z), 1.9]);
    const cy = top.y + 1.7, nC = hi ? 30 : 7, sz = hi ? 1.25 : 2.5, M = new THREE.Matrix4(), E = new THREE.Euler();
    for (const [c, r] of tips) for (let i = 0; i < nC; i++) {
      const d = v(R() - .5, (R() - .5) * .75, R() - .5).normalize().multiplyScalar(r * Math.cbrt(.25 + R() * .75)), g = card(sz * (.8 + R() * .4), sz * (.8 + R() * .4));
      M.makeRotationFromEuler(E.set(R() * 6.28, R() * 6.28, R() * 6.28)); M.setPosition(c.x + d.x, c.y + d.y, c.z + d.z); g.applyMatrix4(M);
      const p = g.attributes.position, n = g.attributes.normal;
      for (let k = 0; k < p.count; k++) { const q = v(p.getX(k) - top.x, (p.getY(k) - cy) * 1.15 + .5, p.getZ(k) - top.z).normalize(); n.setXYZ(k, q.x, q.y, q.z); }
      leaves.push(G.flat(g));
    }
    const lg = colored(G.merge(leaves), (x, y, z) => { const o = clamp(Math.hypot(x - top.x, (y - cy) * 1.1, z - top.z) / 3.7, 0, 1), s = clamp(.22 + .6 * o * o + .22 * (y - cy) / 3, .12, 1); return [s, s, s * .92]; });
    return [G.merge(bark.map(G.flat)), lg];
  };
  const palm = (seed, hi) => {
    const R = G.rng(seed), v = (x, y, z) => new THREE.Vector3(x, y, z), h = 7.5, bx = 1.3, top = v(bx, h, 0), bark = [G.limb([v(0, -.4, 0), v(.15, h * .3, 0), v(.6, h * .7, .05), top], .21, .13, hi ? 8 : 4, hi ? 7 : 3)], lv = [], n = hi ? 19 : 11;
    if (hi) for (let i = 0; i < 6; i++) { const a = i * 1.05, s = new THREE.SphereGeometry(.13, 8, 6); s.translate(top.x + Math.cos(a) * .22, top.y - .22, top.z + Math.sin(a) * .22); bark.push(s); }
    for (let i = 0; i < n; i++) {
      const a = i * 2.4, el = .95 - i / n * 1.25, L = 3.1 + R() * .7, g = G.surf((u, t) => { const x = L * t, d = 1.15 * t * t * (1.3 - el * .4), wd = (u - .5) * 1.15; return [x * Math.cos(el) - 0, x * Math.sin(el) - d - Math.abs(u - .5) * .55 * t, wd]; }, 2, hi ? 7 : 3);
      g.rotateY(a); g.translate(top.x, top.y, top.z); const p = g.attributes.position, nn = g.attributes.normal; for (let k = 0; k < p.count; k++) { const q = v(p.getX(k) - top.x, 1.6 + p.getY(k) - top.y, p.getZ(k)).normalize(); nn.setXYZ(k, q.x, q.y, q.z); } lv.push(G.flat(g));
    }
    return [G.merge(bark.map(G.flat)), colored(G.merge(lv), (x, y, z) => { const s = clamp(.4 + Math.hypot(x - top.x, z) * .22, .3, 1); return [s, s, s]; })];
  };
  const fern = seed => {
    const R = G.rng(seed), a = [];
    for (let i = 0; i < 7; i++) { const g = card(.75, 1.15, .45); g.translate(0, .5, 0); g.rotateX(.35 + R() * .45); g.rotateY(i * .9 + R() * .4); const p = g.attributes.position, n = g.attributes.normal; for (let k = 0; k < p.count; k++) { const q = new THREE.Vector3(p.getX(k), .7, p.getZ(k)).normalize(); n.setXYZ(k, q.x, q.y, q.z); } a.push(G.flat(g)); }
    return colored(G.merge(a), (x, y) => { const s = clamp(.3 + y * .75, .2, 1); return [s, s, s]; });
  };

  // Instances sorted into near (detailed) and far (light) meshes as the camera moves.
  const pools = [];
  const pool = (scene, items, hi, lo, mats, range, cast = true, refl = true) => {
    const mk = (geos, sh) => geos.map((g, i) => { const m = new THREE.InstancedMesh(g, mats[i], items.length); m.frustumCulled = false; m.castShadow = sh; m.receiveShadow = true; m.count = 0; if (!refl) m.layers.set(1); if (items[0].c) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(items.length * 3), 3); scene.add(m); return m; });
    pools.push({ items, hi: mk(hi, cast), lo: lo ? mk(lo, false) : null, range });
  };
  const last = new THREE.Vector3(1e9, 0, 0);
  W.updatePools = (c, force) => {
    if (!force && last.distanceToSquared(c) < 64) return; last.copy(c);
    for (const p of pools) {
      let a = 0, b = 0; const r2 = p.range * p.range;
      for (const o of p.items) { const near = (o.x - c.x) ** 2 + (o.z - c.z) ** 2 < r2, set = near ? p.hi : p.lo; if (!set) continue; const k = near ? a++ : b++; for (const m of set) { m.setMatrixAt(k, o.m); if (o.c) m.setColorAt(k, o.c); } }
      for (const m of p.hi) { m.count = a; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
      if (p.lo) for (const m of p.lo) { m.count = b; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    }
  };
  const item = (x, y, z, s, ry, tilt = 0, c = null, sy = s) => { const m = new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, ry, tilt * .6)), V3(s, sy, s)); return { x, y, z, m, c }; };

  const buildVegetation = scene => {
    G.makeFoliage();
    const R = G.rng(99), bark = G.patch(new THREE.MeshStandardMaterial({ roughness: .9 }), {
      key: 'bark', uniforms: { tA: { value: G.tex.bark[0] }, tB: { value: G.tex.bark[1] } }, fpars: surfaceGLSL + 'uniform sampler2D tA,tB;',
      surf: 'vec4 a,b;vec3 n;vec3 p=vWP*vec3(.9,.45,.9);tri(tA,tB,p,normalize(vWN),a,b,n);diffuseColor.rgb*=a.rgb*1.25;gN=n;gHN=true;gR=b.z;gAO=b.w;'
    });
    const leafM = foliageMat(G.tex.leaf, '.006', 'leaf'), palmM = foliageMat(G.tex.frond, '.007', 'palm'), fernM = foliageMat(G.tex.fern, '.05', 'fern');
    const A = [], B = [], P = [];
    let tries = 0;
    while (A.length + B.length < 1500 && tries++ < 40000) {
      const x = (R() - .5) * (WS - 12), z = (R() - .5) * (WS - 12), td = W.trailDist(x, z), y = gridH(x, z); if (td < 6.2 || y < .9 || y > 95 || W.slope(x, z) > .26) continue;
      if (fbm(x / 60 + 9, z / 60, 3) + (y > 25 ? .25 : 0) + (td < 16 ? .08 : 0) < R() * .75 - .3) continue;
      if (Math.hypot(x + 14, z - 160) < 22) continue;
      const s = .75 + R() * .75, c = new THREE.Color().setHSL(.17 + R() * .11, .25 + R() * .25, .62 + R() * .2); (R() < .5 ? A : B).push(item(x, y - .1, z, s, R() * 6.28, (R() - .5) * .08, c)); put(W.colliders, { x, z, r: .36 * s, tree: 1 }, .6);
    }
    tries = 0;
    while (P.length < 170 && tries++ < 30000) { const x = (R() - .5) * 700, z = (R() - .5) * 700, y = gridH(x, z); if (y < .5 || y > 6.5 || W.trailDist(x, z) < 5.2 || W.slope(x, z) > .14 || Math.hypot(x + 14, z - 160) < 13) continue; const s = .8 + R() * .5; P.push(item(x, y - .1, z, s, R() * 6.28, (R() - .5) * .16, null, s * (.85 + R() * .4))); put(W.colliders, { x, z, r: .24 * s, tree: 1 }, .5); }
    const lo1 = broadleaf(4, 0), lo2 = broadleaf(17, 0);
    pool(scene, A, broadleaf(4, 1), lo1, [bark, leafM], 85); pool(scene, B, broadleaf(17, 1), lo2, [bark, leafM], 85); pool(scene, P, palm(3, 1), palm(3, 0), [bark, palmM], 95);
    const Fn = []; tries = 0;
    while (Fn.length < 5200 && tries++ < 60000) { let x, z; if (R() < .6) { const t = W.trail[R() * W.trail.length | 0], o = (3.6 + R() * R() * 16) * (R() < .5 ? -1 : 1); x = t.x + t.dz * o; z = t.z - t.dx * o; } else { x = (R() - .5) * 700; z = (R() - .5) * 700; } const y = gridH(x, z); if (y < .35 || W.trailDist(x, z) < 3.5 || W.slope(x, z) > .3) continue; const s = .6 + R() * .95; Fn.push(item(x, y - .04, z, s, R() * 6.28, 0, new THREE.Color().setHSL(.18 + R() * .1, .3, .6 + R() * .25))); }
    pool(scene, Fn, [fern(8)], null, [fernM], 70, false, false);

    // Rocks: chiselled by random cutting planes.
    const rockGeo = (seed, det) => {
      const R = G.rng(seed), g = new THREE.IcosahedronGeometry(1, det), p = g.attributes.position, cuts = [...Array(15)].map(() => [V3(R() - .5, R() - .4, R() - .5).normalize(), .62 + R() * .3]), v = V3(0, 0, 0);
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [n, d] of cuts) { const q = v.dot(n) - d; if (q > 0) v.addScaledVector(n, -q * .93); } const k = 1 + noise2(v.x * 2.3 + v.y * 3.1 + seed, v.z * 2.7 - v.y) * .05; p.setXYZ(i, v.x * k, v.y * k, v.z * k); }
      return G.crease(g, .55);
    };
    const rockM = G.patch(new THREE.MeshStandardMaterial(), {
      key: 'rock', uniforms: { tA: { value: G.tex.rock[0] }, tB: { value: G.tex.rock[1] }, tC: { value: G.tex.grass[0] } }, fpars: surfaceGLSL + 'uniform sampler2D tA,tB,tC;',
      surf: 'vec4 a,b;vec3 n;tri(tA,tB,vWP*.42,normalize(vWN),a,b,n);float m=smoothstep(.45,.8,n.y+(vn3(vWP*2.3)-.5)*.9),w=smoothstep(.35,.05,vWP.y);vec4 g=texture2D(tC,vWP.xz*.6);diffuseColor.rgb=mix(a.rgb*1.15,g.rgb*g.rgb*.8,m*.6)*(1.-.5*w);gN=n;gHN=true;gR=mix(b.z,.22,w);gAO=b.w;'
    });
    const big = [[], [], []], sm = [[], []];
    tries = 0; let nb = 0;
    while (nb < 190 && tries++ < 9000) { const x = (R() - .5) * 740, z = (R() - .5) * 740, y = gridH(x, z), td = W.trailDist(x, z), s = .8 + R() * R() * 3; if (td < 4.4 + s || y < -1.6 || Math.hypot(x + 14, z - 160) < 13 || Math.hypot(x + 40, z - 143) < 15) continue; big[nb++ % 3].push(item(x, y + s * .12, z, s, R() * 6.28, (R() - .5) * .5, null, s * (.65 + R() * .4))); put(W.colliders, { x, z, r: s * .85, top: y + s * .7 }, s); }
    // Drive-over rock garden plus loose stones.
    const L = W.trail.length;
    const drop = (x, z, r, h) => { const y = gridH(x, z); sm[sm[0].length > sm[1].length ? 1 : 0].push(item(x, y - .02, z, r, R() * 6.28, (R() - .5) * .3, null, h)); put(hash, { x, z, y: y - .02, r: r * .86, h: h * .8 }, r); };
    for (let i = 0; i < 95; i++) { const t = W.trail[(L * (.30 + R() * .035)) | 0], o = (R() - .5) * 5.4; drop(t.x + t.dz * o, t.z - t.dx * o, .28 + R() * .42, .14 + R() * .2); }
    for (let i = 0; i < 60; i++) { const t = W.trail[(L * (.655 + R() * .025)) | 0], o = (R() - .5) * 5.4; drop(t.x + t.dz * o, t.z - t.dx * o, .3 + R() * .45, .15 + R() * .22); }
    for (let i = 0; i < 1500; i++) { const t = W.trail[R() * L | 0], s = R() < .5 ? -1 : 1, o = s * (2.1 + R() * R() * 9), x = t.x + t.dz * o, z = t.z - t.dx * o, r = .06 + R() * R() * .3; const y = gridH(x, z); sm[i & 1].push(item(x, y, z, r, R() * 6.28, R(), null, r * .7)); }
    big.forEach((b, i) => pool(scene, b, [rockGeo(11 + i * 7, 7)], [rockGeo(11 + i * 7, 2)], [rockM], 110)); sm.forEach((b, i) => pool(scene, b, [rockGeo(51 + i * 9, 3)], null, [rockM], 80, true, false));
  };

  // GPU-placed grass that wraps around the camera and flattens under the Thar.
  const buildGrass = scene => {
    const R = G.rng(3), clump = lod => { const pos = [], nor = [], uv = [];
    for (let b = 0; b < (lod ? 4 : 5); b++) {
      const a = b * 1.257 + R() * .6, ox = (R() - .5) * .22, oz = (R() - .5) * .22, h = .65 + R() * .5, ln = .16 + R() * .3, w = .017, c = Math.cos(a), s = Math.sin(a), pt = (t, k) => { const q = ln * t * t, ww = w * (1 - t * .75) * k; return [ox + c * ww + s * q, h * t * (1 - .12 * t), oz - s * ww + c * q]; };
      const seg = lod ? [0, .6] : [0, .45, .8], ns = seg.length; for (let i = 0; i < ns; i++) { const t0 = seg[i], t1 = seg[i + 1] || 1; const q = i < ns - 1 ? [[t0, -1], [t0, 1], [t1, -1], [t1, -1], [t0, 1], [t1, 1]] : [[t0, -1], [t0, 1], [1, 0]]; for (const [t, k] of q) { pos.push(...pt(t, k)); nor.push(s, .4, c); uv.push(k * .5 + .5, t); } }
    }
    return [pos, nor, uv]; };
    const mat = W.grassMat = G.patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .7 }), {
      key: 'grass', vpars: 'attribute vec4 iO;varying vec3 vG;',
      vnormal: `
        float L_=iO.w;vec2 gc_=cameraPosition.xz+uGF*L_*.36,g_=mod(iO.xy-gc_,L_)-L_*.5+gc_;vec4 T_=texture2D(uTerr,tuv(g_));vec2 mc_=texture2D(uMac,g_/WS+.5).rg;
        float r_=iO.z,dm_=length(g_-gc_)/(L_*.5),den_=mc_.g,mac_=mc_.r;
        float sl_=1.-sqrt(max(0.,1.-dot(T_.yz,T_.yz)));
        float k_=smoothstep(.36,.1,T_.w+(r_-.5)*.35)*smoothstep(.2,.55,T_.x)*smoothstep(.24,.14,sl_)*smoothstep(1.,.72,dm_+r_*.12)*smoothstep(.22,.5,den_+r_*.22);
        k_*=(.38+.95*den_*den_*1.7+.25*fract(r_*7.))*(L_>50.?1.25:.95);
        vec3 up_=normalize(vec3(T_.y,1.,T_.z));objectNormal=normalize(up_*1.6+objectNormal*vec3(cos(r_*50.),1.,sin(r_*50.))*.35);`,
      vert: `
        float cr_=cos(r_*39.),sr_=sin(r_*39.);vec3 q_=position;q_.xz=mat2(cr_,-sr_,sr_,cr_)*q_.xz;q_.xz*=L_>50.?1.9:1.15;q_.y*=k_*.72;q_.xz*=min(1.,k_*1.4);
        float wd_=vn2(g_*.12+uTime*.7)*.9+.25*sin(uTime*3.1+r_*30.);q_.xz+=vec2(.75,.45)*wd_*uv.y*uv.y*.22*k_;
        vec2 cd_=g_-uCarPos.xz;float cp_=smoothstep(1.75,.7,length(cd_));q_.y*=1.-cp_*.8;q_.xz+=normalize(cd_+.001)*cp_*uv.y*.35;
        transformed=vec3(g_.x,T_.x-.03,g_.y)+q_;if(k_<.12)transformed=vec3(0.,-90.,0.);
        vG=vec3(uv.y,mac_,r_);`,
      fpars: 'varying vec3 vG;',
      surf: `vec3 a=mix(vec3(.035,.055,.012),vec3(.085,.135,.026),vG.y),b=mix(vec3(.13,.20,.036),vec3(.30,.285,.075),smoothstep(.35,.75,vG.y+(vG.z-.5)*.4));
        diffuseColor.rgb=mix(a,b,vG.x*vG.x*.85+.1)*(.8+.4*fract(vG.z*17.));gHN=true;gN=normalize(vWN);gAO=.3+.7*vG.x;gR=.62;`,
      light: 'reflectedLight.directDiffuse+=diffuseColor.rgb*uSunCol*terrSun(vWP)*vG.x*(.04+.34*pow(max(dot(-geometryViewDir,normalize((viewMatrix*vec4(uSunDir,0.)).xyz)),0.),4.));'
    });
    W.grass = [[24, 17000], [92, 38000]].map(([L, n], li) => { const [pos, nor, uv] = clump(li);
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const a = new Float32Array(n * 4); for (let i = 0; i < n; i++) { a[i * 4] = R() * L; a[i * 4 + 1] = R() * L; a[i * 4 + 2] = R(); a[i * 4 + 3] = L; } g.setAttribute('iO', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n;
      const m = new THREE.Mesh(g, mat); m.full = n; m.frustumCulled = false; m.receiveShadow = true; m.layers.set(1); scene.add(m); return m;
    });
  };

  // ---- Camp at the trailhead ----
  const buildCamp = scene => {
    const cx = -14, cz = 160, g = new THREE.Group(), y0 = (x, z) => gridH(x, z), std = (c, o = {}) => G.patch(new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: .85 }, o)), { key: 'plain' });
    const canvas = std('#c8622a', { side: THREE.DoubleSide }), wood = std('#4b3524'), metal = std('#777', { metalness: .8, roughness: .35 });
    const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    for (const [x, z, r, s] of [[cx + 5, cz + 6, .6, 1], [cx - 4, cz + 9, -.4, .85]]) {
      const w = 1.5 * s, h = 1.75 * s, l = 1.7 * s, t = G.surf((u, v) => { const a = Math.abs(u * 2 - 1), sag = Math.sin(a * Math.PI) * .12 + Math.sin(v * Math.PI) * .06 * (1 - a); return [(u * 2 - 1) * w, h * (1 - a) - sag, (v * 2 - 1) * l]; }, 24, 10);
      add(t, canvas, x, y0(x, z) + .02, z, r); const b = new THREE.Shape(); b.moveTo(-w, 0); b.lineTo(w, 0); b.lineTo(0, h); const bk = new THREE.ShapeGeometry(b); bk.translate(0, 0, l * .97); add(bk, canvas, x, y0(x, z), z, r);
      for (const e of [-1, 1]) { const p = new THREE.CylinderGeometry(.025, .025, h, 6); p.translate(0, h / 2, e * l); add(p, metal, x, y0(x, z), z, r); }
    }
    const fx = cx + .5, fz = cz + 2.5, fy = y0(fx, fz); W.fire = V3(fx, fy + .45, fz);
    const stone = std('#5b534b'); for (let i = 0; i < 9; i++) { const a = i * .698; const s = new THREE.DodecahedronGeometry(.17, 0); add(s, stone, fx + Math.cos(a) * .55, fy + .05, fz + Math.sin(a) * .55, i); }
    for (let i = 0; i < 5; i++) { const l = new THREE.CylinderGeometry(.05, .06, .85, 7); l.rotateZ(1.1); l.rotateY(i * 1.25); add(l, wood, fx, fy + .2, fz); }
    for (const [a, d] of [[.4, 1.7], [2.3, 1.8]]) { const l = new THREE.CylinderGeometry(.2, .22, 1.7, 10); l.rotateZ(Math.PI / 2); add(l, wood, fx + Math.cos(a) * d, fy + .18, fz + Math.sin(a) * d, -a + 1.57); }
    W.flame = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.5), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: G.U,
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;vec4 p=viewMatrix*modelMatrix*vec4(0.,0.,0.,1.);p.xy+=vec2(position.x,position.y+.35);gl_Position=projectionMatrix*p;}',
      fragmentShader: G.GLSL + 'varying vec2 vUv;void main(){vec2 u=vUv;u.x=(u.x-.5)*2.;float n=fb2(vec2(u.x*2.2,u.y*2.6-uTime*2.4));float w=(1.-u.y)*.62+.02;float f=smoothstep(w,w*.15,abs(u.x+(n-.5)*.7*u.y))*smoothstep(0.,.1,u.y)*smoothstep(.95,.25,u.y+n*.45-.12);gl_FragColor=vec4(mix(vec3(6.,1.1,.12),vec3(16.,7.5,1.8),f*f)*f,1.);}'
    })); W.flame.position.copy(W.fire); g.add(W.flame);
    W.fireLight = new THREE.PointLight('#ff8a3c', 30, 26, 2); W.fireLight.position.copy(W.fire).y += .5; scene.add(W.fireLight);
    // String lights
    const poles = [[cx - 7, cz + 4], [cx - 1, cz + 11], [cx + 8.5, cz + 9], [cx + 9, cz + 1]], bulbs = [], wire = [];
    W.bulbMat = std('#ffd9a0', { emissive: '#ffb45e', emissiveIntensity: 9 });
    poles.forEach(([x, z], i) => { const p = new THREE.CylinderGeometry(.04, .055, 3.4, 8); p.translate(0, 1.7, 0); add(p, wood, x, y0(x, z), z); const n = poles[i + 1]; if (!n) return; const a = V3(x, y0(x, z) + 3.3, z), b = V3(n[0], y0(n[0], n[1]) + 3.3, n[1]), pt = t => a.clone().lerp(b, t).add(V3(0, -.75 * 4 * t * (1 - t), 0)); wire.push(G.flat(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0, .2, .4, .6, .8, 1].map(pt)), 16, .009, 4))); for (let k = 1; k < 12; k++) { const s = new THREE.SphereGeometry(.055, 10, 8), q = pt(k / 12); s.translate(q.x, q.y - .06, q.z); bulbs.push(G.flat(s)); } });
    add(G.merge(wire), std('#111'), 0, 0, 0); add(G.merge(bulbs), W.bulbMat, 0, 0, 0);
    // Trailhead board
    const bx = 3, bz = 157, by = y0(bx, bz); for (const s of [-1, 1]) { const p = new THREE.CylinderGeometry(.06, .07, 2.6, 8); p.translate(s * 1.15, 1.3, 0); add(p, wood, bx, by, bz, .25); }
    const bd = G.rbox(2.6, .95, .07, .02); bd.translate(0, 1.95, 0); add(bd, wood, bx, by, bz, .25);
    const sg = new THREE.PlaneGeometry(2.5, .85); sg.rotateY(Math.PI); sg.translate(0, 1.95, -.042); add(sg, std('#fff', { map: G.textTex('GHAT TRAIL  4x4 ONLY', { w: 1024, h: 348, px: 84, bg: '#1f4a35', fg: '#f3efe2' }) }), bx, by, bz, .25);
    scene.add(g);
  };

  // ---- Checkpoint gates with emissive tubes ----
  W.gates = [];
  const buildGates = scene => {
    const mk = (c, i) => G.patch(new THREE.MeshStandardMaterial({ color: '#111', emissive: c, emissiveIntensity: i, roughness: .4 }), { key: 'plain' });
    W.gateMats = { next: mk('#ff3a1c', 9), idle: mk('#ffffff', .55), done: mk('#2cff8f', 2.2) };
    const body = G.patch(new THREE.MeshStandardMaterial({ color: '#26282a', metalness: .7, roughness: .4 }), { key: 'plain' }), n = 12, L = W.trail.length;
    const post = [], glow = [];
    for (const s of [-1, 1]) {
      const p = G.rbox(.2, 4.4, .2, .03); p.translate(s * 3.7, 1.9, 0); post.push(p); const f = G.rbox(.55, .22, .55, .04); f.translate(s * 3.7, .08, 0); post.push(f);
      for (const z of [-.115, .115]) { const t = G.rbox(.07, 3.4, .03, .012); t.translate(s * 3.7, 2.15, z); glow.push(t); }
    }
    const b = G.rbox(7.8, .5, .2, .04); b.translate(0, 4.15, 0); post.push(b); for (const z of [-.115, .115]) for (const y of [3.97, 4.33]) { const t = G.rbox(7.2, .045, .03, .012); t.translate(0, y, z); glow.push(t); }
    const pg = G.merge(post.map(G.flat)), gg = G.merge(glow.map(G.flat));
    for (let i = 0; i < n; i++) {
      const t = W.trail[Math.round((i + 1) / n * L) % L], g = new THREE.Group(); g.position.set(t.x, gridH(t.x, t.z), t.z); g.rotation.y = Math.atan2(t.dx, t.dz);
      const a = new THREE.Mesh(pg, body), e = new THREE.Mesh(gg, W.gateMats.idle); a.castShadow = true; g.add(a, e);
      const tx = G.textTex(i === n - 1 ? 'FINISH' : 'CHECKPOINT ' + (i + 1), { w: 1024, h: 96, px: 66, ls: 10, weight: 800 });
      const lm = G.patch(new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: tx, map: tx, transparent: true, emissiveIntensity: 1.6 }), { key: 'plain' });
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(3.6, .34), lm); pl.rotation.y = Math.PI; pl.position.set(0, 4.15, -.108); g.add(pl);
      scene.add(g); W.gates.push({ x: t.x, z: t.z, y: g.position.y, dx: t.dx, dz: t.dz, e });
      for (const s of [-1, 1]) put(W.colliders, { x: t.x + t.dz * 3.7 * s, z: t.z - t.dx * 3.7 * s, r: .16, tree: 1 }, .4);
    }
  };

  // Night fireflies
  const buildFlies = scene => {
    const n = 420, p = new Float32Array(n * 3), R = G.rng(44); let i = 0, k = 0; while (i < n && k++ < 9000) { const t = W.trail[R() * W.trail.length | 0], o = (R() - .5) * 30, x = t.x + t.dz * o, z = t.z - t.dx * o, y = Math.max(0, gridH(x, z)); p.set([x, y + .4 + R() * 2.2, z], i++ * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    W.flies = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: G.U, vertexShader: G.GLSL + 'varying float vA;void main(){vec3 p=position;float s=h21(p.xz);p+=vec3(sin(uTime*.7+s*40.),sin(uTime*1.1+s*70.)*.5,cos(uTime*.6+s*55.))*.8;vA=pow(max(0.,sin(uTime*(1.+s)+s*90.)),3.);vec4 q=viewMatrix*vec4(p,1.);gl_PointSize=clamp(60./-q.z,1.5,14.);gl_Position=projectionMatrix*q;}', fragmentShader: 'varying float vA;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(vec3(5.,8.,1.2)*smoothstep(.5,0.,d)*vA,1.);}' }));
    W.flies.frustumCulled = false; W.flies.layers.set(1); scene.add(W.flies);
  };

  W.steps = [
    ['Shaping the valley', () => W.generate()],
    ['Laying terrain', s => { buildTerrain(s); buildSky(s); buildWater(s); }],
    ['Growing forest', s => buildVegetation(s)],
    ['Planting grass', s => { buildGrass(s); buildCamp(s); buildGates(s); buildFlies(s); }]
  ];
}
