'use strict';
// PBR texture sets, baked on the GPU at load. Each set is two tiling maps:
//   a = albedo (gamma 2) + height,  b = normal.xy + roughness + ambient occlusion
{
  const LIB = `
    precision highp float; varying vec2 vUv; uniform int uMode; uniform float uSize;
    vec2 H2(vec2 p,float P){p=mod(p,P);vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
    float H1(vec2 p,float P){return H2(p,P).x;}
    float N(vec2 p,float P){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
      return mix(mix(H1(i,P),H1(i+vec2(1,0),P),f.x),mix(H1(i+vec2(0,1),P),H1(i+1.,P),f.x),f.y);}
    float F(vec2 u,float P){float s=0.,a=.5;for(int i=0;i<6;i++){s+=a*N(u*P,P);P*=2.;a*=.5;u+=.371;}return s;}
    // Worley: x = nearest distance, y = distance to cell border, z = cell id
    vec3 W(vec2 u,float P){vec2 p=u*P,i=floor(p),f=fract(p);float d=9.,d2=9.,id=0.;
      for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),o=H2(i+g,P);float q=length(g+.1+.8*o-f);if(q<d){d2=d;d=q;id=H1(i+g+19.,P);}else if(q<d2)d2=q;}
      return vec3(d,d2-d,id);}
    float S(float a,float b,float x){return smoothstep(a,b,x);}
  `;
  const END = `
    void main(){vec3 c;float h,r;vec2 u=vUv;m(u,c,h,r);
      if(uMode==0){gl_FragColor=vec4(sqrt(clamp(c,0.,1.)),h);return;}
      float e=1./uSize,hx,hy,q,k=0.;vec3 t;m(u+vec2(e,0),t,hx,q);m(u+vec2(0,e),t,hy,q);
      vec2 n=vec2(h-hx,h-hy)*uSize*STR;n/=sqrt(1.+dot(n,n));
      float a=0.;for(int i=0;i<8;i++){float g=float(i)*.785;m(u+vec2(cos(g),sin(g))*.012,t,q,k);a+=max(0.,q-h);}
      gl_FragColor=vec4(n*.5+.5,clamp(r,.03,1.),clamp(1.-a*AOK,0.,1.));}
  `;
  const DEF = {
    // leafy soil: matted grass stems, moss and litter
    grass: ['.018', '.42', `void m(vec2 u,out vec3 c,out float h,out float r){
      float f=F(u,6.),g=F(u+.3,24.),s=0.;
      vec2 A[6]=vec2[6](vec2(84,36),vec2(36,-84),vec2(72,60),vec2(96,-24),vec2(-60,84),vec2(24,96)),B[6]=vec2[6](vec2(0,12),vec2(12,0),vec2(12,-12),vec2(0,12),vec2(12,12),vec2(12,0));
      for(int i=0;i<6;i++){float a=float(i);vec2 w=u+vec2(F(u+a*.17,6.),F(u+a*.31,6.))*.07;vec2 q=vec2(dot(w,A[i]),dot(w,B[i]))+a*3.;
        float n=N(q,12.);s=max(s,S(.6,.98,n)*(.45+.55*N(q*.5+a,6.)));}
      h=f*.55+s*.35+g*.2;c=mix(vec3(.055,.05,.022),vec3(.075,.13,.028),S(.3,.6,f+s*.35));
      c=mix(c,vec3(.17,.23,.055),s*.7);c=mix(c,vec3(.16,.105,.045),S(.62,.75,g)*.6);r=.92-.12*s;}`],
    // red laterite mud: clods, embedded pebbles, fine cracks
    mud: ['.03', '.4', `void m(vec2 u,out vec3 c,out float h,out float r){
      float f=F(u,5.),g=F(u+.7,28.);vec3 w=W(u+F(u,8.)*.02,22.),k=W(u+F(u+.2,12.)*.03,9.);
      float pr=fract(w.z*37.7),peb=S(.14+.24*pr,.06,w.x)*step(.86,w.z),crk=S(.06,.0,k.y)*S(.56,.7,F(u+.55,4.))*.35;
      h=f*.62+g*.2+F(u+.15,13.)*.22+peb*.22-crk*.12;
      c=mix(vec3(.17,.052,.02),vec3(.40,.155,.062),S(.25,.75,f*.7+g*.4));c=mix(c,vec3(.30,.17,.10)*(.6+w.z*.6),peb);c*=1.-crk*.45;
      r=.86-.25*S(.45,.3,f);}`],
    // basalt: stacked strata, fractures, lichen
    rock: ['.05', '.45', `void m(vec2 u,out vec3 c,out float h,out float r){
      float f=F(u,4.),g=F(u+.4,20.),st=F(vec2(u.x*1.,u.y*1.)+vec2(0.,f*.12),3.);vec3 k=W(u+vec2(F(u,6.),F(u+.33,6.))*.26,6.),k2=W(u+vec2(F(u+.5,9.),F(u+.2,9.))*.12,19.);
      float crk=S(.09,0.,k.y),c2=S(.06,0.,k2.y)*.5;h=f*.7+k.z*.18+g*.3-crk*.16-c2*.1;
      c=mix(vec3(.065,.058,.052),vec3(.24,.215,.185),S(.25,.8,f*.6+g*.5));c*=.75+.4*k.z;c=mix(c,vec3(.26,.27,.15),S(.58,.7,F(u+.9,9.))*.55);
      c*=1.-crk*.3-c2*.3;r=.82-.12*g;}`],
    // river gravel: three pebble sizes
    gravel: ['.045', '.55', `void m(vec2 u,out vec3 c,out float h,out float r){
      vec3 a=W(u,11.),b=W(u+.37,24.),d=W(u+.11,52.);float ha=S(.52,.05,a.x)*step(.35,a.z),hb=S(.5,.05,b.x),hd=S(.5,.1,d.x);
      float t=ha>.12?a.z:hb>.15?b.z:d.z;h=max(ha*.95,max(hb*.55,hd*.3))+F(u,30.)*.08;
      c=mix(vec3(.12,.10,.085),vec3(.38,.34,.29),fract(t*7.3));c=mix(c,vec3(.30,.17,.11),step(.82,fract(t*13.7)));c*=.35+.75*S(.05,.45,h);c*=.85+.3*F(u,40.);r=.72;}`],
    // tree bark: vertical plates
    bark: ['.05', '.5', `void m(vec2 u,out vec3 c,out float h,out float r){
      float w=F(u,5.);vec2 q=vec2(u.x*4.+w*.5,u.y+w*.2);vec3 k=W(q,8.);float f=F(u,16.);
      float g=abs(N(vec2(u.x*20.+w*5.,u.y*4.),4.)-.5)*2.;h=S(0.,.4,k.y)*.34+g*.36+f*.4;
      c=mix(vec3(.035,.025,.018),vec3(.20,.155,.11),S(.2,.9,h));c=mix(c,vec3(.13,.17,.07),S(.55,.7,w)*.45);r=.9;}`],
    // moulded plastic / leather grain
    grain: ['.012', '.3', `void m(vec2 u,out vec3 c,out float h,out float r){vec3 a=W(u,46.);h=S(0.,.3,a.y)*.6+F(u,60.)*.25;c=vec3(.75+.25*h);r=.5+.25*F(u,20.);}`],
    // water ripples (height used only for its normal)
    wave: ['.022', '0.', `void m(vec2 u,out vec3 c,out float h,out float r){float a=F(u,6.),b=F(u.yx+.4,11.);h=1.-abs(a-.5)*1.7-abs(b-.5)*.9;h=h*.6+F(u,20.)*.25;c=vec3(h);r=.1;}`]
  };

  G.bakeTextures = renderer => {
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sc = new THREE.Scene(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); sc.add(quad);
    const T = G.tex = {}, S = 1024, an = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    for (const [k, [str, ao, src]] of Object.entries(DEF)) {
      quad.material = new THREE.ShaderMaterial({
        depthTest: false, uniforms: { uMode: { value: 0 }, uSize: { value: S } },
        vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: `#define STR ${str}\n#define AOK ${ao}\n` + LIB + src + END
      });
      T[k] = ['a', 'b'].map((_, i) => {
        const rt = new THREE.WebGLRenderTarget(S, S, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: an });
        quad.material.uniforms.uMode.value = i; renderer.setRenderTarget(rt); renderer.render(sc, cam); return rt.texture;
      });
      quad.material.dispose();
    }
    renderer.setRenderTarget(null);

    // Tiling 3D noise for volumetric fog.
    const n = 48, d = new Uint8Array(n * n * n), R = G.rng(5), lat = q => { const a = new Float32Array(q * q * q); for (let i = 0; i < a.length; i++) a[i] = R(); return a; };
    const oct = [[4, .5], [8, .28], [16, .15], [24, .07]].map(([q, w]) => [q, w, lat(q)]), f = t => t * t * (3 - 2 * t);
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let s = 0;
      for (const [q, w, L] of oct) {
        const X = x / n * q, Y = y / n * q, Z = z / n * q, i = X | 0, j = Y | 0, k = Z | 0, a = f(X - i), b = f(Y - j), c = f(Z - k), i1 = (i + 1) % q, j1 = (j + 1) % q, k1 = (k + 1) % q;
        const at = (i, j, k) => L[i + q * (j + q * k)], l = G.lerp;
        s += w * l(l(l(at(i, j, k), at(i1, j, k), a), l(at(i, j1, k), at(i1, j1, k), a), b), l(l(at(i, j, k1), at(i1, j, k1), a), l(at(i, j1, k1), at(i1, j1, k1), a), b), c);
      }
      d[x + n * (y + n * z)] = s * 255;
    }
    const t3 = T.noise3 = new THREE.Data3DTexture(d, n, n, n);
    t3.format = THREE.RedFormat; t3.minFilter = t3.magFilter = THREE.LinearFilter; t3.wrapS = t3.wrapT = t3.wrapR = THREE.RepeatWrapping; t3.unpackAlignment = 1; t3.needsUpdate = true;
  };

  // ---- Canvas textures: foliage cards and lettering ----
  const cv = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  G.canvasTex = cv;
  const leaf = (g, x, y, a, l, w, col, vein) => {
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = col; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * .4, -w, l, 0); g.quadraticCurveTo(l * .4, w, 0, 0); g.fill();
    g.fillStyle = 'rgba(0,0,0,.13)'; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * .4, w, l, 0); g.lineTo(0, 0); g.fill();
    g.strokeStyle = vein; g.lineWidth = 1.4; g.beginPath(); g.moveTo(0, 0); g.lineTo(l * .92, 0); g.stroke(); g.restore();
  };
  G.makeFoliage = () => {
    const R = G.rng(21);
    const bg = (g, w, h, c) => { g.fillStyle = c; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.globalAlpha = .996; g.fillRect(0, 0, w, h); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; };
    G.tex.leaf = cv(512, 512, (g, w, h) => {
      bg(g, w, h, '#3d5a1c');
      for (let k = 0; k < 7; k++) {
        const a0 = k / 7 * 6.283 + R() * .6, L = 150 + R() * 75; g.strokeStyle = '#4a3b22'; g.lineWidth = 4; g.beginPath(); g.moveTo(256, 256); g.lineTo(256 + Math.cos(a0) * L, 256 + Math.sin(a0) * L); g.stroke();
        for (let i = 0; i < 15; i++) { const t = .15 + .85 * i / 14, s = i % 2 ? 1 : -1, hu = 74 + R() * 28, li = 21 + R() * 20; leaf(g, 256 + Math.cos(a0) * L * t, 256 + Math.sin(a0) * L * t, a0 + s * (.5 + R() * .6) * (i === 14 ? .1 : 1), 48 + R() * 28, 15 + R() * 8, `hsl(${hu},${44 + R() * 18}%,${li}%)`, 'rgba(190,205,120,.5)'); }
      }
    });
    G.tex.frond = cv(256, 1024, (g, w, h) => {
      bg(g, w, h, '#48661f');
      for (let i = 0; i < 88; i++) { const t = i / 88, y = h - 14 - t * (h - 50), L = 122 * Math.sin(Math.min(1, t * 2.4 + .22) * 1.57) * (1 - t * t * .72); for (const s of [-1, 1]) leaf(g, 128, y, s > 0 ? -.5 - t * .35 : Math.PI + .5 + t * .35, L, 6.5, `hsl(${76 + R() * 16},${46 + R() * 14}%,${23 + R() * 16}%)`, 'rgba(200,215,130,.4)'); }
      g.strokeStyle = '#8f9447'; g.lineWidth = 6; g.beginPath(); g.moveTo(128, h); g.lineTo(128, 24); g.stroke();
    });
    G.tex.fern = cv(256, 512, (g, w, h) => {
      bg(g, w, h, '#46691f');
      for (const [bx, lean, L] of [[128, 0, 470], [112, -.42, 380], [146, .42, 390], [120, -.75, 290], [138, .75, 300]]) {
        g.strokeStyle = '#5d7a2c'; g.lineWidth = 6; g.beginPath(); for (let i = 0; i <= 20; i++) { const t = i / 20, x = bx + Math.sin(lean * (.45 + t * .4)) * L * t, y = h - 6 - Math.cos(lean * .8) * L * t; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
        for (let i = 0; i < 46; i++) { const t = i / 46, a = -1.57 + lean * (.45 + t * .75), x = bx + Math.sin(lean * (.45 + t * .4)) * L * t, y = h - 6 - Math.cos(lean * .8) * L * t, l = 46 * (1 - t) * Math.min(1, t * 5 + .3) + 5; for (const s of [-1, 1]) leaf(g, x, y, a + s * 1.0, l, 4.6, `hsl(${80 + R() * 18},${48 + R() * 14}%,${22 + R() * 17}%)`, 'rgba(180,210,120,.3)'); }
      }
    });
  };
  G.textTex = (txt, o = {}) => cv(o.w || 512, o.h || 128, (g, w, h) => {
    if (o.bg) { g.fillStyle = o.bg; g.fillRect(0, 0, w, h); }
    g.font = `${o.weight || 900} ${o.px || 96}px "Saira", "Arial Black", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = o.fg || '#e8e8e6';
    if ('letterSpacing' in g) g.letterSpacing = (o.ls || 0) + 'px'; g.fillText(txt, w / 2, h / 2 + 4);
  });
}
