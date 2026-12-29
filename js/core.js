'use strict';
// Shared helpers: maths, noise, geometry builders and the material patcher.
const G = window.G = {};
{
  G.clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  G.lerp = (a, b, t) => a + (b - a) * t;
  G.smooth = (a, b, x) => { const t = G.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  G.damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
  G.rng = seed => () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };

  // ---- Perlin noise (2D + 3D share one permutation table) ----
  const P = new Uint8Array(512), r = G.rng(7331);
  { const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = r() * (i + 1) | 0; [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
  const GX = new Float32Array(256), GY = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = i / 256 * Math.PI * 2; GX[i] = Math.cos(a) * 1.5; GY[i] = Math.sin(a) * 1.5; }
  G.noise2 = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, X = xi & 255, Y = yi & 255;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const A = P[X] + Y, B = P[X + 1] + Y, a = P[A], b = P[B], c = P[A + 1], d = P[B + 1];
    const n00 = GX[a] * fx + GY[a] * fy, n10 = GX[b] * (fx - 1) + GY[b] * fy;
    const n01 = GX[c] * fx + GY[c] * (fy - 1), n11 = GX[d] * (fx - 1) + GY[d] * (fy - 1);
    const p = n00 + (n10 - n00) * u;
    return p + (n01 + (n11 - n01) * u - p) * v;
  };
  G.fbm = (x, y, o = 5, g = .5) => { let s = 0, a = 1, n = 0; for (let i = 0; i < o; i++) { s += a * G.noise2(x, y); n += a; a *= g; x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; } return s / n; };
  G.ridge = (x, y, o = 5) => { let s = 0, a = .5, w = 1; for (let i = 0; i < o; i++) { let n = 1 - Math.abs(G.noise2(x, y)); n *= n * w; w = G.clamp(n * 1.8, 0, 1); s += n * a; a *= .5; x = x * 2.07 + 5.2; y = y * 2.07 + 1.3; } return s; };

  // ---- Uniforms every patched material can see ----
  G.WS = 768;               // world size in metres
  G.TN = 769;               // terrain texture resolution
  const v = value => ({ value });
  G.U = {
    uTime: v(0), uTerr: v(null), uShH: v(null), uSunDir: v(new THREE.Vector3(0, 1, 0)), uSunCol: v(new THREE.Color()),
    uFogA: v(0), uFogDen: v(.01), uFogFall: v(.06), uFogCol: v(new THREE.Color()), uCarInv: v(new THREE.Matrix4()), uMud: v(0), uWet: v(0),
    uCarPos: v(new THREE.Vector3()), uMac: v(null), uGF: v(new THREE.Vector2())
  };

  G.GLSL = `
    #define WS ${G.WS}.0
    #define TN ${G.TN}.0
    uniform float uTime,uFogA,uFogDen,uFogFall,uMud,uWet; uniform sampler2D uTerr,uShH,uMac; uniform vec2 uGF;
    uniform vec3 uSunDir,uSunCol,uFogCol,uCarPos; uniform mat4 uCarInv;
    vec2 tuv(vec2 w){return ((w/WS+.5)*(TN-1.)+.5)/TN;}
    float terrSun(vec3 p){vec2 t=p.xz/WS+.5;if(any(lessThan(t,vec2(0.)))||any(greaterThan(t,vec2(1.))))return 1.;return smoothstep(-1.2,2.2,p.y-texture2D(uShH,t).r);}
    float h11(float n){return fract(sin(n*127.1)*43758.5453);}
    float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
    float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
    float hi2(ivec2 p){uvec2 q=uvec2(p);uint h=q.x*1597334677u^q.y*3812015801u;h=(h^(h>>15))*2246822519u;h=(h^(h>>13))*3266489917u;return float((h^(h>>16))>>8)/16777216.;} // integer hash: no seams at cell edges
    float vn2(vec2 p){vec2 k=floor(p),f=p-k;ivec2 i=ivec2(k);f=f*f*(3.-2.*f);return mix(mix(hi2(i),hi2(i+ivec2(1,0)),f.x),mix(hi2(i+ivec2(0,1)),hi2(i+1),f.x),f.y);}
    float vn3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
    float fb2(vec2 p){const mat2 m=mat2(1.68,1.26,-1.26,1.68);float s=vn2(p)*.5;p=m*p+3.7;s+=vn2(p)*.27;p=m*p+9.1;s+=vn2(p)*.15;p=m*p;return s+vn2(p)*.08;}
  `;

  // Terrain self-shadow (long mountain shadows outside the shadow-map range).
  let lfb = null;
  const getLfb = () => lfb || (lfb = THREE.ShaderChunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    'getDirectionalLightInfo( directionalLight, directLight ); directLight.color*=terrSun(vWP)*smoothstep(-.03,.14,dot(normalize(vWN),uSunDir));'));

  /* Inject world-space data, custom surface code and analytic reflection fog into a
     standard material. Surface code may set: diffuseColor, gR (rough), gM (metal), gAO, gN (world normal), gE (emissive). */
  G.patch = (m, o = {}) => {
    m.customProgramCacheKey = () => o.key || 'plain';
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, G.U, o.uniforms || {});
      const R = (a, b, c) => { if (!s[a].includes(b)) console.warn('patch miss', o.key, b); s[a] = s[a].replace(b, () => c); };
      R('vertexShader', '#include <common>', '#include <common>\n' + G.GLSL + '\nvarying vec3 vWP,vWN;' + (o.vpars || ''));
      if (o.vnormal) R('vertexShader', '#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + o.vnormal);
      if (o.vert) R('vertexShader', '#include <begin_vertex>', '#include <begin_vertex>\n' + o.vert);
      R('vertexShader', '#include <project_vertex>', `#include <project_vertex>
        {vec4 q_=vec4(transformed,1.);vec3 n_=objectNormal;
        #ifdef USE_INSTANCING
          q_=instanceMatrix*q_;n_=mat3(instanceMatrix)*n_;
        #endif
        vWP=(modelMatrix*q_).xyz;vWN=mat3(modelMatrix)*n_;}`);
      R('fragmentShader', '#include <common>', '#include <common>\n' + G.GLSL + '\nvarying vec3 vWP,vWN;float gR,gM,gAO;vec3 gN,gE;bool gHN;' + (o.fpars || ''));
      R('fragmentShader', '#include <color_fragment>', '#include <color_fragment>\n gR=-1.;gM=-1.;gAO=1.;gHN=false;gE=vec3(0.);\n{' + (o.surf || '') + '}');
      R('fragmentShader', '#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n if(gR>=0.)roughnessFactor=gR;if(gM>=0.)metalnessFactor=gM;');
      R('fragmentShader', '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n if(gHN)normal=normalize((viewMatrix*vec4(gN,0.)).xyz);totalEmissiveRadiance+=gE;');
      R('fragmentShader', '#include <lights_fragment_begin>', getLfb());
      R('fragmentShader', '#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse*=gAO;reflectedLight.indirectSpecular*=gAO;reflectedLight.directDiffuse*=mix(1.,gAO,.35);' + (o.light || ''));
      R('fragmentShader', '#include <opaque_fragment>', `#include <opaque_fragment>
        if(uFogA>0.){float d_=distance(vWP,cameraPosition),y_=max(vWP.y,0.)*.5;gl_FragColor.rgb=mix(uFogCol,gl_FragColor.rgb,exp(-d_*uFogDen*exp(-y_*uFogFall)*uFogA));}` + ((o.key || '').startsWith('car') ? '\n{float l_=max(gl_FragColor.r,max(gl_FragColor.g,gl_FragColor.b));gl_FragColor.rgb*=min(1.,3.2/max(l_,1e-4));}' : ''));
    };
    return m;
  };

  // ---- Geometry helpers ----
  const flat = g => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!'position normal uv color'.includes(k)) g.deleteAttribute(k); return g; };
  G.flat = flat;
  G.merge = list => {
    const names = Object.keys(list[0].attributes), out = new THREE.BufferGeometry();
    let n = 0; for (const g of list) n += g.attributes.position.count;
    for (const k of names) {
      const sz = list[0].attributes[k].itemSize, a = new Float32Array(n * sz); let o = 0;
      for (const g of list) { if (!g.attributes[k]) throw Error('merge: missing ' + k); a.set(g.attributes[k].array, o); o += g.attributes[k].array.length; }
      out.setAttribute(k, new THREE.BufferAttribute(a, sz));
    }
    return out;
  };
  // Mirror across x = 0, keeping outward winding.
  G.mirror = g => {
    g = g.clone(); g.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
    for (const a of Object.values(g.attributes)) { const s = a.itemSize, d = a.array; for (let i = 0; i < d.length; i += 3 * s) for (let k = 0; k < s; k++) { const t = d[i + s + k]; d[i + s + k] = d[i + 2 * s + k]; d[i + 2 * s + k] = t; } }
    return g;
  };
  // Smooth normals below a crease angle, so bevels stay crisp and arcs stay round.
  G.crease = (g, ang = .6) => {
    g = flat(g); const p = g.attributes.position.array, n = p.length / 9, cos = Math.cos(ang), F = [], map = new Map();
    const key = i => Math.round(p[i] * 5e3) + ',' + Math.round(p[i + 1] * 5e3) + ',' + Math.round(p[i + 2] * 5e3);
    for (let t = 0; t < n; t++) {
      const i = t * 9, ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.hypot(x, y, z) || 1;
      F.push([x / l, y / l, z / l, l]);
      for (let k = 0; k < 3; k++) { const q = key(i + k * 3); (map.get(q) || map.set(q, []).get(q)).push(t); }
    }
    const N = new Float32Array(p.length);
    for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
      const i = t * 9 + k * 3, f = F[t]; let x = 0, y = 0, z = 0;
      for (const j of map.get(key(i))) { const h = F[j]; if (f[0] * h[0] + f[1] * h[1] + f[2] * h[2] >= cos) { x += h[0] * h[3]; y += h[1] * h[3]; z += h[2] * h[3]; } }
      const l = Math.hypot(x, y, z) || 1; N[i] = x / l; N[i + 1] = y / l; N[i + 2] = z / l;
    }
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); return g;
  };
  // Split long edges so flat panels can be bent; neighbours always agree on the split, so no cracks.
  G.subdiv = (g, L, it = 7) => {
    let P = Array.from(flat(g).attributes.position.array); const len = (a, b) => Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]);
    for (let n = 0; n < it; n++) {
      const o = []; let any = false; const v = i => [P[i], P[i + 1], P[i + 2]], mid = (a, b) => [(P[a] + P[b]) / 2, (P[a + 1] + P[b + 1]) / 2, (P[a + 2] + P[b + 2]) / 2], put = (...t) => { for (const q of t) o.push(q[0], q[1], q[2]); };
      for (let i = 0; i < P.length; i += 9) {
        let [a, b, c] = [i, i + 3, i + 6], e = [len(a, b) > L, len(b, c) > L, len(c, a) > L]; const k = e[0] + e[1] + e[2];
        if (!k) { put(v(a), v(b), v(c)); continue; } any = true;
        if (k === 3) { const x = mid(a, b), y = mid(b, c), z = mid(c, a); put(v(a), x, z, x, v(b), y, z, y, v(c), x, y, z); continue; }
        while (k === 1 ? !e[0] : e[2]) { [a, b, c] = [b, c, a]; e = [e[1], e[2], e[0]]; }
        const x = mid(a, b); if (k === 1) put(v(a), x, v(c), x, v(b), v(c)); else { const y = mid(b, c); put(x, v(b), y, v(a), x, y, v(a), y, v(c)); }
      }
      P = o; if (!any) break;
    }
    const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); r.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(P.length), 3));
    r.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); return r;
  };
  // Cut triangles along axis planes so tight bends get a clean row of vertices.
  G.slice = (g, ax, vals) => {
    let P = Array.from(flat(g).attributes.position.array);
    for (const v of vals) {
      const o = [], put = (...t) => { for (const q of t) o.push(q[0], q[1], q[2]); };
      const cut = (a, b) => { if (a[ax] > b[ax]) [a, b] = [b, a]; const t = (v - a[ax]) / (b[ax] - a[ax]), r = [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t); r[ax] = v; return r; };
      for (let i = 0; i < P.length; i += 9) {
        let t = [0, 3, 6].map(k => [P[i + k], P[i + k + 1], P[i + k + 2]]), s = t.map(q => Math.abs(q[ax] - v) < 1e-5 ? 0 : Math.sign(q[ax] - v));
        if (!(s.includes(1) && s.includes(-1))) { put(...t); continue; }
        if (s.includes(0)) { while (s[0]) { t = [t[1], t[2], t[0]]; s = [s[1], s[2], s[0]]; } const m = cut(t[1], t[2]); put(t[0], t[1], m, t[0], m, t[2]); continue; }
        while (s[1] === s[0] || s[2] === s[0]) { t = [t[1], t[2], t[0]]; s = [s[1], s[2], s[0]]; }
        const m = cut(t[0], t[1]), n = cut(t[0], t[2]); put(t[0], m, n, m, t[1], t[2], m, t[2], n);
      }
      P = o;
    }
    const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); r.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(P.length), 3)); r.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); return r;
  };
  // Bend a panel and carry its normals through the bend's Jacobian: reflections stay smooth.
  G.bend = (g, f) => {
    const p = g.attributes.position, n = g.attributes.normal, e = 5e-4;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = (a, b) => a.map((v, k) => (v - b[k]) / (2 * e)), A = d(f(x + e, y, z), f(x - e, y, z)), B = d(f(x, y + e, z), f(x, y - e, z)), C = d(f(x, y, z + e), f(x, y, z - e));
      const X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], bc = X(B, C), ca = X(C, A), ab = X(A, B), s = Math.sign(A[0] * bc[0] + A[1] * bc[1] + A[2] * bc[2]) || 1, nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      const r = [0, 1, 2].map(k => (bc[k] * nx + ca[k] * ny + ab[k] * nz) * s), l = Math.hypot(...r), q = f(x, y, z); p.setXYZ(i, ...q); if (l > 1e-5) n.setXYZ(i, r[0] / l, r[1] / l, r[2] / l);
    } return g;
  };
  // Rounded box: every edge catches a highlight.
  G.rbox = (w, h, d, r = .02, k = 2, seg = 1) => {
    r = Math.min(r, w / 2, h / 2, d / 2);
    const n = 2 * k + seg, g = new THREE.BoxGeometry(1, 1, 1, n, n, n), p = g.attributes.position, N = g.attributes.normal;
    const m = (t, L) => { const i = Math.round((t + .5) * n); return i <= k ? -L / 2 + r * i / k : i >= n - k ? L / 2 - r * (n - i) / k : -L / 2 + r + (L - 2 * r) * (i - k) / seg; };
    for (let i = 0; i < p.count; i++) {
      const x = m(p.getX(i), w), y = m(p.getY(i), h), z = m(p.getZ(i), d);
      const cx = G.clamp(x, r - w / 2, w / 2 - r), cy = G.clamp(y, r - h / 2, h / 2 - r), cz = G.clamp(z, r - d / 2, d / 2 - r);
      let a = x - cx, b = y - cy, c = z - cz; const l = Math.hypot(a, b, c) || 1; a /= l; b /= l; c /= l;
      p.setXYZ(i, cx + a * r, cy + b * r, cz + c * r); N.setXYZ(i, a, b, c);
    }
    return g;
  };
  // Parametric surface f(u,v) -> [x,y,z], u,v in 0..1.
  G.surf = (f, nu, nv, flip) => {
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { pos.push(...f(i / nu, j / nv)); uv.push(i / nu, j / nv); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; flip ? idx.push(a, c, b, b, c, d) : idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setIndex(idx);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
  };
  G.tube = (pts, r, rs = 8, seg = 0, closed = false, tension = .5) => {
    const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), closed, 'catmullrom', tension);
    return new THREE.TubeGeometry(c, seg || pts.length * 6, r, rs, closed);
  };
  // Tapered limb between radii, used for trunks and branches.
  G.limb = (pts, r0, r1, rs = 7, sg = pts.length * 2) => {
    const c = new THREE.CatmullRomCurve3(pts), n = sg, g = new THREE.TubeGeometry(c, n, 1, rs), p = g.attributes.position;
    for (let i = 0; i <= n; i++) { const q = c.getPointAt(i / n), r = G.lerp(r0, r1, i / n); for (let k = 0; k <= rs; k++) { const j = i * (rs + 1) + k; p.setXYZ(j, q.x + (p.getX(j) - q.x) * r, q.y + (p.getY(j) - q.y) * r, q.z + (p.getZ(j) - q.z) * r); } }
    return g;
  };
}
