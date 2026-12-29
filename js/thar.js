'use strict';
// Mahindra Thar (3-door hard top), modelled procedurally to the real car's main dimensions:
// 3985 x 1820 x 1855 mm, 2450 mm wheelbase, 226 mm ground clearance, 255/65 R18 tyres.
// Axes: +z forward, +y up, +x is the car's left. Ground is y = 0 at static ride height.
{
  const { rbox, tube, crease, surf, flat, mirror, merge, lerp, smooth } = G;
  const PI = Math.PI, WR = .394, V3 = THREE.Vector3;
  G.PAINTS = [['Napoli Black', '#040506', .15], ['Red Rage', '#8c0608', .25], ['Desert Fury', '#8a5a2c', .35], ['Deep Forest', '#0d2a1c', .4], ['Galaxy Grey', '#2b2f33', .5], ['Everest White', '#cfd2d0', .05]];

  const shape = (pts, r = 0) => {                 // closed polygon with optional rounded corners
    const s = new THREE.Shape(), n = pts.length;
    if (!r) { pts.forEach((p, i) => i ? s.lineTo(...p) : s.moveTo(...p)); s.closePath(); return s; }
    pts.forEach((p, i) => {
      const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), q = Math.min(p[2] ?? r, la / 2, lb / 2);
      const A = [p[0] + (a[0] - p[0]) / la * q, p[1] + (a[1] - p[1]) / la * q], B = [p[0] + (b[0] - p[0]) / lb * q, p[1] + (b[1] - p[1]) / lb * q];
      i ? s.lineTo(...A) : s.moveTo(...A); s.quadraticCurveTo(p[0], p[1], ...B);
    }); s.closePath(); return s;
  };
  const rect = (x, y, w, h) => [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]];
  const ext = (s, d, b = .008, cs = 6) => { const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 3, curveSegments: cs }); g.translate(0, 0, b); return g; };
  // Side-view (z,y) profile extruded from x0 (inner) to x1 (outer) on the left side.
  const side = (s, x0, x1, b, cs) => { const g = ext(s, x1 - x0, b, cs); g.rotateY(-PI / 2); g.translate(x1, 0, 0); return crease(g); };

  G.buildThar = () => {
    const T = {}, car = new THREE.Group(), tex = G.tex;
    // ---- Materials ----
    const carUni = { tG: { value: tex.grain[1] }, tM: { value: tex.mud[0] }, tMb: { value: tex.mud[1] } };
    const dirt = amt => `
      {vec3 q=(uCarInv*vec4(vWP,1.)).xyz;vec3 n=normalize(vWN),nl=normalize(mat3(uCarInv)*n);
      vec3 bw=pow(abs(nl),vec3(4.));bw/=bw.x+bw.y+bw.z;vec4 m=texture2D(tM,q.zy*.9)*bw.x+texture2D(tM,q.xz*.9)*bw.y+texture2D(tM,q.xy*.9)*bw.z;
      float s1=vn3(q*5.),s2=vn3(q*17.+3.),sp=vn3(q*46.),low=smoothstep(1.18,.25,q.y);
      s1=s1*.75+s2*.25;float film=uMud*low*(.35+.5*s1)*${amt};
      float clod=smoothstep(.62-.42*uMud*low,.70-.36*uMud*low,s1*.38+s2*.38+sp*.28)*smoothstep(0.,.25,uMud)*smoothstep(1.35,.7,q.y)*${amt};
      float k=clamp(film*.75+clod,0.,.96);
      diffuseColor.rgb=mix(diffuseColor.rgb,m.rgb*m.rgb*1.05,k);gR=mix(gR<0.?roughness:gR,mix(.88,.35,uWet),k);gM=mix(gM<0.?metalness:gM,0.,k);gDirt=k;
      gR=mix(gR,gR*.55,uWet*(1.-k)*smoothstep(1.2,.4,q.y));}`;
    const grain = sc => `{vec3 q=(uCarInv*vec4(vWP,1.)).xyz*${sc}.;mat3 ci=mat3(uCarInv);vec3 n=normalize(ci*normalize(vWN)),w=pow(abs(n),vec3(4.));w/=w.x+w.y+w.z;
      vec4 a=texture2D(tG,q.zy),b=texture2D(tG,q.xz),c=texture2D(tG,q.xy);gN=normalize(n+vec3(0.,a.y*2.-1.,a.x*2.-1.)*w.x*.55+vec3(b.x*2.-1.,0.,b.y*2.-1.)*w.y*.55+vec3(c.x*2.-1.,c.y*2.-1.,0.)*w.z*.55);gN=normalize(transpose(ci)*gN);gHN=true;gR=roughness*(.8+.4*(a.z*w.x+b.z*w.y+c.z*w.z));gAO=mix(1.,a.w*w.x+b.w*w.y+c.w*w.z,.8);}`;
    const fp = 'uniform sampler2D tG,tM,tMb;float gDirt;', M = (o, key, surfc = '', light = '', C = THREE.MeshStandardMaterial) => G.patch(new C(o), { key: 'car' + key, uniforms: carUni, fpars: fp, surf: 'gDirt=0.;' + surfc, light });
    const perfT = G.canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#5a5c5f'; g.fillRect(0, 0, w, h); g.fillStyle = '#050505'; for (let r = 0; r < 5; r++) for (let c = 0; c < 12; c++) { const x = (c + (r % 2) * .5 + .25) * 21.33, y = (r + .5) * 25.6; g.beginPath(); for (let k = 0; k < 6; k++) g.lineTo(x + Math.cos(k * 1.047 + .52) * 8.6, y + Math.sin(k * 1.047 + .52) * 9.4); g.fill(); } }); perfT.wrapS = perfT.wrapT = THREE.RepeatWrapping;
    const weave = (n, rx, ry, f) => { const t = G.canvasTex(n, n, f); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); return t; };
    const fabT = weave(128, 1, 1, (g, w, h) => { g.fillStyle = '#1a1b1d'; g.fillRect(0, 0, w, h); for (let r = 0; r < 4; r++) for (let c = -1; c < 5; c++) { const x = c * 32 + (r % 2) * 16, y = r * 32; g.fillStyle = '#3a3c40'; g.beginPath(); g.moveTo(x + 2, y + 24); g.lineTo(x + 22, y + 4); g.lineTo(x + 30, y + 4); g.lineTo(x + 10, y + 24); g.fill(); g.fillStyle = '#292b2e'; g.fillRect(x + 2, y + 25, 24, 4); } });
    const carbT = weave(64, 1, 1, (g, w, h) => { g.fillStyle = '#17181a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#3b3d41'; g.lineWidth = 9; for (let k = -2; k < 5; k++) { g.beginPath(); g.moveTo(k * 32 - 8, 72); g.lineTo(k * 32 + 72, -8); g.stroke(); } });
    const std = {
      paint: M({ color: '#8c0608', metalness: .25, roughness: .42, clearcoat: 1, clearcoatRoughness: .035 }, 'paint',
        `{vec3 q=(uCarInv*vec4(vWP,1.)).xyz*900.;vec3 f=vec3(h31(floor(q)),h31(floor(q)+7.),h31(floor(q)+13.))-.5;float d=distance(vWP,cameraPosition);gN=normalize(normalize(vWN)+f*.11*smoothstep(5.,1.,d));gHN=true;}` + dirt('1.'), '{vec3 rf=reflect(normalize(vWP-cameraPosition),normalize(vWN));float o_=mix(.38,1.,smoothstep(-.05,.34,rf.y));reflectedLight.indirectSpecular*=o_;clearcoatSpecularIndirect*=o_;}', THREE.MeshPhysicalMaterial),
      black: M({ color: '#141516', roughness: .62 }, 'blk', grain(5) + dirt('.9')),
      roof: M({ color: '#1e2022', roughness: .56 }, 'roof', grain(9) + dirt('.7')),
      flare: M({ color: '#2d2f32', roughness: .60 }, 'flr', grain(7) + dirt('.8')),
      beam: M({ color: '#86898b', roughness: .40, metalness: .55 }, 'beam', dirt('.9')),
      satin: M({ color: '#111213', roughness: .42, metalness: .15 }, 'satin', dirt('.8')),
      gloss: M({ color: '#050506', roughness: .12 }, 'gls', dirt('.6')),
      dark: M({ color: '#060606', roughness: .9, envMapIntensity: .25 }, 'drk', dirt('1.')),
      chassis: M({ color: '#111212', roughness: .55, metalness: .5, envMapIntensity: .5 }, 'chs', dirt('1.15')),
      silver: M({ color: '#a9adb0', roughness: .32, metalness: .9 }, 'slv', dirt('1.')),
      alloy: M({ color: '#6b7177', roughness: .34, metalness: .80 }, 'aly', dirt('.9')),
      gun: M({ color: '#1b1d1f', roughness: .35, metalness: .8 }, 'gun', dirt('.95')),
      chrome: M({ color: '#e8eaec', roughness: .06, metalness: 1 }, 'chr'),
      mirror: M({ color: '#8d959b', roughness: .03, metalness: 1, envMapIntensity: .7 }, 'mir'),
      rubber: M({ color: '#0f0f0f', roughness: .88 }, 'rub', grain(9) + dirt('1.2')),
      seat: M({ color: '#1f2022', roughness: .58, envMapIntensity: .8 }, 'seat', grain(24)),
      fab: M({ map: fabT, roughness: .92, envMapIntensity: .7 }, 'fab'),
      cchr: M({ color: '#b9bcbf', roughness: .16, metalness: 1, envMapIntensity: .55 }, 'cchr'),
      cslv: M({ color: '#85888b', roughness: .40, metalness: .75, envMapIntensity: .6 }, 'cslv'),
      carb: M({ map: carbT, roughness: .42, envMapIntensity: .8 }, 'carb'),
      dash: M({ color: '#232527', roughness: .62, envMapIntensity: 1.05 }, 'dash', grain(20)),
      cage: M({ color: '#1b1c1e', roughness: .4, metalness: .4, envMapIntensity: .6 }, 'cage'),
      tow: M({ color: '#a11208', roughness: .4, metalness: .3 }, 'tow', dirt('1.')),
      glass: M({ color: '#0b1210', roughness: .03, metalness: 0, transparent: true, opacity: .30, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, envMapIntensity: 1.5 }, 'glz', `{vec3 V=normalize(cameraPosition-vWP);float f=pow(1.-abs(dot(V,normalize(vWN))),4.);diffuseColor.a=mix(opacity,.92,f);vec3 q=(uCarInv*vec4(vWP,1.)).xyz;float d=smoothstep(.45,.75,vn3(q*7.)*.6+vn3(q*31.)*.4)*uMud*.5;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.22,.12,.07),d);diffuseColor.a=max(diffuseColor.a,d*.8);gR=mix(.03,.8,d);}`),
      tint: M({ color: '#060908', roughness: .04, transparent: true, opacity: .87, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, envMapIntensity: 1.2 }, 'tint', `{vec3 V=normalize(cameraPosition-vWP);diffuseColor.a=mix(opacity,.95,pow(1.-abs(dot(V,normalize(vWN))),4.));}`),
      perf: M({ map: perfT, color: '#8b8d90', roughness: .5, metalness: .4 }, 'perf', dirt('.7')),
      lens: M({ color: '#dfe8ee', roughness: .02, transparent: true, opacity: .16, depthWrite: false, envMapIntensity: 1.8 }, 'lens', `{vec3 V=normalize(cameraPosition-vWP);diffuseColor.a=mix(.12,.85,pow(1.-abs(dot(V,normalize(vWN))),3.));}`),
      redlens: M({ color: '#4a0304', roughness: .08, transparent: true, opacity: .72, depthWrite: false }, 'rl'),
      amberlens: M({ color: '#8a3a05', roughness: .1 }, 'al')
    };
    const em = (c, base = '#111') => G.patch(new THREE.MeshStandardMaterial({ color: base, emissive: c, emissiveIntensity: 0, roughness: .4 }), { key: 'plain' });
    Object.assign(std, { eHead: em('#fff1d6', '#ddd'), eDrl: em('#eaf4ff', '#ccc'), eTail: em('#ff1408', '#300'), eBrake: em('#ff1a0a', '#300'), eRev: em('#ffffff', '#999'), eIndL: em('#ff7a08', '#c8560d'), eIndR: em('#ff7a08', '#c8560d'), eIrL: em('#ff7a08', '#8d8f91'), eIrR: em('#ff7a08', '#8d8f91'), eFog: em('#ffe9bd', '#ccc'), eCab: em('#9fc4ff', '#000') });
    T.mats = std;

    // ---- Part collector ----
    const mk = () => {
      const B = {}, put = (m, g) => (B[m] || (B[m] = [])).push(flat(g));
      const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); g.translate(x, y, z); return g; };
      return {
        one: (m, g, x = 0, y = 0, z = 0, rx, ry, rz) => put(m, at(g, x, y, z, rx, ry, rz)),
        two: (m, g, x = 0, y = 0, z = 0, rx, ry, rz) => { g = flat(at(g, x, y, z, rx, ry, rz)); const s = /^eI/.test(m); put(s ? m + 'L' : m, g); put(s ? m + 'R' : m, mirror(g)); },      // indicators are lit side by side, so each side has its own material
        done: (grp, order) => { for (const [m, l] of Object.entries(B)) { const q = new THREE.Mesh(merge(l), std[m]), tr = std[m].transparent; q.castShadow = /paint|roof|flare|beam|satin|rubber|chassis|dark/.test(m); q.receiveShadow = !tr; if (tr) q.renderOrder = 4; grp.add(q); } return grp; }
      };
    };
    const cyl = (r0, r1, h, n = 20) => new THREE.CylinderGeometry(r0, r1, h, n), cylX = (r, w, n = 20) => cyl(r, r, w, n).rotateZ(PI / 2), cylZ = (r, d, n = 24) => cyl(r, r, d, n).rotateX(PI / 2);
    const lathe = (p, n = 40) => new THREE.LatheGeometry(p.map(q => new THREE.Vector2(...q)), n);
    const b = mk(), { one, two } = b;

    // ---- Shaping helpers ----
    const arc = (cz, r, a0, a1, n = 18) => [...Array(n + 1)].map((_, i) => { const a = (a0 + (a1 - a0) * i / n) * PI / 180; return [cz + r * Math.cos(a), WR + r * Math.sin(a), 0]; });
    const soft = (k, e) => (Math.sqrt(k * k + e) + k) / 2;
    const tumble = y => -.27 * soft(y - 1.12, .0002) - .10 * soft(.78 - y, .003);                    // shoulder crease and tucked sills
    const XB = .764, xs = y => XB - (y - 1.255) * .10;                                               // glasshouse leans in from the beltline
    const deform = (g, f) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const q = f(p.getX(i), p.getY(i), p.getZ(i)); p.setXYZ(i, q[0], q[1], q[2]); } return g; };
    const CY = [.62, .70, .74, .78, .82, .90, 1.075, 1.095, 1.107, 1.114, 1.12, 1.126, 1.133, 1.145, 1.165, 1.71, 1.728, 1.746, 1.764, 1.782, 1.80, 1.818, 1.836], CZ = [-1.66, -1.69, -1.72, -1.725, -1.737, -1.75, -1.762, -1.775, -1.788, -1.80, -1.81, -1.83, -1.85];
    const slab = (s, x0, x1, bv, f, L = .07, cs = 8) => { let g = ext(s, x1 - x0, bv, cs); g.rotateY(-PI / 2); g.translate(x1, 0, 0); g = G.slice(g, 1, CY); g = G.slice(g, 2, CZ); return G.bend(crease(G.subdiv(g, L), .5), f); };
    const hole = (s, pts, r) => { s.holes.push(new THREE.Path(shape(pts, r).getPoints(8))); return s; };
    // Lower body: follows the crease; wraps round the rear corner past zc.
    const lower = (x, y, z) => { const o = .802 - x, X = .802 + tumble(y), r = .06, zc = -1.725; if (z >= zc) return [X - o, y, z]; const a = (zc - z) / r; return [X - r + (r - o) * Math.cos(a), y, zc - (r - o) * Math.sin(a)]; };
    // Hard top: rolls into the roof and round the rear corners.
    const RT = .09, RB = .13, YT = 1.71, ZR = -1.66;
    const upper = (x, y, z) => {
      let o = XB - x, Y = y; if (y > YT) { const a = Math.min((y - YT) / RT, PI / 2); Y = YT + (RT - o) * Math.sin(a); o = RT - (RT - o) * Math.cos(a); }
      const X = xs(Y); if (z >= ZR) return [X - o, Y, z]; const a = (ZR - z) / RB; return [X - RB + (RB - o) * Math.cos(a), Y, ZR - (RB - o) * Math.sin(a)];
    };
    const quad = (a, b, c, d, n, k = 1) => { const g = new THREE.BufferGeometry(), A = new V3(...a), N = new V3(...b).sub(A).cross(new V3(...c).sub(A)), P = N.dot(new V3(...n)) > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c], U = N.dot(new V3(...n)) > 0 ? [0, 0, k, 0, k, 1, 0, 0, k, 1, 0, 1] : [0, 0, k, 1, k, 0, 0, 0, 0, 1, k, 1]; g.setAttribute('position', new THREE.Float32BufferAttribute(P.flat(), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.computeVertexNormals(); return g; };

    // ---- Chassis, driveline, underbody ----
    two('chassis', rbox(.08, .14, 3.5, .015), .43, .50, 0);
    for (const z of [-1.7, -.75, .05, .7, 1.62]) one('chassis', rbox(.86, .09, .09, .015), 0, .50, z);
    one('dark', rbox(1.36, .06, 2.9, .01), 0, .60, -.25);
    one('chassis', rbox(.34, .20, .62, .05), .02, .47, .28); one('chassis', rbox(.30, .22, .34, .05), -.14, .46, -.12);       // gearbox, transfer case
    one('chassis', rbox(.5, .015, .7, .005), 0, .40, 1.40, -.10);
    one('chassis', cylZ(.032, 1.0), -.02, .43, -.72); one('chassis', cylZ(.028, 1.0), -.2, .43, .55);                          // rear and front prop shafts
    one('chassis', tube([[.3, .42, .9], [.3, .41, .2], [.26, .42, -.5], [.42, .5, -1.0], [.5, .50, -1.55], [.52, .45, -1.88]], .028, 10)); one('gun', cylZ(.034, .1), .52, .445, -1.90);
    one('chassis', rbox(.2, .15, .55, .06), .27, .43, -.55); one('dark', rbox(.7, .2, .5, .05), -.12, .50, -1.45);
    one('dark', rbox(1.10, .42, .80, .02), 0, .80, 1.08); two('dark', rbox(.05, .66, 1.05, .01), .725, .86, .07); two('dark', rbox(.05, .30, 2.2, .01), .705, 1.10, -.65);
    for (const cz of [1.225, -1.225]) two('dark', surf((u, v) => { const a = (12 + 156 * u) * PI / 180; return [lerp(.50, .79, v), WR + .528 * Math.sin(a), cz + .528 * Math.cos(a)]; }, 28, 1));
    two('dark', rbox(.02, .55, 1.0, .01), .52, .70, -1.225);

    // ---- Clamshell bonnet and front wings ----
    const zf = z => (z - .60) / 1.14, hw = z => lerp(.750, .652, Math.pow(Math.max(0, zf(z)), 1.35)), hy = z => lerp(1.208, 1.128, Math.pow(Math.max(0, zf(z)), 1.7)), sh = z => lerp(1.082, 1.046, zf(z));
    const bonnet = (u, z, nose) => {
      const U = u * 2 - 1, a = Math.abs(U), s = Math.sign(U), rx = .115, w = hw(z), xt = w - rx, top = hy(z), k = .70; let x, y;
      if (a < k) { x = xt * a / k; y = top + .016 * (1 - (a / k) ** 2) + .014 * smooth(.36, .30, x) * smooth(1.70, 1.45, z); } else { const t = (a - k) / (1 - k) * PI / 2; x = xt + rx * Math.sin(t); y = top - (top - sh(z)) * (1 - Math.cos(t)); }
      if (nose) { const f = smooth(1.655, 1.745, z); y -= .038 * f * f * smooth(1.02, .6, a); z -= .022 * f * Math.pow(x / .65, 3); }
      return [s * x, y, z];
    };
    one('paint', surf((u, v) => bonnet(u, lerp(1.745, .700, v), 1), 88, 48)); one('paint', surf((u, v) => bonnet(u, lerp(.693, .60, v)), 88, 6));
    one('paint', surf((u, v) => { const p = bonnet(u, 1.745, 1), k = (1 - v) * (1 - smooth(.52, .60, Math.abs(p[0]))); return [p[0], p[1] - .010 * k, p[2] + k * (.036 - .030 * Math.pow(Math.abs(p[0]) / .65, 3))]; }, 88, 3));
    const wing = shape([[.598, .505], [.598, 1.248], [.618, 1.248], [.632, 1.190], [.655, 1.130], [.686, 1.088], [.722, 1.066], [.765, 1.057], [1.50, 1.022], [1.50, .87], ...arc(1.225, .53, 59, 167.9)], 0);
    two('paint', slab(wing, .745, .802, .010, lower));
    two('paint', surf((u, v) => { const z = lerp(.72, 1.505, u), y0 = sh(z) - .008, y1 = lerp(1.060, 1.027, u); return [lerp(hw(z) - .016, .800 + tumble(1.05), v), lerp(y0, y1, v) + .004 * Math.sin(v * PI), z]; }, 24, 6));
    // Wing nose: a painted face raked back over the bumper pod, rolling into the wing top. The lamp sits in its flat part.
    const NX = .652, NS = .518, NY = .25, NB = [.862, 1.762], noseP = v => {
      const P1 = [.972, 1.762 - NS * .110], Q = [1.022, 1.762 - NS * .160], P2 = [1.030, 1.612], P3 = [1.036, 1.498];
      if (v < .4) { const t = v / .4; return [lerp(NB[0], P1[0], t), lerp(NB[1], P1[1], t)]; }
      if (v < .75) { const t = (v - .4) / .35, a = (1 - t) * (1 - t), c = 2 * t * (1 - t), d = t * t; return [a * P1[0] + c * Q[0] + d * P2[0], a * P1[1] + c * Q[1] + d * P2[1]]; }
      const t = (v - .75) / .25; return [lerp(P2[0], P3[0], t), lerp(P2[1], P3[1], t)];
    };
    const nose = (() => {
      const cols = [[0, .06], [0, .012]]; for (let i = 1; i <= 5; i++) { const a = i / 5 * PI / 2; cols.push([.010 * (1 - Math.cos(a)) , .010 * (1 - Math.sin(a))]); } for (let i = 1; i <= 8; i++) cols.push([i / 9, 0, 1]);
      for (let i = 0; i <= 6; i++) { const a = i / 6 * PI / 2; cols.push([.018 * (1 - Math.sin(a)), .018 * (1 - Math.cos(a)), 2]); } cols.push([0, .05, 2], [0, .11, 2]);
      return surf((u, v) => {
        const c = cols[Math.round(u * (cols.length - 1))], [y, z] = noseP(v), e = .002, A = noseP(Math.max(0, v - e)), B2 = noseP(Math.min(1, v + e)), dy = B2[0] - A[0], dz = B2[1] - A[1], L = Math.hypot(dy, dz), ny = -dz / L, nz = dy / L;
        const xo = .802 + .040 * smooth(1.50, 1.65, z), x = c[2] === 1 ? lerp(NX + .010, xo - .018, c[0]) : c[2] === 2 ? xo - c[0] : NX + c[0], f = (x - NX) / (xo - NX), front = smooth(1.50, 1.66, z);
        return [x, y - ny * c[1] + lerp(.009, -.010, f) * (1 - front) - .006 * f * smooth(.4, .75, v) * front, z - nz * c[1] - NY * (x - NX) * front];
      }, cols.length - 1, 44);
    })();
    two('paint', nose);
    two('satin', rbox(.03, .075, .055, .008), hw(1.60) + .012, 1.065, 1.60); two('satin', rbox(.05, .028, .075, .008), hw(1.60) - .028, 1.10, 1.60);                       // bonnet catches
    one('satin', rbox(1.30, .020, .075, .008), 0, 1.219, .655); for (let i = 0; i < 24; i++) one('gloss', rbox(.022, .006, .05, .002), -.575 + i * .05, 1.231, .655);
    two('satin', cylZ(.010, .025, 10), .22, 1.238, .84); one('satin', cyl(.0035, .005, .10, 6), .52, 1.25, .80, -.2);

    // ---- Doors, rear quarters ----
    two('paint', slab(shape([[-.450, .505], [.588, .505], [.588, 1.248], [-.450, 1.248]], .03), .755, .802, .010, lower));
    const quarter = shape([[-.460, .505, .02], [-.460, 1.248, .012], [-1.819, 1.248, 0], [-1.819, .74, 0], ...arc(-1.225, .53, 139.2, 12.1)], 0);
    two('paint', slab(quarter, .755, .802, .010, lower, .05));
    two('gloss', rbox(.012, .075, .19, .010), .800, 1.045, -.325); two('alloy', rbox(.026, .036, .165, .012, 3), .814, 1.062, -.325); two('satin', rbox(.020, .022, .120, .008), .806, 1.026, -.318); two('chrome', cylX(.011, .012, 16), .803, 1.062, -.425);
    for (const y of [.70, .985]) { two('paint', side(shape([[.590, y - .036], [.590, y + .036], [.545, y + .036], [.462, y + .020], [.462, y - .020], [.545, y - .036]], .014), .800, .819, .005, 4)); two('paint', cyl(.0135, .0135, .082, 14), .817, y, .597); for (const z of [.548, .492]) two('gun', cylX(.0075, .006, 6), .821, y, z); }
    // red folding foot-peg bolted to the driver-side hinge
    { const s = shape([[-.038, 0], [.038, 0], [.038, .35], [-.038, .35]], .010); for (const y of [.180, .232, .284]) hole(s, rect(0, y + .019, .044, .038), .012); hole(s, rect(0, .022, .020, .012), .005); one('tow', crease(ext(s, .016, .003)).rotateY(-PI / 2), -.822, .655, .548); one('tow', rbox(.05, .03, .076, .006), -.815, .990, .548); one('tow', rbox(.050, .014, .076, .004), -.835, .660, .548); two('satin', rbox(.022, .33, .018, .004), .812, .83, .596); }

    // ---- Round wheel-arch flares ----
    const flF = shape([...arc(1.225, .632, 170, 82, 20), [1.60, .972, .05], [1.735, .905, .03], [1.750, .800, .01], [1.560, .800, .01], ...arc(1.225, .505, 52, 167)], 0);
    const flR = shape([...arc(-1.225, .632, 10, 146, 26), ...arc(-1.225, .505, 134, 13)], 0);
    const flare = (x, y, z) => { const t = (x - .74) / .18; return [x - .020 * smooth(.62, .5, y), y - .018 * t * t, z]; };
    two('flare', slab(flF, .74, .920, .026, (x, y, z) => { const k = smooth(1.42, 1.58, z), q = flare(x, y, z); return [lerp(q[0], .836 + (q[0] - .74) * .46, k), q[1], q[2] - .045 * smooth(1.60, 1.74, z)]; }, .06)); two('flare', slab(flR, .74, .920, .026, flare, .12));
    two('eInd', rbox(.016, .030, .075, .007), .916, .955, 1.335);

    // ---- Running boards ----
    two('satin', slab(shape([[.665, .50], [.63, .515], [.50, .462], [-.52, .462], [-.665, .515], [-.70, .50], [-.55, .405], [.52, .405]], .015), .70, .945, .012, (x, y, z) => [x - .05 * smooth(.45, .68, Math.abs(z)) * (x > .8 ? 1 : 0), y, z], .2));
    two('perf', quad([.80, .4645, -.50], [.93, .4645, -.50], [.93, .4645, .48], [.80, .4645, .48], [0, 1, 0], 1)); for (let i = 0; i < 46; i++) for (let k = 0; k < 4; k++) two('satin', new THREE.BoxGeometry(.012, .005, .010), .820 + k * .030, .4665, -.485 + (i + k % 2 * .5) * .021);

    // ---- Windscreen ----
    const wa = -.40, WL = .655, wsAt = g => { g.rotateX(wa); g.translate(0, 1.197, .628); return g; };
    one('paint', wsAt(crease(ext(hole(shape([[-.742, 0], [.742, 0], [.690, WL], [-.690, WL]], .03), [[-.690, .055], [.690, .055], [.642, WL - .055], [-.642, WL - .055]], .05), .045, .012, 8))));
    one('glass', wsAt(surf((u, v) => { const x = u * 2 - 1; return [x * lerp(.70, .652, v), lerp(.045, WL - .045, v), .026 + .016 * (1 - x * x)]; }, 16, 6)));
    { const ring = hole(shape([[-.692, .053], [.692, .053], [.644, WL - .053], [-.644, WL - .053]], .05), [[-.655, .10], [.655, .10], [.612, WL - .085], [-.612, WL - .085]], .05); one('gloss', wsAt(ext(ring, .004, .001, 6).translate(0, 0, .029))); }
    one('gloss', wsAt(rbox(.20, .055, .03, .01).translate(0, WL - .11, .005))); one('satin', wsAt(rbox(.26, .068, .04, .02).translate(0, WL - .16, -.09))); one('mirror', wsAt(rbox(.236, .050, .004, .002).translate(0, WL - .16, -.1115)));
    for (const s of [.34, -.12]) { one('satin', wsAt(rbox(.018, .46, .012, .004).rotateZ(1.22).translate(-s, .135, .060))); one('gloss', wsAt(rbox(.008, .50, .016, .002).rotateZ(1.26).translate(-s - .02, .15, .054))); one('satin', wsAt(rbox(.024, .15, .016, .005).rotateZ(.7).translate(-s + .16, .06, .062))); one('satin', wsAt(cylZ(.018, .05, 12).translate(-s + .21, .008, .045))); }
    one('chrome', cyl(.0015, .0015, .13, 5), 0, 1.60, .37); one('gun', new THREE.TorusGeometry(.022, .005, 6, 18), 0, 1.515, .37);                                             // hanging charm

    // ---- Door frames, hard top, glass ----
    const AP = y => .628 - (y - 1.197) * .423;                                                      // pillar line
    two('paint', slab(shape([[AP(1.25) - .052, 1.252], [AP(1.25), 1.252], [AP(1.735), 1.735], [AP(1.735) - .052, 1.735]], .004), .722, XB, .008, upper, .12));
    two('paint', slab(hole(shape([[-.450, 1.252], [AP(1.25) - .058, 1.252], [AP(1.735) - .058, 1.735], [-.450, 1.735]], .02), [[-.392, 1.292], [AP(1.29) - .118, 1.292], [AP(1.69) - .105, 1.690], [-.392, 1.690]], .035), .722, XB, .008, upper, .10));
    const pane = (pts, r, x) => deform(G.subdiv(flat(new THREE.ShapeGeometry(shape(pts, r), 8)).rotateY(-PI / 2).translate(x, 0, 0), .15), upper);
    two('glass', crease(pane([[-.40, 1.285], [AP(1.285) - .11, 1.285], [AP(1.70) - .10, 1.70], [-.40, 1.70]], .03, .745)));
    two('roof', slab(shape([[AP(1.80), 1.742], [AP(1.80), 1.851], [-.450, 1.851], [-.450, 1.742]], 0), .725, XB, .003, upper, .05));
    two('roof', slab(hole(shape([[-.462, 1.252], [-.462, 1.851], [-1.864, 1.851], [-1.864, 1.252]], 0), [[-.60, 1.335], [-.60, 1.675], [-1.575, 1.675], [-1.575, 1.335]], .07), .720, XB, .003, upper, .045));
    two('gloss', slab(hole(shape([[-.572, 1.307], [-.572, 1.703], [-1.603, 1.703], [-1.603, 1.307]], .09), [[-.625, 1.36], [-.625, 1.652], [-1.55, 1.652], [-1.55, 1.36]], .06), .750, XB + .005, .002, upper, .09));
    two('tint', crease(pane([[-.60, 1.33], [-1.58, 1.33], [-1.58, 1.68], [-.60, 1.68]], .07, .759)));
    const roofX = y => xs(y) - RT + .024;
    one('roof', surf((u, v) => { const a = u * 2 - 1, zz = lerp(.385, -1.79 + .0, v), e = smooth(-1.70, -1.79, zz), y = 1.798 + .022 * (1 - a * a) + .010 * Math.sin(v * 2.6) - .012 * smooth(.30, .385, zz); return [a * roofX(1.80), v > .96 ? lerp(y, 1.712, 1 - Math.sqrt(Math.max(0, 1 - e * e))) : y, zz]; }, 40, 90));
    one('roof', surf((u, v) => [(1 - 2 * u) * .60, lerp(1.725, 1.69, v), -1.789], 4, 1)); one('dark', surf((u, v) => [(u * 2 - 1) * .66, 1.775, lerp(.38, -1.74, v)], 1, 1, true));
    one('dark', rbox(1.30, .003, .008, .001), 0, 1.829, -.456); two('dark', rbox(.004, .05, .006, .001), .690, 1.77, -.456);
    // frameless rear glass with high-mount lamp and wiper
    one('roof', crease(ext(hole(shape([[-.640, 1.252], [.640, 1.252], [.592, 1.722], [-.592, 1.722]], .01), [[-.600, 1.285], [.600, 1.285], [.560, 1.700], [-.560, 1.700]], .04), .035, .006, 8)), 0, 0, -1.79);
    one('gloss', ext(hole(shape([[-.612, 1.272], [.612, 1.272], [.572, 1.712], [-.572, 1.712]], .05), [[-.565, 1.33], [.565, 1.33], [.530, 1.670], [-.530, 1.670]], .04), .008, .002, 8), 0, 0, -1.802);
    one('glass', surf((u, v) => [(1 - u * 2) * lerp(.60, .56, v), lerp(1.28, 1.705, v), -1.797], 2, 2)); one('satin', rbox(.20, .050, .05, .010), 0, 1.648, -1.752); one('eBrake', rbox(.165, .030, .012, .004), 0, 1.646, -1.780);
    one('satin', rbox(.40, .014, .018, .005), .02, 1.345, -1.815, 0, 0, .06); one('satin', cylZ(.024, .04, 14), .20, 1.325, -1.81); two('satin', rbox(.078, .098, .034, .010, 3), .365, 1.700, -1.812); two('gloss', rbox(.052, .058, .008, .006), .365, 1.690, -1.830);

    // ---- Tailgate, lamps, rear bumper ----
    one('dark', rbox(1.40, .5, .05, .01), 0, 1.0, -1.735);
    const rear = (x, y, z) => { const k = soft(y - 1.12, .0002); return [x, y, z + .27 * k]; };
    { let g = ext(shape([[-.600, .765], [.600, .765], [.600, 1.248], [-.600, 1.248]], .018), .045, .010); g.translate(0, 0, -1.800); one('paint', G.bend(crease(G.subdiv(G.slice(g, 1, CY), .12), .5), rear)); }
    { let g = ext(shape([[.608, .745], [.752, .745], [.752, 1.248], [.608, 1.248]], .008), .035, .006); g.translate(0, 0, -1.788); two('paint', G.bend(crease(G.subdiv(G.slice(g, 1, CY), .07), .5), (x, y, z) => [x + tumble(y) * smooth(.62, .75, x), y, rear(x, y, z)[2]])); }
    one('gloss', rbox(.15, .20, .012, .05, 3), .485, .965, -1.800); one('satin', rbox(.034, .19, .035, .012), .485, .975, -1.822); one('chrome', cylZ(.012, .012, 16), .54, .81, -1.803);
    const TX = .706, TY = .985, TZ = -1.815;
    two('gloss', rbox(.180, .275, .085, .022, 3), TX, TY, TZ + .012); two('lens', rbox(.012, .20, .05, .005), TX + .091, TY, TZ + .01);
    two('eTail', crease(ext(hole(shape([[-.080, -.128], [.080, -.128], [.080, .128], [-.080, .128]], .016), rect(0, 0, .098, .190), .014), .014, .003)), TX, TY, TZ - .042);
    two('chrome', rbox(.090, .072, .010, .004), TX, TY + .050, TZ - .034); for (let i = 0; i < 6; i++) two('silver', rbox(.008, .058, .006, .002), TX - .034 + i * .0136, TY + .050, TZ - .041); two('lens', rbox(.094, .186, .006, .003), TX, TY, TZ - .046); two('eIr', rbox(.084, .064, .004, .001), TX, TY + .050, TZ - .0395); two('eRev', rbox(.090, .084, .010, .004), TX, TY - .046, TZ - .034); two('gloss', rbox(.092, .020, .012, .003), TX, TY + .006, TZ - .036);
    for (const [x, y, r] of [[-1, 1, -.62], [1, 1, .62], [-1, -1, .62], [1, -1, -.62]]) for (const o of [0, 1]) two('gloss', rbox(.036, .006, .012, .002), TX + x * (o ? .067 : .052), TY + y * (o ? .092 : .112), TZ - .043, 0, 0, r * (o ? .9 : 1.5));
    two('redlens', ext(hole(shape(rect(0, 0, .166, .262), .012), rect(0, 0, .096, .188), .014), .010, .002), TX, TY, TZ - .051);
    { const pl = shape([[-.905, -1.665], [-.920, -1.80], [-.870, -1.930], [-.640, -1.975], [.640, -1.975], [.870, -1.930], [.920, -1.80], [.905, -1.665], [.78, -1.665], [.78, -1.76], [-.78, -1.76], [-.78, -1.665]], .045); let g = ext(pl, .285, .024, 6); g.rotateX(PI / 2); g.translate(0, .770, 0); one('roof', crease(deform(G.subdiv(g, .09), (x, y, z) => { const k = smooth(.60, .485, y); return [x * (1 - .05 * k), y, z + .055 * k * smooth(-1.7, -1.9, z)]; }), .5)); }
    one('satin', rbox(1.16, .030, .10, .008), 0, .766, -1.90); one('gloss', rbox(.60, .150, .03, .015), 0, .584, -1.968); two('gloss', rbox(.150, .070, .02, .012), .700, .615, -1.958, 0, .12); two('redlens', rbox(.110, .034, .02, .005), .700, .615, -1.966, 0, .12); two('satin', cylZ(.012, .01, 14), .42, .66, -1.978); one('gun', rbox(.09, .07, .10, .01), 0, .45, -1.86);
    one('gun', rbox(.30, .34, .10, .03), .03, 1.06, -1.845); one('gun', cylZ(.075, .16), .03, 1.085, -1.91);

    // ---- Factory grille: seven upright slots in a body-colour surround, round headlamps ----
    const LX = .505, LY = .945, face = shape([[-.630, .664], [.630, .664], [.658, .98, .06], [.615, 1.078, .06], [.40, 1.098, .10], [-.40, 1.098, .10], [-.615, 1.078, .06], [-.658, .98, .06]], .04);
    for (const s of [-1, 1]) { const h = new THREE.Path(); h.absarc(s * LX, LY, .127, 0, 2 * PI, true); face.holes.push(h); }
    const GR = [[-.292, .690], [.292, .690], [.316, 1.014], [-.316, 1.014]]; hole(face, GR, .045);
    const bow = (x, y, z) => [x, y, z - .060 * Math.pow(Math.abs(x) / .65, 3) - .05 * (y - .775)];
    one('paint', crease(deform(G.subdiv(ext(face, .045, .012, 16).translate(0, 0, 1.752), .06), bow), .5));
    one('gloss', crease(deform(ext(hole(shape(GR.map(([x, y]) => [x * 1.015, .852 + (y - .852) * 1.02]), .046), GR.map(([x, y]) => [x * .885, .852 + (y - .852) * .87]), .030), .040, .005, 8).translate(0, 0, 1.750), bow), .5));
    one('dark', rbox(.70, .42, .02, .005), 0, .865, 1.722); two('paint', rbox(.012, .40, .22, .004), .644, .858, 1.612);
    for (let r = 0; r < 16; r++) one('gun', rbox(.57, .005, .010, .002), 0, .708 + r * .0195, 1.742); for (let c = 0; c < 28; c++) one('gun', rbox(.004, .31, .008, .001), -.27 + c * .02, .852, 1.739);
    for (let c = 0; c < 6; c++) { const x = (c - 2.5) * .0815; one('beam', crease(deform(G.slice(rbox(.017, .296, .044, .006, 2).translate(x, .852, 1.776), 1, [.775, .845, .915]), (X, y, z) => bow(X + (y - .852) * x * .16, y, z + .012 * (1 - Math.abs(y - .845) / .15))), .7)); }
    const LZ = 1.698;
    two('paint', deform(lathe([[.1300, .070], [.1275, .066], [.122, .052], [.115, .004], [.100, 0]], 64).rotateX(PI / 2).translate(LX, LY, LZ - .002), (x, y, z) => { const b0 = LZ - .002, t = (z - b0) / .070; return [x, y, b0 + t * (bow(x, y, 1.800)[2] - b0)]; }));
    two('chrome', new THREE.TorusGeometry(.110, .007, 12, 56), LX, LY, LZ + .006); two('chrome', lathe([[.108, .092], [.100, .060], [.088, .034], [.076, .022]], 56).rotateX(PI / 2), LX, LY, LZ - .092);
    two('gloss', new THREE.TorusGeometry(.075, .005, 10, 48), LX, LY, LZ - .062); two('silver', lathe([[.073, .034], [.060, .016], [.040, .005], [.010, 0]], 48).rotateX(PI / 2), LX, LY, LZ - .096);
    two('eHead', new THREE.SphereGeometry(.030, 24, 16).scale(1, 1, .55), LX, LY, LZ - .070); two('eHead', new THREE.TorusGeometry(.066, .0035, 8, 48), LX, LY, LZ - .062);
    two('lens', lathe([[.108, 0], [.096, .012], [.06, .024], [0, .029]], 40).rotateX(PI / 2), LX, LY, LZ - .006);
    // Wing lamps: level chrome-rimmed units flush in the wing nose, DRL row along the top, amber bulb low and outboard
    { const cx = .750, cy = .919, on = (g, x = 0, y = 0, z = 0) => { g.translate(x, y, z); g.rotateX(-Math.atan(NS * Math.cos(Math.atan(NY)))); g.rotateY(Math.atan(NY)); g.translate(cx, cy, NB[1] - NS * (cy - NB[0]) - NY * (cx - NX)); return g; };
      two('chrome', on(crease(ext(hole(shape(rect(0, 0, .150, .098), .016), rect(0, 0, .132, .080), .010), .009, .003, 6), .5), 0, 0, -.001));
      two('silver', on(rbox(.136, .084, .004, .001), 0, 0, .001)); for (let k = 0; k < 15; k++) two('chrome', on(rbox(.0055, .050, .004, .0015), -.056 + k * .008, -.012, .003));
      for (let k = 0; k < 6; k++) two('eDrl', on(rbox(.0185, .012, .004, .002), -.0525 + k * .021, .027, .004));
      two('eInd', on(new THREE.SphereGeometry(.013, 18, 12).scale(1.25, 1, .45), .040, -.014, .005)); two('lens', on(rbox(.134, .082, .003, .001), 0, 0, .0105)); }

    // ---- Factory front bumper: grey centre beam, black corner pods with round fog lamps, lower vents ----
    const plan = (pts, top, ht, bv, r, f, ys) => { let g = ext(shape(pts, r), ht, bv, 6); g.rotateX(PI / 2); g.translate(0, top, 0); return crease(deform(G.subdiv(G.slice(g, 1, ys), .09), f), .45); };
    const tuck = y => smooth(.545, .490, y);
    one('beam', plan([[-.515, 1.780], [-.515, 1.972], [-.285, 2.030], [.285, 2.030], [.515, 1.972], [.515, 1.780]], .708, .222, .012, .010, (x, y, z) => [x * (1 - .10 * tuck(y)), y, z - (z > 1.85 ? .070 * tuck(y) : 0)], [.545, .53, .515, .50]));
    two('satin', plan([[.518, 1.760], [.518, 1.962], [.700, 1.915], [.868, 1.815], [.932, 1.690], [.932, 1.585], [.80, 1.585], [.80, 1.700]], .722, .250, .020, .025, (x, y, z) => { const k = smooth(.60, .47, y); return [x - .055 * k * smooth(.6, .9, x), y, z - .095 * k]; }, [.60, .57, .54, .51]));
    two('satin', plan([[.640, 1.640], [.640, 1.872], [.835, 1.800], [.922, 1.690], [.922, 1.590], [.80, 1.590]], .868, .165, .014, .020, (x, y, z) => [x - .06 * (y - .71), y, z - .36 * (y - .71)], [.76, .81]));
    two('beam', crease(deform(G.subdiv(rbox(.175, .125, .17, .016, 3), .06), (x, y, z) => { const t = y + .0625; return [x * (1 - 1.5 * t), y, z - (z > 0 ? .55 * t : 0)]; }), .5), .455, .764, 1.845);
    two('beam', crease(deform(ext(shape([[.385, .698], [.250, .698, .002], [.290, .714, .03], [.330, .738, .03], [.356, .776, .03], [.372, .826, .004], [.392, .826, .004]], .004), .165, .004, 8).translate(0, 0, 1.762), (x, y, z) => [x, y, z - (z > 1.85 ? .55 * (y - .698) : 0)]), .7));
    one('satin', crease(ext(shape([[-.300, 0, .02], [-.235, .125, .05], [.235, .125, .05], [.300, 0, .02]], .03), .012, .003, 8).rotateX(-PI / 2).translate(0, .709, 1.985), .5));
    { const yaw = .253, at = (g, x, y, z) => { g.translate(x, y, z); g.rotateY(yaw); g.translate(.612, .605, 1.936); return g; };
      two('dark', at(cylZ(.064, .012, 36), 0, 0, 0)); two('satin', at(new THREE.TorusGeometry(.066, .010, 10, 40), 0, 0, .004)); two('gun', at(cylZ(.045, .022, 32), 0, 0, .002));
      two('chrome', at(lathe([[.040, .012], [.030, .004], [.008, 0]], 28).rotateX(PI / 2), 0, 0, .014)); two('eFog', at(new THREE.SphereGeometry(.014, 14, 10), 0, 0, .020)); two('lens', at(cylZ(.042, .005, 28), 0, 0, .029)); }
    { const lean = g => { g.rotateX(.42); g.translate(0, .452, 1.925); return g; }, V = [[-.405, .060], [.405, .060], [.320, -.075], [-.320, -.075]];
      one('satin', lean(crease(ext(hole(shape(V, .015), V.map(([x, y]) => [x * .90, y * .74]), .012), .05, .008), .5).translate(0, 0, -.03))); one('dark', lean(rbox(.70, .150, .01, .003).translate(0, -.012, -.028)));
      for (let k = 0; k < 7; k++) one('roof', lean(rbox(.026, .140, .035, .006).rotateZ(.72).translate((k - 3) * .092, -.007, -.004))); }
    one('dark', rbox(.60, .012, .26, .005), 0, .392, 1.735, .12); two('gun', new THREE.TorusGeometry(.026, .009, 10, 22).rotateY(PI / 2), .40, .435, 1.86);
    one('gloss', rbox(.512, .132, .012, .005), 0, .614, 2.032);

    // ---- Mirrors ----
    two('satin', tube([[.930, 1.300, .487], [.890, 1.245, .497], [.835, 1.205, .512], [.780, 1.180, .525]], .031, 14, 16)); two('satin', rbox(.185, .225, .115, .045, 4), .940, 1.375, .485); two('gloss', rbox(.150, .10, .012, .010), .940, 1.425, .541); two('mirror', rbox(.150, .185, .006, .003), .940, 1.378, .425);
    one('dark', rbox(1.40, .62, .03, .005), 0, .90, .585); one('dash', surf((u, v) => [(u * 2 - 1) * .70, lerp(1.185, 1.255, v), lerp(.36, .625, v)], 1, 2, true)); two('satin', rbox(.03, .10, .30, .008), .715, 1.21, .48);
    // Roof line: level over the hard top, then falling to the windscreen header.
    const cl01 = x => Math.max(0, Math.min(1, x)), roofFall = z => .008 * cl01((z + 1.75) / 1.3) + .050 * cl01((z + .45) / .85), roofK = y => cl01((y - 1.25) / .60), roofY = (y, z) => y - roofFall(z) * roofK(y);
    b.done(car); car.traverse(o => { if (!o.isMesh) return; const p = o.geometry.attributes.position, n = o.geometry.attributes.normal; for (let i = 0; i < p.count; i++) { const y = p.getY(i), z = p.getZ(i), k = roofK(y); if (!k) continue; const dd = (z > -1.75 && z < -.45 ? .0062 : 0) + (z > -.45 && z < .40 ? .0588 : 0); p.setY(i, y - roofFall(z) * k); const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i) + ny * dd * k, L = Math.hypot(nx, ny, nz) || 1; n.setXYZ(i, nx / L, ny / L, nz / L); } });

    // ---- Interior (right-hand drive), its own group so it sits at the right height ----
    const cabin = new THREE.Group(); cabin.position.y = .065; car.add(cabin);
    { const c = mk(), IN = { chrome: 'cchr', silver: 'cslv', beam: 'cslv' }, TX = { fab: 20, carb: 70 };
      const prep = (m, g) => { const s = TX[m]; if (s) { const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) * s, (Math.abs(n.getY(i)) > .6 ? p.getZ(i) : p.getY(i)) * s); } return g; };
      const C = (m, g, x = 0, y = 0, z = 0, a, b2, d) => c.one(IN[m] || m, prep(m, g), x, y - .065, z, a, b2, d), D = (m, g, x = 0, y = 0, z = 0, a, b2, d) => c.two(IN[m] || m, prep(m, g), x, y - .065, z, a, b2, d);
      const run = (p, w, r = .02) => { const g = ext(shape(p, r), w, .006, 8); g.rotateY(-PI / 2); g.translate(w / 2, 0, 0); return crease(g, .6); };            // (z,y) section run across the car
      const vent = (x, y, z, r) => { C('gloss', new THREE.TorusGeometry(r, r * .24, 14, 48).scale(1, 1, 1.3), x, y, z); C('chrome', new THREE.TorusGeometry(r * .80, r * .065, 10, 48), x, y, z - r * .24); C('dark', cylZ(r * .86, .012, 32), x, y, z + .010);
        for (let k = -2; k <= 2; k++) C('satin', rbox(2 * r * .76 * Math.sqrt(1 - k * k / 7.5), .0035, .014, .001), x, y + k * r * .29, z - .004); C('satin', rbox(.004, r * 1.45, .010, .001), x, y, z + .001); C('gloss', cylZ(r * .17, .016, 20), x, y, z - .012); };
      // dashboard section, full width
      C('dash', run([[.60, 1.215], [.38, 1.205, .03], [.285, 1.180, .04], [.258, 1.110, .03], [.268, 1.035, .02], [.300, 1.018, .01], [.292, .960, .02], [.312, .820, .03], [.380, .765, .03], [.60, .765]], 1.40), 0, 0);
      D('dash', rbox(.13, .17, .06, .030, 4), .640, 1.115, .285); for (const x of [-.655, .655]) vent(x, 1.118, .250, .050);
      // passenger side: recess and grab bar, plaque, glovebox, speaker
      C('dark', rbox(.330, .060, .030, .010), .400, 1.105, .262); C('dash', rbox(.310, .036, .050, .016, 4), .400, 1.072, .240); C('silver', rbox(.120, .046, .005, .003), .560, .988, .286); for (const s of [-1, 1]) for (const u of [-1, 1]) C('gun', cylZ(.0032, .004, 8), .560 + s * .053, .988 + u * .017, .282);
      C('dash', rbox(.330, .105, .022, .012, 3), .325, .890, .296); C('gloss', rbox(.095, .028, .006, .005), .325, .905, .284); C('dash', rbox(.080, .018, .010, .005), .325, .909, .280); D('perf', rbox(.130, .100, .008, .004), .585, .885, .296);
      C('dash', rbox(.250, .110, .022, .012, 3), -.400, .885, .296); C('satin', rbox(.090, .040, .010, .005), -.610, .985, .284); for (let k = 0; k < 3; k++) C('gloss', rbox(.024, .028, .006, .003), -.582 - k * .028, .985, .278);
      // screen pod
      C('dash', rbox(.350, .210, .130, .036, 5), 0, 1.140, .262); C('satin', rbox(.286, .168, .010, .016, 3), 0, 1.140, .197); C('dash', rbox(.272, .154, .008, .012, 3), 0, 1.140, .1935); C('gloss', rbox(.172, .104, .006, .003), 0, 1.158, .1895);
      C('satin', rbox(.250, .026, .006, .008, 3), 0, 1.083, .189); for (const x of [-.106, -.072, -.038, .038, .072, .106]) C('silver', rbox(.0022, .018, .003, .001), x, 1.083, .1855); C('gloss', cylZ(.0145, .016, 28), 0, 1.083, .184); C('silver', new THREE.TorusGeometry(.0150, .0018, 8, 32), 0, 1.083, .1775);
      // carbon-look panel and centre vents
      C('dash', rbox(.330, .150, .060, .030, 4), 0, .966, .268); C('carb', rbox(.270, .098, .030, .016, 3), 0, .966, .236); C('satin', rbox(.046, .034, .003, .001), 0, .972, .2205); for (const x of [-.100, .100]) vent(x, .966, .212, .051);
      // climate controls, switch row, sockets, phone tray
      C('dash', run([[.300, .905], [.226, .905, .012], [.206, .840, .012], [.200, .760, .010], [.300, .755]], .240, .01), 0, 0); C('gloss', rbox(.150, .042, .005, .003), 0, .868, .2115, .29); for (let r = 0; r < 2; r++) for (let k = 0; k < 5; k++) C('satin', rbox(.0275, .0175, .005, .002), (k - 2) * .0292, .8775 - r * .0190, .2115 - r * .0055 - .001, .29);
      for (const x of [-.092, .092]) { C('gloss', cylZ(.0215, .010, 32), x, .868, .210); C('silver', new THREE.TorusGeometry(.0205, .0020, 8, 36), x, .868, .2035); C('satin', cylZ(.0165, .018, 28), x, .868, .200); C('silver', rbox(.002, .012, .002, .0008), x, .876, .1905); }
      C('tow', new THREE.TorusGeometry(.0125, .0016, 6, 20, 2.2), .092, .868, .1905, 0, 0, 2.0); C('eCab', new THREE.TorusGeometry(.0125, .0016, 6, 20, 2.2), .092, .868, .1905, 0, 0, -1.1);
      for (let k = 0; k < 7; k++) C('satin', rbox(.0275, .023, .018, .004, 3), (k - 3) * .0295, .820, .200); C('tow', cylZ(.0070, .002, 3), .0295, .820, .1905, 0, 0, PI);
      C('satin', rbox(.180, .028, .010, .004), 0, .786, .202); for (const x of [.020, .066]) { C('silver', rbox(.022, .010, .004, .001), x, .787, .1965); C('dark', rbox(.017, .005, .004, .001), x, .787, .1955); } C('gloss', cylZ(.0060, .004, 14), .043, .787, .1965); C('gloss', cylZ(.0125, .008, 20), -.055, .787, .196);
      C('dark', rbox(.215, .008, .150, .004), 0, .752, .235); C('dark', rbox(.230, .110, .010, .003), 0, .705, .300);
      // brushed console rails, sweeping from the vents to the floor console
      D('beam', run([[.262, .918, .006], [.196, .918, .016], [.186, .868, .03], [.166, .780, .05], [.118, .690, .04], [.088, .650, .01], [.140, .650, .01], [.178, .715, .05], [.216, .800, .05], [.250, .870, .02]], .026, .01), .134, 0);
      // floor console: gaiter wells in a chrome frame, switches, cup holder, handbrake
      C('dash', rbox(.285, .220, .300, .030, 4), 0, .672, .045); C('dash', rbox(.225, .200, .520, .025, 4), 0, .668, -.345);
      C('satin', rbox(.246, .010, .232, .004), 0, .7835, .050); { const pl = hole(shape(rect(0, 0, .244, .230), .032), rect(0, 0, .231, .217), .027); C('chrome', crease(ext(pl, .007, .002, 8).rotateX(-PI / 2), .5), 0, .785, .050); }
      for (const [x, w, r] of [[-.048, .128, .022], [.076, .070, .028]]) { C('dash', crease(ext(hole(shape(rect(0, 0, w, .200), r), rect(0, 0, w - .014, .186), r - .006), .009, .003, 8).rotateX(-PI / 2), .6), x, .786, .050); C('dark', rbox(w - .010, .003, .190, .001), x, .7885, .050); }
      C('satin', rbox(.082, .006, .150, .003), .030, .7695, -.165); for (const x of [.014, .044]) { C('gloss', rbox(.026, .008, .036, .003), x, .774, -.128); C('silver', rbox(.010, .001, .002, .0004), x, .7785, -.134); } for (let k = 0; k < 7; k++) C('dark', rbox(.0045, .002, .038, .0005), .009 + k * .0068, .7730, -.196);
      C('dark', cyl(.040, .036, .010, 32), .026, .766, -.315); C('chrome', new THREE.TorusGeometry(.042, .0032, 8, 40).rotateX(PI / 2), .026, .770, -.315); C('dark', rbox(.034, .004, .340, .002), -.072, .769, -.270);
      C('satin', tube([[-.072, .775, -.420], [-.072, .800, -.330], [-.072, .822, -.200], [-.072, .832, -.130]], .0145, 14, 20)); C('silver', cylZ(.0075, .020, 16), -.072, .834, -.110, .08); C('seat', rbox(.215, .060, .170, .022, 4), 0, .790, -.520);
      // binnacle: hooded, deeper at the top
      { let g = ext(hole(shape([[-.212, 1.050], [.212, 1.050], [.218, 1.190], [.168, 1.282], [-.168, 1.282], [-.218, 1.190]], .055), [[-.182, 1.076], [.182, 1.076], [.187, 1.185], [.148, 1.256], [-.148, 1.256], [-.187, 1.185]], .045), .115, .008, 12); g.translate(-.37, 0, .165); g = deform(g, (x, y, z) => [x, y, z < .2 ? z - .08 * (y - 1.10) : z]); C('dash', crease(g, .5)); } C('gloss', rbox(.366, .150, .008, .004), -.37, 1.145, .256);
      // rubber mats
      D('rubber', rbox(.44, .012, .56, .005), .390, .690, .160); for (let k = 0; k < 9; k++) for (const s of [-1, 1]) D('rubber', rbox(.060, .006, .012, .002), .390 + s * .09, .698, -.06 + k * .055);
      // door cards: metal trim strip, armrest, pull recess, speaker
      D('dash', rbox(.024, .340, .960, .012), .692, 1.020, .075); D('beam', rbox(.010, .030, .440, .005, 3), .677, 1.130, -.020); D('gun', rbox(.010, .034, .110, .005), .677, 1.128, .330); D('dash', rbox(.060, .050, .420, .020, 4), .665, .990, -.060); D('dark', rbox(.012, .036, .150, .006), .634, 1.000, .000); D('perf', rbox(.008, .110, .150, .004), .680, .890, .330);
      // seats: leather bolsters with contrast stitching, woven centres, sculpted head restraints
      const stitch = p => tube(p, .0009, 4, 18);
      for (const x of [-.37, .37]) {
        C('seat', rbox(.500, .130, .500, .050, 4), x, .845, -.160, -.10); C('fab', rbox(.330, .040, .470, .018, 3), x, .905, -.160, -.10); C('dark', rbox(.330, .003, .004, .001), x, .926, -.190, -.10);
        for (const s of [-1, 1]) { C('seat', rbox(.095, .130, .480, .042, 4), x + s * .212, .880, -.160, -.10); C('silver', stitch([[x + s * .190, .957, .055], [x + s * .188, .944, -.070], [x + s * .188, .930, -.200], [x + s * .190, .906, -.370]]));
          C('seat', rbox(.090, .500, .140, .042, 4), x + s * .200, 1.175, -.430, -.22); C('chrome', cyl(.006, .006, .10, 8), x + s * .055, 1.470, -.530, -.2); }
        C('seat', rbox(.440, .600, .120, .050, 4), x, 1.165, -.470, -.22); C('fab', rbox(.300, .480, .030, .014, 3), x, 1.165, -.408, -.22);
        { const hr = ext(shape([[-.135, 0], [.135, 0], [.150, .080], [.110, .190], [-.110, .190], [-.150, .080]], .035), .095, .026, 8); C('seat', crease(hr.translate(0, -.095, -.047), .8), x, 1.560, -.560, -.2); }
        C('chassis', rbox(.40, .09, .42, .02), x, .745, -.16); C('satin', rbox(.030, .090, .400, .014, 3), x + Math.sign(x) * .255, .800, -.180);
        C('seat', rbox(.460, .520, .110, .045, 4), x * .68, 1.145, -1.340, -.2); C('fab', rbox(.300, .420, .030, .014, 3), x * .68, 1.150, -1.284, -.2); C('fab', rbox(.310, .030, .360, .012, 3), x * .68, .957, -1.100);
        { const hr = ext(shape([[-.110, 0], [.110, 0], [.122, .070], [.090, .155], [-.090, .155], [-.122, .070]], .03), .085, .024, 8); C('seat', crease(hr.translate(0, -.078, -.042), .8), x * .68, 1.475, -1.420, -.2); }
      }
      C('seat', rbox(.98, .14, .42, .05, 4), 0, .885, -1.10); C('dark', rbox(1.36, .03, 2.0, .005), 0, .665, -.55);
      // overhead bar: roll cage, speakers, lamp
      D('cage', tube([[.655, .665, -.60], [.660, 1.215, -.60], [.635, 1.645, -.60], [.56, 1.735, -.60], [0, 1.745, -.60]], .024, 10, 40)); C('dash', rbox(1.02, .036, .150, .014, 3), 0, 1.752, -.480); D('perf', rbox(.105, .006, .105, .003), .400, 1.7325, -.480); D('perf', rbox(.062, .006, .062, .003), .130, 1.7325, -.480); C('lens', rbox(.085, .010, .032, .004), 0, 1.731, -.480);
      c.done(cabin);
    }
    // Gear and transfer levers: gaiter, collar and a leather knob with a chrome-rimmed gloss cap tilted to the driver.
    // They lean by shearing, so the gaiter's base stays in its well while the knob moves through the gate.
    const TILT = .42, stick = (a0, b0, ht, k, H, r1) => {
      const g = mk(), P = (r, t, q) => { const c = Math.cos(t), s = Math.sin(t); return [r * c * (1 + .14 * s * q), r * s * 1.06]; }, TAU = 2 * PI, y0 = ht + .017 * k;
      g.one('seat', crease(surf((u, v) => { const t = u * TAU, c = Math.cos(t), s = Math.sin(t), q = Math.pow(1 - v, 1.45), e = .45 + .55 * v, f = 1 + .07 * Math.sin(v * PI) * Math.cos(4 * t), R = .0125 * k; return [Math.sign(c) * Math.pow(Math.abs(c), e) * (a0 * q + R * (1 - q)) * f, ht * v + .006 * Math.sin(v * PI), Math.sign(s) * Math.pow(Math.abs(s), e) * (b0 * q + R * (1 - q)) * f]; }, 56, 16, true), 1.2));
      g.one('gloss', lathe([[.0100, -.006], [.0150, -.001], [.0168, .006], [.0150, .013], [.0115, .017]], 32).scale(k, k, k), 0, ht, 0); g.one('cchr', new THREE.TorusGeometry(.0150 * k, .0016 * k, 8, 40).rotateX(PI / 2), 0, y0, 0);
      const top = r => (u, v) => { const [x, z] = P(r * v, u * TAU, 1); return [x, y0 + H + z * TILT + .003 * (1 - v * v), z]; };
      g.one('seat', crease(surf((u, v) => { const r = lerp(.0145 * k, r1, smooth(0, 1, v) * .6 + v * .4), [x, z] = P(r, u * TAU, v); return [x, y0 + H * v + z * TILT * v * v, z]; }, 48, 12, true), 1.2));
      g.one('cchr', crease(surf((u, v) => { const f = v * TAU, [x, z] = P(r1 - .0004 + .0017 * Math.cos(f), u * TAU, 1); return [x, y0 + H + z * TILT + .0017 * Math.sin(f), z]; }, 56, 8, true), 1.2)); g.one('gloss', crease(surf(top(r1 * .965), 48, 8), 1.2));
      const o = g.done(new THREE.Group()); o.matrixAutoUpdate = false; o.top = y0 + H + .0034; cabin.add(o); return o;
    }, lean = (o, x, y, z, a, f) => o.matrix.set(1, a, 0, x, 0, 1, 0, y, 0, f, 1, z, 0, 0, 0, 1);
    const gearL = stick(.055, .090, .086, 1, .070, .0255), lever = stick(.027, .088, .062, .74, .046, .0185), pedal = (x, w, ht) => { const g = mk(); g.one('gun', rbox(.012, .150, .010, .003), 0, -.070, .006); g.one('rubber', rbox(w, ht, .014, .005, 3), 0, -.135, -.006); for (let q = -1; q < 2; q++) g.one('gun', rbox(w * .8, .004, .003, .001), 0, -.135 + q * ht * .28, -.0135); const o = g.done(new THREE.Group()); o.position.set(x, .800, .420); cabin.add(o); return o; };
    const peds = [pedal(-.262, .056, .050), pedal(-.362, .056, .050), pedal(-.470, .044, .086)], lv = { t: 0, x: 0, z: 0 };
    /* s: { mode 0..2, gear -1..6 (0 = neutral), clutch, brake, gas }: R sits left of 1 and forward, as on the real knob */
    T.controls = (s, dt = 1) => {
      const go = (a, b, r) => a + Math.max(-r * dt, Math.min(r * dt, b - a)), g = s.gear, gx = g < 0 ? .21 : g ? [.07, 0, -.07][(g - 1) >> 1] : lv.x, gz = !g ? 0 : g < 0 || g % 2 ? .13 : -.13;
      lv.t = go(lv.t, [.20, .06, -.22][s.mode] ?? 0, .9); if (Math.abs(lv.x - gx) > .004) { if (Math.abs(lv.z) > .01) lv.z = go(lv.z, 0, 1.3); else lv.x = go(lv.x, gx, 1.3); } else lv.z = go(lv.z, gz, 1.3);
      lean(gearL, -.048, .7225, .050, lv.x, lv.z); lean(lever, .076, .7225, .050, 0, lv.t); [s.clutch, s.brake, s.gas].forEach((v, i) => { peds[i].rotation.x = -.30 * Math.min(1, v || 0) - .12; });
    }; T.controls({ mode: 1, gear: 1 });

    // ---- Prayer flags across the rear glass ----
    { const cols = ['#1f3f9e', '#e9ece6', '#c3221f', '#1d7a3c', '#e2a51c'], ft = G.canvasTex(640, 160, (g, w, h) => cols.forEach((c, i) => { const x = i * 128; g.fillStyle = c; g.fillRect(x, 0, 128, h); g.strokeStyle = i === 1 ? '#2f8f63' : 'rgba(255,250,225,.85)'; g.lineWidth = 5; g.strokeRect(x + 11, 13, 106, h - 26); for (let r = 0; r < 5; r++) { g.lineWidth = 6; g.setLineDash([14, 5, 8, 6]); g.beginPath(); g.moveTo(x + 27, 42 + r * 19); g.lineTo(x + 101, 42 + r * 19); g.stroke(); } g.setLineDash([]); }));
      const l = [], sag = t => 1.665 - .13 * 4 * t * (1 - t), n = 11; for (let i = 0; i < n; i++) { const t = (i + .5) / n, x = lerp(.53, -.53, t), g = new THREE.PlaneGeometry(.088, .105), u = g.attributes.uv; for (let k = 0; k < 4; k++) u.setX(k, (i % 5 + u.getX(k)) / 5); g.rotateY(PI + (i % 2 ? .12 : -.1)); g.rotateZ((t - .5) * -.75); g.translate(x, sag(t) - .055, -1.745); l.push(flat(g)); }
      T.flags = new THREE.Group(); car.add(T.flags); T.flags.add(new THREE.Mesh(merge(l), G.patch(new THREE.MeshStandardMaterial({ map: ft, side: THREE.DoubleSide, roughness: .85 }), { key: 'plain' })), new THREE.Mesh(tube([...Array(9)].map((_, i) => [lerp(.55, -.55, i / 8), sag(i / 8), -1.745]), .003, 5), std.gun)); }

    // ---- Badges, plates, screens ----
    const dec = (t, w, h, x, y, z, ry, metal, to = car, rx = 0) => { const m = G.patch(new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: .28, metalness: metal ? .75 : 0, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }), { key: 'plain' }), q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.position.set(x, y, z); q.rotation.set(rx, ry, 0, 'YXZ'); q.renderOrder = 1; to.add(q); return m; };
    const FN = '"Saira Stencil One","Saira","Arial Black",sans-serif';
    // THAR lettering: slab-serif stencil letters drawn as shapes, between two rules
    const word = g => {
      const R = (x, y, a, b) => g.fillRect(x, y, a, b), P = (...p) => { g.beginPath(); for (let k = 0; k < p.length; k += 2) g.lineTo(p[k], p[k + 1]); g.fill(); };
      const t = 92, b = 196, H = b - t;
      R(168, t, 118, 24); R(168, t, 16, 44); R(270, t, 16, 44); R(212, t + 30, 30, H - 30); R(196, b - 18, 62, 18);                               // T
      for (const x of [300, 364]) { R(x + 8, t, 28, H); R(x, t, 44, 17); R(x, b - 17, 44, 17); } R(342, t + 42, 24, 20);                          // H
      P(446, t, 482, t, 460, b - 16, 430, b - 16); P(474, t + 14, 490, t, 522, b - 16, 490, b - 16); R(418, b - 17, 48, 17); R(484, b - 17, 48, 17); R(462, t + 60, 26, 16);   // A
      R(548, t, 28, H); R(540, t, 44, 17); R(540, b - 17, 46, 17); R(582, t, 26, 18); R(582, t + 44, 24, 17); P(600, t, 616, t + 6, 624, t + 22, 624, t + 40, 616, t + 55, 600, t + 61, 600, t + 44, 600, t + 18); P(584, t + 66, 606, t + 60, 630, b - 17, 646, b - 17, 646, b, 610, b); // R
      R(300, 66, 324, 10); R(168, 212, 420, 10);
    };
    // Indian high-security registration plate, 500 x 120 mm: hologram and blue IND at the left, black embossed characters with INDIA film
    const REG = '24 BH 4122 N', np = G.canvasTex(2000, 480, (g, w, h) => {
      g.fillStyle = '#eceeed'; g.fillRect(0, 0, w, h); g.strokeStyle = '#17181a'; g.lineWidth = 9; g.beginPath(); g.roundRect(15, 15, w - 30, h - 30, 34); g.stroke(); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.save(); g.beginPath(); g.rect(24, 24, w - 48, h - 48); g.clip(); g.translate(w / 2, h / 2); g.rotate(-PI / 4); g.fillStyle = 'rgba(120,130,140,.13)'; g.font = '700 30px "Saira",Arial'; for (let y = -1100; y < 1100; y += 82) for (let x = -1100; x < 1100; x += 150) g.fillText('INDIA', x + (y / 82 & 1) * 75, y); g.restore();
      const hg = g.createLinearGradient(62, 62, 146, 146); hg.addColorStop(0, '#dfe6ea'); hg.addColorStop(.35, '#9fb4c2'); hg.addColorStop(.6, '#e9eef0'); hg.addColorStop(1, '#8c9aa6'); g.fillStyle = hg; g.fillRect(62, 60, 84, 84); g.strokeStyle = '#44586a'; g.lineWidth = 4; g.beginPath(); g.arc(104, 102, 32, 0, 7); g.stroke(); g.lineWidth = 2; for (let k = 0; k < 24; k++) { g.beginPath(); g.moveTo(104, 102); g.lineTo(104 + Math.cos(k * PI / 12) * 31, 102 + Math.sin(k * PI / 12) * 31); g.stroke(); }
      g.fillStyle = '#1d4fa8'; g.font = '800 62px "Saira",Arial'; g.fillText('IND', 106, 250); g.fillStyle = 'rgba(70,76,82,.55)'; for (let k = 0; k < 20; k++) g.fillRect(58 + k * 5, 398, 2 + k % 2, 16);
      const word_ = (c, dx, dy) => { g.fillStyle = c; g.fillText(REG, 1085 + dx, 256 + dy, 1690); }; g.font = '700 372px "Saira",Arial'; word_('rgba(255,255,255,.95)', -5, -5); word_('rgba(90,96,100,.55)', 6, 7); word_('#121315', 0, 0);
    });
    const thar = G.canvasTex(512, 176, (g, w, h) => { g.scale(w / 500, h / 172); g.translate(-157, -58); const gr = g.createLinearGradient(0, 66, 0, 222); for (const [o, c] of [[0, '#f6f7f7'], [.45, '#e4e6e2'], [.60, '#b9ac7c'], [1, '#d8d0a6']]) gr.addColorStop(o, c); g.fillStyle = gr; word(g); });
    const four = G.canvasTex(384, 176, (g, w, h) => {
      g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; const gr = g.createLinearGradient(0, 18, 0, 158); for (const [o, c] of [[0, '#ffffff'], [.40, '#d9dbd8'], [.52, '#8f8a52'], [1, '#c3bb7c']]) gr.addColorStop(o, c);
      const put = (t, x, px, fill) => { g.font = `italic 900 ${px}px "Saira",Arial`; g.lineWidth = 12; g.strokeStyle = '#d5d6d2'; g.strokeText(t, x, 154); g.fillStyle = fill; g.fillText(t, x, 154); };
      put('4', 78, 176, gr); put('4', 306, 176, gr); put('x', 190, 178, gr); g.save(); g.beginPath(); g.rect(100, 106, 180, 70); g.clip(); g.font = 'italic 900 178px "Saira",Arial'; g.fillStyle = '#d8281c'; g.fillText('x', 190, 154); g.restore();
    });
    for (const s of [-1, 1]) { dec(thar, .200, .0688, s * .8045, .985, .752, s * PI / 2, 1); dec(four, .190, .087, s * .8045, 1.045, -1.565, s * PI / 2, 1); }
    const prad = G.canvasTex(512, 120, (g, w, h) => { g.fillStyle = '#eef0f0'; g.beginPath(); g.moveTo(10, 18); g.lineTo(500, 18); g.lineTo(470, 60); g.lineTo(492, 72); g.lineTo(440, 104); g.lineTo(424, 88); g.lineTo(396, 108); g.lineTo(376, 84); g.lineTo(6, 84); g.closePath(); g.fill(); g.font = 'italic 900 62px "Saira",Arial'; g.textBaseline = 'middle'; g.fillStyle = '#a3182a'; g.fillText('P', 26, 54); g.fillStyle = '#23262b'; g.fillText('RAD', 72, 54); g.beginPath(); g.moveTo(262, 80); g.lineTo(322, 30); g.lineTo(346, 52); g.lineTo(386, 26); g.lineTo(452, 80); g.closePath(); g.fill(); });
    for (const s of [-1, 1]) dec(prad, .18, .0422, s * .8035, .925, .752, s * PI / 2);
    const msc = G.canvasTex(256, 120, (g, w, h) => { g.fillStyle = '#e2571c'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'italic 900 88px "Saira",Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('MSC', w / 2, 66); });
    dec(prad, .125, .032, -.682, 1.205, -1.7705, PI, 0, car, .26); dec(msc, .110, .052, -.682, 1.158, -1.7815, PI, 0, car, .26);
    const disc = (bg, fg, t) => G.canvasTex(160, 160, (g, w) => { g.fillStyle = bg; g.beginPath(); g.arc(80, 80, 76, 0, 7); g.fill(); g.strokeStyle = fg; g.lineWidth = 7; g.beginPath(); g.arc(80, 80, 62, 0, 7); g.stroke(); g.fillStyle = fg; g.font = '900 40px "Saira",Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 80, 84); });
    dec(disc('#e9e6dc', '#2a2c2e', '4x4'), .095, .095, -.415, 1.395, -1.8135, PI); dec(disc('#e8ded6', '#c2421e', 'OFF'), .055, .055, -.445, 1.615, -1.8135, PI);
    dec(G.canvasTex(320, 70, (g, w, h) => { g.fillStyle = '#eceeee'; g.font = '800 50px "Saira",Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('mahindra', w / 2, h / 2); }), .155, .034, .02, 1.640, -1.8135, PI); dec(G.canvasTex(64, 40, (g, w, h) => { g.fillStyle = '#c51f22'; g.fillRect(0, 0, w, h); }), .035, .022, -.10, 1.585, -1.8135, PI);
    // windscreen: permit disc on the driver's side, toll tag behind the mirror, strip on the far edge
    { const scr = new THREE.Group(); scr.position.set(0, 1.197, .628); scr.rotation.x = wa; car.add(scr); dec(disc('#f1efe8', '#7a3f8a', ''), .062, .062, -.585, WL - .125, .0415, 0, 0, scr); dec(G.canvasTex(128, 80, (g, w, h) => { g.fillStyle = '#eef0f2'; g.fillRect(0, 0, w, h); g.fillStyle = '#2a4f9c'; g.fillRect(0, 0, w, 24); g.fillStyle = '#333'; for (let i = 0; i < 18; i++) g.fillRect(12 + i * 6, 36, 1 + i % 3, 30); }), .085, .052, .02, WL - .135, .0465, 0, 0, scr); for (const [y, c] of [[.50, '#f0ede4'], [.42, '#e6e1d2'], [.34, '#f0ede4']]) dec(G.canvasTex(64, 40, (g, w, h) => { g.fillStyle = c; g.fillRect(0, 0, w, h); g.fillStyle = '#58606a'; g.fillRect(8, 9, 48, 6); g.fillRect(8, 22, 34, 6); }), .058, .036, .590, y, .0415, 0, 0, scr); scr.updateMatrix(); const inv = scr.matrix.clone().invert(); for (const q of scr.children) { q.position.applyMatrix4(scr.matrix); q.position.y = roofY(q.position.y, q.position.z); q.position.applyMatrix4(inv); } }
    dec(np, .500, .120, 0, .614, 2.0395, 0);
    dec(G.canvasTex(768, 144, (g, w, h) => {
      const S = [[118, [[-4, 14, 90, 14, 90, 100], [12, 14, 12, 100], [51, 14, 51, 100]]], [96, [[8, 32, 74, 32, 74, 100, 10, 100, 10, 66, 74, 66]]], [96, [[10, 0, 10, 100], [10, 32, 74, 32, 74, 100]]], [36, [[10, 26, 10, 100], [10, 2, 10, 14]]], [96, [[10, 100, 10, 32, 74, 32, 74, 100]]], [96, [[74, 0, 74, 100, 10, 100, 10, 32, 74, 32]]], [72, [[10, 100, 10, 32, 62, 32]]], [84, [[8, 32, 74, 32, 74, 100, 10, 100, 10, 66, 74, 66]]]];
      g.lineJoin = 'miter'; for (const [lw, c] of [[25, '#1b1d1f'], [18, '#f1f3f5']]) { g.lineWidth = lw; g.strokeStyle = c; let x = 34; for (const [a, ls] of S) { for (const l of ls) { g.beginPath(); for (let k = 0; k < l.length; k += 2) g.lineTo(x + l[k], 20 + l[k + 1]); g.stroke(); } x += a; } }
    }), .262, .0491, 0, 1.0525, 1.7885, 0, 1); dec(np, .500, .120, 0, .582, -1.9850, PI);
    // the owner's sticker, low on the left of the rear glass
    { const t = new THREE.TextureLoader().load(G.STICKER); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; dec(t, .150, .055, .452, 1.402, -1.8135, PI); }
    const tw = G.canvasTex(256, 64, (g, w, h) => { g.font = '800 54px "Saira",Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(255,255,255,.30)'; g.fillText('THAR', w / 2, h / 2 + 2); }); for (const s of [-1, 1]) dec(tw, .10, .025, s * .940, roofY(1.330, .545), .5440, 0); { const q = new THREE.Mesh(new THREE.PlaneGeometry(.12, .034), G.patch(new THREE.MeshStandardMaterial({ map: tw, color: '#1a0000', transparent: true, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }), { key: 'plain' })); q.rotation.set(0, -PI / 2, PI / 2, 'YXZ'); q.position.set(-.8425, .745, .548); car.add(q); }
    const cg = G.canvasTex(288, 208, (g, w, h) => { g.fillStyle = '#e9e7e0'; g.fillRect(0, 0, w, h); g.fillStyle = '#121416'; g.fillRect(6, 6, w - 12, h - 12); g.fillStyle = '#c8281f'; g.fillRect(6, 148, w - 12, 54); g.fillStyle = '#f4f2ea'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.font = '900 74px "Saira",Arial'; g.fillText('COORG', w / 2, 72, 256); g.fillText('COORG', w / 2, 138, 256); g.font = '800 27px "Saira",Arial'; g.fillText('WILDEST OF THE WILD', w / 2, 184, 256); }); dec(cg, .085, .066, .46, .82, -1.8015, PI);
    // Touchscreen: the home menu, five columns divided by red rules
    const scr = G.canvasTex(640, 360, (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#05070c'); bg.addColorStop(1, '#141c2a'); g.fillStyle = bg; g.fillRect(0, 0, w, h); g.textAlign = 'center'; g.textBaseline = 'middle';
      ['Sound', 'Display', 'Connect', 'System', 'Adventure'].forEach((t, k) => { const x = 64 + k * 128; if (k) { g.fillStyle = '#c3202b'; g.fillRect(x - 65, 30, 2, 250); } g.strokeStyle = '#cfe0f2'; g.lineWidth = 4; g.beginPath(); g.arc(x, 136, 32, 0, 7); g.stroke(); g.beginPath();
        if (k === 0) { g.moveTo(x - 14, 128); g.lineTo(x - 5, 128); g.lineTo(x + 5, 118); g.lineTo(x + 5, 154); g.lineTo(x - 5, 144); g.lineTo(x - 14, 144); g.closePath(); g.moveTo(x + 12, 126); g.lineTo(x + 12, 146); } if (k === 1) g.rect(x - 15, 124, 30, 20); if (k === 2) { g.moveTo(x - 9, 126); g.lineTo(x + 9, 146); g.lineTo(x, 154); g.lineTo(x, 118); g.lineTo(x + 9, 126); g.lineTo(x - 9, 146); } if (k === 3) { g.arc(x, 136, 11, 0, 7); g.moveTo(x - 17, 136); g.lineTo(x + 17, 136); g.moveTo(x, 119); g.lineTo(x, 153); } if (k === 4) { g.moveTo(x - 18, 148); g.lineTo(x - 5, 124); g.lineTo(x + 3, 138); g.lineTo(x + 8, 130); g.lineTo(x + 18, 148); g.closePath(); } g.stroke();
        g.fillStyle = '#dce8f4'; g.font = '600 21px "Saira",Arial'; g.fillText(t, x, 200); });
      g.fillStyle = '#0a0e16'; g.fillRect(0, 304, w, 56); g.fillStyle = '#c3202b'; g.fillRect(0, 302, w, 2); g.fillStyle = '#e9f1f8'; g.font = '700 28px "Saira",Arial'; g.textAlign = 'left'; g.fillText('26\u00b0C', 24, 334); g.textAlign = 'right'; g.fillText('4x4', w - 24, 334);
    }), sm = G.patch(new THREE.MeshStandardMaterial({ color: 0, emissive: '#fff', emissiveMap: scr, map: scr, emissiveIntensity: .8 }), { key: 'plain' }), sc = new THREE.Mesh(new THREE.PlaneGeometry(.160, .092), sm); sc.position.set(0, 1.093, .1858); sc.rotation.y = PI; cabin.add(sc);
    dec(G.canvasTex(512, 192, (g, w, h) => { g.fillStyle = '#3a3d40'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 40px "Saira",Arial'; g.fillText('MAHINDRA & MAHINDRA LTD', w / 2, 58, 440); g.fillRect(50, 90, w - 100, 3); g.font = '700 34px "Saira",Arial'; g.fillText('MADE IN INDIA', w / 2, 132, 440); }), .112, .042, .560, .923, .2830, PI, 0, cabin);
    dec(G.canvasTex(256, 256, (g, w, h) => { g.fillStyle = g.strokeStyle = '#eef0f1'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 50px "Saira",Arial'; g.lineWidth = 8; const X = [44, 100, 156, 212]; ['R', '1', '3', '5'].forEach((t, q) => g.fillText(t, X[q], 56)); ['2', '4', '6'].forEach((t, q) => g.fillText(t, X[q + 1], 204)); g.beginPath(); X.forEach((x, q) => { g.moveTo(x, 90); g.lineTo(x, q ? 168 : 129); }); g.moveTo(40, 129); g.lineTo(216, 129); g.stroke(); }), .0305, .0305, 0, gearL.top + .003 * TILT, .003, PI, 0, gearL, -PI / 2 + Math.atan(TILT));
    dec(G.canvasTex(192, 192, (g, w, h) => { g.fillStyle = '#eef0f1'; g.textBaseline = 'middle'; g.textAlign = 'right'; g.font = '700 40px "Saira",Arial'; ['2H', '4H', 'N', '4L'].forEach((t, q) => g.fillText(t, 84, 30 + q * 44)); g.fillRect(93, 14, 6, 76); g.fillRect(93, 132, 6, 44); g.textAlign = 'left'; g.font = '700 27px "Saira",Arial'; g.fillText('PRESS', 104, 112); }), .0225, .0225, 0, lever.top, 0, PI, 0, lever, -PI / 2 + Math.atan(TILT));
    dec(tw, .20, .050, 0, .7225, 1.922, 0, 0, car, -PI / 2);
    // Instruments: rev counter and speedometer with red outer arcs, information display between them
    const cc = document.createElement('canvas'); cc.width = 768; cc.height = 264; const cx = cc.getContext('2d'), ct = new THREE.CanvasTexture(cc); ct.colorSpace = THREE.SRGBColorSpace; ct.anisotropy = 4;
    const cl = new THREE.Mesh(new THREE.PlaneGeometry(.352, .121), G.patch(new THREE.MeshStandardMaterial({ color: 0, emissive: '#fff', emissiveMap: ct, map: ct, emissiveIntensity: 1.1 }), { key: 'plain' })); cl.position.set(-.37, 1.080, .2505); cl.rotation.y = PI; cabin.add(cl);
    const dials = document.createElement('canvas'); dials.width = 768; dials.height = 264;
    { const g = dials.getContext('2d'); g.fillStyle = '#040506'; g.fillRect(0, 0, 768, 264); g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const [x, n, sub, unit, step, red, a0, a1] of [[132, 7, 2, 'x1000 rpm', 1, 5, 1.50, 5.00], [636, 9, 2, 'km/h', 20, 99, -1.86, 1.64]]) {
        g.strokeStyle = '#d3202b'; g.lineWidth = 5; g.beginPath(); g.arc(x, 134, 120, a0, a1); g.stroke();
        for (let i = 0; i <= n * sub; i++) { const a = 2.36 + i / (n * sub) * 4.71, big = i % sub === 0, r0 = big ? 90 : 98, col = i / sub >= red ? '#ff3b34' : '#dfe2f4'; g.strokeStyle = col; g.lineWidth = big ? 5 : 3; g.beginPath(); g.moveTo(x + Math.cos(a) * r0, 134 + Math.sin(a) * r0); g.lineTo(x + Math.cos(a) * 108, 134 + Math.sin(a) * 108); g.stroke(); if (big) { g.fillStyle = col; g.font = '700 21px "Saira",Arial'; g.fillText(i / sub * step, x + Math.cos(a) * 72, 134 + Math.sin(a) * 72); } }
        g.fillStyle = '#aab0c8'; g.font = '600 14px "Saira",Arial'; g.fillText(unit, x, 96);
      }
      g.strokeStyle = '#2b313c'; g.lineWidth = 2; g.strokeRect(278, 20, 212, 226); g.fillStyle = '#d3202b'; g.fillRect(292, 204, 184, 2); }
    T.cluster = (kmh, rpm, gear, mode, warn, left, right) => {
      cx.drawImage(dials, 0, 0); cx.textAlign = 'center'; cx.textBaseline = 'middle';
      for (const [x, v] of [[132, rpm / 7000], [636, kmh / 180]]) { const a = 2.36 + Math.min(1, Math.max(0, v)) * 4.71; cx.strokeStyle = '#cfcbff'; cx.lineWidth = 5; cx.beginPath(); cx.moveTo(x - Math.cos(a) * 12, 134 - Math.sin(a) * 12); cx.lineTo(x + Math.cos(a) * 88, 134 + Math.sin(a) * 88); cx.stroke(); cx.fillStyle = '#11131a'; cx.beginPath(); cx.arc(x, 134, 13, 0, 7); cx.fill(); }
      cx.fillStyle = '#fff'; cx.font = '800 82px "Saira",Arial'; cx.fillText(kmh, 384, 108); cx.font = '600 17px "Saira",Arial'; cx.fillStyle = '#9fb0c0'; cx.fillText('km/h', 384, 164); cx.font = '800 32px "Saira",Arial'; cx.fillStyle = '#eef3f8'; cx.fillText(gear, 326, 226); cx.fillStyle = warn ? '#ffb02e' : '#58e39a'; cx.fillText(mode, 440, 226);
      for (const [on, x, d] of [[left, 306, -1], [right, 462, 1]]) { cx.fillStyle = on ? '#3dff86' : '#14251b'; cx.beginPath(); cx.moveTo(x + d * 18, 46); cx.lineTo(x, 30); cx.lineTo(x, 39); cx.lineTo(x - d * 16, 39); cx.lineTo(x - d * 16, 53); cx.lineTo(x, 53); cx.lineTo(x, 62); cx.fill(); } ct.needsUpdate = true;
    }; T.cluster(0, 800, '1', '4H');
    // Steering wheel: shield-shaped airbag pad, button spokes, silver-lined lower legs, oval badge. The driver's side is -z.
    const sw = mk(), pad = (p, r, d, b) => crease(ext(shape(p, r), d, b, 8), .8);
    sw.one('dash', new THREE.TorusGeometry(.180, .0165, 14, 72)); sw.one('dash', pad([[-.080, .052], [.080, .052], [.098, .020], [.082, -.030], [.046, -.074], [-.046, -.074], [-.082, -.030], [-.098, .020]], .022, .046, .013), 0, 0, -.030);
    for (const s of [-1, 1]) {
      sw.one('dash', pad([[s * .070, .036], [s * .176, .026], [s * .178, -.030], [s * .120, -.040], [s * .070, -.034]].slice()[s > 0 ? 'reverse' : 'slice'](), .012, .026, .008), 0, 0, -.014);
      sw.one('gloss', rbox(.036, .046, .006, .004, 3), s * .123, -.001, -.0165); sw.one('cslv', rbox(.0016, .042, .002, .0005), s * .123, -.001, -.0200); for (const x of [-1, 1]) for (const y of [-1, 0, 1]) sw.one('satin', rbox(.0145, .0125, .003, .0015), s * .123 + x * .0088, -.001 + y * .0145, -.0195);
      sw.one('dash', pad([[s * .040, -.050], [s * .082, -.036], [s * .100, -.146], [s * .062, -.166]][s > 0 ? 'reverse' : 'slice'](), .010, .022, .007), 0, 0, -.012);
      sw.one('cslv', pad([[s * .040, -.058], [s * .052, -.052], [s * .062, -.150], [s * .044, -.158]][s > 0 ? 'reverse' : 'slice'](), .004, .010, .003), 0, 0, -.0165);
      sw.one('satin', cylX(.0085, .110, 14), s * .120, .030, .060, 0, 0, s * .12); sw.one('satin', cylX(.0125, .040, 16), s * .175, .0365, .060, 0, 0, s * .12);
    }
    sw.one('cslv', rbox(.112, .017, .010, .005, 3), 0, -.1565, -.0115); sw.one('gloss', cylZ(.0255, .004, 40).scale(1.35, 1, 1), 0, .008, -.0315); sw.one('cchr', new THREE.TorusGeometry(.0250, .0024, 10, 56).scale(1.36, 1, 1), 0, .008, -.0335);
    for (const [x, a] of [[-.0125, -.62], [0, -.30], [.0110, .20]]) sw.one('cchr', rbox(.0042, .040, .0022, .001), x, .008, -.0345, 0, 0, a);
    const swg = new THREE.Group(), tilt = new THREE.Group(); sw.done(swg); tilt.position.set(-.37, 1.052, .045); tilt.rotation.x = .42; tilt.add(swg); const col = new THREE.Mesh(cylZ(.040, .22), std.dash); col.position.z = .135; tilt.add(col); cabin.add(tilt); T.steer = swg;

    // ---- Wheels: all-terrain tyre with raised white letters, slotted five-spoke gunmetal alloy ----
    const w = mk(), rev = a => a.slice().reverse(), onAxle = g => g.rotateZ(-PI / 2);
    w.one('rubber', onAxle(lathe([[.233, -.105], [.245, -.118], [.285, -.129], [.33, -.130], [.362, -.121], [.380, -.104], [.3845, -.05], [.386, 0], [.3845, .05], [.380, .104], [.362, .121], [.33, .130], [.285, .129], [.245, .118], [.233, .105]], 80)));
    for (const r of [.268, .352]) for (const s of [-1, 1]) w.one('rubber', new THREE.TorusGeometry(r, .0025, 5, 72).rotateY(PI / 2), s * .1282);
    const NL = 58, lug = (x, wd, ln, a, sk, h = .009) => { const g = new THREE.BoxGeometry(wd, h, ln), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * .94); p.setZ(i, p.getZ(i) * .92); } g.rotateY(sk); g.translate(x, WR - h / 2 + .001, 0); g.rotateX(a); w.one('rubber', g); };
    for (let i = 0; i < NL; i++) { const a = i / NL * 2 * PI, h = PI / NL; lug(-.016, .027, .035, a, .5); lug(.016, .027, .035, a + h, .5); lug(-.050, .031, .036, a + h * .7, -.34); lug(.050, .031, .036, a + h * 1.7, -.34); lug(-.089, .038, .034, a, .10); lug(.089, .038, .034, a + h, .10); for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(.006, .017, i % 2 ? .028 : .020); g.rotateZ(s * .55); g.translate(s * .1125, .3775, 0); g.rotateX(a + (s > 0 ? h : 0)); w.one('rubber', g); } }
    const lt = G.canvasTex(1024, 1024, (g, W) => { const put = (s, a0, px, fill, sp) => { g.font = `900 ${px}px "Saira",Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3.4; g.strokeStyle = g.fillStyle = '#e9e7dc'; const R = W / 2 * .913; let a = a0 - (s.length - 1) * sp / 2; for (const ch of s) { g.save(); g.translate(W / 2 + Math.cos(a - PI / 2) * R, W / 2 + Math.sin(a - PI / 2) * R); g.rotate(a); if (!fill) g.strokeText(ch, 0, 0); else if (ch === 'E') for (const y of [-21, -4.5, 12]) g.fillRect(-15, y, 30, 9); else if (ch === 'A') { g.beginPath(); for (const p of [[-23, 21], [-6, -21], [6, -21], [23, 21], [12, 21], [0, -9], [-12, 21]]) g.lineTo(...p); g.fill(); } else g.fillText(ch, 0, 0); g.restore(); a += sp; } }; put('CROSSDRIVE AT', .95, 58, 0, .100); put('CEAT', .95 + PI, 66, 1, .125); });
    const wg = new THREE.Group(), ring = new THREE.Mesh(new THREE.RingGeometry(.284, .345, 72).rotateY(PI / 2).translate(.1322, 0, 0), M({ map: lt, transparent: true, roughness: .8, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }, 'let', dirt('1.1')));
    const barrel = [[.236, -.112], [.226, -.104], [.214, -.08], [.205, -.02], [.205, .03], [.214, .075], [.228, .098]];
    w.one('gun', onAxle(lathe(barrel, 64))); w.one('gun', onAxle(lathe(rev(barrel.map(q => [q[0] - .001, q[1]])), 64)));
    w.one('alloy', onAxle(lathe([[.244, .102], [.2435, .110], [.240, .113], [.234, .112], [.230, .107], [.227, .098], [.206, .036], [.203, .010]], 72)));
    const YC = [.045, .065, .085, .105, .125, .145, .160, .175, .190, .205, .220];
    for (let i = 0; i < 5; i++) {                        // broad arm, slot from a third out and open to the rim, two square prongs landing on the lip
      const a = i / 5 * 2 * PI + PI, arm = shape([[-.030, .020, .004], [-.034, .060, .02], [-.037, .110, .03], [-.047, .170, .03], [-.049, .232, .003], [-.0165, .232, .002], [-.0135, .100, .013], [.0135, .100, .013], [.0165, .232, .002], [.049, .232, .003], [.047, .170, .03], [.037, .110, .03], [.034, .060, .02], [.030, .020, .004]], .006);
      let g = G.slice(ext(arm, .034, .006, 3), 1, YC); g = crease(deform(g, (x, y, z) => [x, y, z + .034 * smooth(.03, .16, y) - .016 * smooth(.165, .232, y)]), .6); g.translate(0, 0, .036); g.rotateZ(a); g.rotateY(PI / 2); w.one('alloy', g);
      if (i === 1) { let p = rbox(.030, .105, .012, .003); p.translate(0, .158, .078); p.rotateZ(a); p.rotateY(PI / 2); w.one('gun', p); }
      const ly = .055 * Math.cos(a), lz = .055 * Math.sin(a); w.one('dark', cylX(.0145, .012, 20), .0745, ly, lz); w.one('alloy', new THREE.TorusGeometry(.0150, .0022, 8, 22).rotateY(PI / 2), .0805, ly, lz); w.one('gun', cylX(.0095, .012, 6), .0775, ly, lz);
    }
    w.one('alloy', onAxle(lathe([[.074, .030], [.074, .066], [.070, .071], [.046, .073], [.0, .073]], 48))); w.one('alloy', crease(new THREE.CylinderGeometry(.030, .036, .022, 6).rotateZ(-PI / 2), .3), .083); w.one('gun', cylX(.024, .004, 28), .0945);
    for (const s of [-1, 1]) w.one('silver', new THREE.BoxGeometry(.003, .022, .0055), .097, .002, s * .0065, s * .42); w.one('gloss', cylX(.004, .03, 8), .09, .19, .02);
    w.done(wg); ring.renderOrder = 1; ring.receiveShadow = true; wg.add(ring); const wheelMesh = () => wg.clone();
    const brk = mk(); brk.one('dark', cylX(.198, .010, 48), -.045); brk.one('chassis', cylX(.140, .050, 40), -.012); brk.one('gun', cylX(.146, .010, 40), .010); brk.one('chassis', cylX(.075, .06, 24), 0); brk.one('chassis', rbox(.06, .13, .070, .015), .006, .06, -.122, .4); const brkG = brk.done(new THREE.Group());

    T.wheels = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([s, f]) => { const hub = new THREE.Group(), spin = wheelMesh(), br = brkG.clone(), flip = new THREE.Group(); flip.rotation.y = s > 0 ? 0 : PI; flip.add(spin, br); hub.add(flip); car.add(hub); return { hub, spin, s, f }; });
    const sp = wheelMesh(); sp.rotation.y = PI / 2; sp.position.set(.03, 1.085, -2.02); car.add(sp);

    // Live axle and links follow the wheels
    const ax = mk(); ax.one('chassis', cylX(.04, 1.36, 16)); ax.one('chassis', new THREE.SphereGeometry(.125, 20, 14).scale(1, .95, .9), .02); ax.one('silver', cylZ(.085, .03, 20), .02, 0, -.11); T.rear = ax.done(new THREE.Group()); car.add(T.rear);
    T.springs = T.wheels.map(w => { const g = new THREE.Group(), c = [], n = 90; for (let i = 0; i <= n; i++) { const a = i / n * 6 * 2 * PI; c.push([Math.cos(a) * .055, i / n, Math.sin(a) * .055]); } const m = new THREE.Mesh(G.tube(c, .0085, 6, 160), std.gun), d = new THREE.Mesh(cyl(.024, .024, 1, 12).translate(0, .5, 0), std.chassis); m.castShadow = true; g.add(m, d); car.add(g); return g; });
    T.arms = [0, 1].map(i => { const m = new THREE.Mesh(rbox(1, .045, .10, .015).translate(.5, 0, 0), std.chassis); car.add(m); return m; });

    car.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
    T.group = car; T.setPaint = i => { const p = G.PAINTS[i]; std.paint.color.set(p[1]); std.paint.metalness = p[2]; };
    T.setPaint(0);

    /* s: { lights, high, brake, reverse, left, right } */
    T.lamps = s => {
      std.eHead.emissiveIntensity = s.lights ? s.high ? 60 : 24 : .15; std.eDrl.emissiveIntensity = s.lights ? 7 : 3.5; std.eFog.emissiveIntensity = s.lights ? 12 : 0;
      std.eTail.emissiveIntensity = s.brake ? 34 : s.lights ? 5 : .5; std.eBrake.emissiveIntensity = s.brake ? 26 : 0; std.eRev.emissiveIntensity = s.reverse ? 9 : 0; std.eIndL.emissiveIntensity = s.left ? 26 : 0; std.eIndR.emissiveIntensity = s.right ? 26 : 0; std.eIrL.emissiveIntensity = s.left ? 15 : 0; std.eIrR.emissiveIntensity = s.right ? 15 : 0; sm.emissiveIntensity = s.lights ? .8 : .5;
    };
    // hubs: suspension positions in model space [{y}], steer angle, spin angles
    T.pose = (hy4, steer, spin) => {
      T.wheels.forEach((w, i) => {
        const y = hy4[i], z = w.f * 1.225; w.hub.position.set(w.s * .762, y, z); w.hub.rotation.y = w.f > 0 ? steer[i] : 0; w.spin.rotation.x = spin[i] * w.s;
        const g = T.springs[i], x = w.s * (w.f > 0 ? .50 : .46), y0 = y + (w.f > 0 ? .02 : .05); g.position.set(x, y0, z - (w.f > 0 ? 0 : -.09)); g.scale.y = Math.max(.12, .92 - y0);
      });
      T.wheels[0].hub.rotation.z = T.wheels[1].hub.rotation.z = 0;
      const a = Math.atan2(hy4[2] - hy4[3], 1.524); T.rear.position.set(0, (hy4[2] + hy4[3]) / 2, -1.225); T.rear.rotation.z = a; T.wheels[2].hub.rotation.z = T.wheels[3].hub.rotation.z = a;
      T.arms.forEach((m, i) => { const s = i ? -1 : 1, dx = .47, dy = hy4[i] - .06 - .42; m.position.set(s * .22, .42, 1.225); m.rotation.set(0, s > 0 ? 0 : PI, Math.atan2(dy, dx)); m.scale.x = Math.hypot(dx, dy); });
      T.steer.rotation.z = -(steer[0] + steer[1]) * 4;
    };
    return T;
  };
}
