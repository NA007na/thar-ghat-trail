'use strict';
/* Frame pipeline (all linear HDR):
   1 planar reflection  - scene re-rendered from a mirrored camera with an oblique near plane at the water line
   2 main pass          - MSAA half-float colour + depth
   3 volumetric fog     - half-res ray march: animated 3D noise, shadow-mapped sun shafts, headlight cones, lamp glow
   4 fog composite      - depth-aware upsample
   5 emissive bloom     - soft-threshold, 6-level mip chain
   6 grade              - exposure, ACES, vignette, grain */
{
  const HF = THREE.HalfFloatType, V3 = THREE.Vector3, V4 = THREE.Vector4, M4 = THREE.Matrix4;
  G.Pipeline = class {
    constructor(r, scene, cam, sun) {
      Object.assign(this, { r, scene, cam, sun });
      this.cfg = { msaa: 4, refl: .5, steps: 36, fog: true, bloom: true, reflOn: true };
      this.qs = new THREE.Scene(); this.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.qs.add(this.quad);
      this.mc = new THREE.PerspectiveCamera(); this.rm = new M4();
      const v = value => ({ value }), sh = (u, f, o = {}) => new THREE.ShaderMaterial(Object.assign({ depthTest: false, depthWrite: false, uniforms: u, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'precision highp float;varying vec2 vUv;\n' + f }, o));
      this.fogU = { tD: v(null), tS: v(null), t3: v(G.tex.noise3), uIP: v(new M4()), uCW: v(new M4()), uSM: v(new M4()), uCam: v(new V3()), uAmb: v(new THREE.Color()), uSun: v(new THREE.Color()), uG: v(.60), uHL: v([new V3(), new V3()]), uHD: v(new V3()), uHI: v(0), uLp: v([new V4(), new V4()]), uLc: v([new THREE.Color(), new THREE.Color()]), uSOn: v(1), uSky: v(new THREE.Color()) };
      this.mFog = sh(Object.assign({}, G.U, this.fogU), `#include <packing>
        ${G.GLSL}
        precision highp sampler3D;
        uniform sampler2D tD,tS;uniform sampler3D t3;uniform mat4 uIP,uCW,uSM;uniform vec3 uCam,uAmb,uSun,uHL[2],uHD,uLc[2],uSky;uniform vec4 uLp[2];uniform float uG,uHI,uSOn;
        float dens(vec3 p){float y=max(p.y,0.);vec3 w=vec3(uTime*.55,0.,uTime*.3);
          float a=texture(t3,(p+w)*vec3(.0085,.017,.0085)).r,b=texture(t3,(p+w*1.7)*vec3(.031,.05,.031)).r;
          float n=smoothstep(.36,.66,a*.68+b*.32);return uFogDen*(exp(-y*uFogFall)*(.22+2.1*n)+.05);}
        float shadow(vec3 p){float s=terrSun(p);vec4 q=uSM*vec4(p,1.);if(uSOn<.5||any(lessThan(q.xyz,vec3(.003)))||any(greaterThan(q.xyz,vec3(.997))))return s;return s*step(q.z-.0015,unpackRGBAToDepth(texture2D(tS,q.xy)));}
        float hg(float c,float g){return (1.-g*g)/(12.566*pow(1.+g*g-2.*g*c,1.5));}
        void main(){
          float z=texture2D(tD,vUv).r;vec4 q=uIP*vec4(vec3(vUv,z)*2.-1.,1.);vec3 wp=(uCW*vec4(q.xyz/q.w,1.)).xyz,d=wp-uCam;float L=length(d);d/=L;float T=min(L,1100.);if(z>=.99999)T=1100.;
          ivec2 b=ivec2(gl_FragCoord.xy)&3;int bi=b.x+b.y*4;float bay[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);float j=(bay[bi]+.5)/16.;
          float c=dot(d,uSunDir),ph=mix(.0796,hg(c,uG),.72)+.02;vec3 S=vec3(0.);float tr=1.,p0=0.;
          for(int i=0;i<STEPS;i++){
            float u=(float(i)+1.)/float(STEPS),t1=T*u*u*(.25+.75*u),t=mix(p0,t1,j),dt=t1-p0;p0=t1;vec3 p=uCam+d*t;float k=dens(p);
            vec3 li=uSun*ph*shadow(p)*3.5+mix(uAmb,uSky,smoothstep(0.,40.,p.y)*.5);
            if(uHI>0.)for(int h=0;h<2;h++){vec3 v=p-uHL[h];float r=length(v),a=dot(v/r,uHD);li+=vec3(1.,.86,.66)*uHI*smoothstep(.87,.985,a)/(1.+r*r*.018)*(1.+2.*pow(max(dot(-d,uHD),0.),4.));}
            for(int h=0;h<2;h++){vec3 v=p-uLp[h].xyz;li+=uLc[h]/(1.+dot(v,v)*uLp[h].w);}
            float e=exp(-k*dt);S+=tr*li*(1.-e);tr*=e;if(tr<.004)break;}
          gl_FragColor=vec4(S,tr);}`, { defines: { STEPS: 36 } });
      this.mComp = sh({ tC: v(null), tF: v(null), tD: v(null), uPx: v(new THREE.Vector2()), uN: v(new THREE.Vector2()), uOn: v(1) }, `uniform sampler2D tC,tF,tD;uniform vec2 uPx,uN;uniform float uOn;
        float lz(float z){return uN.x*uN.y/(uN.y-z*(uN.y-uN.x));}
        void main(){vec4 c=texture2D(tC,vUv);c.rgb=min(max(c.rgb,0.),vec3(90.));if(uOn>.5){float z=lz(texture2D(tD,vUv).r);vec4 s=vec4(0.);float w=0.;
          for(int y=-2;y<2;y++)for(int x=-2;x<2;x++){vec2 u=vUv+(vec2(x,y)+.5)*uPx;float q=lz(texture2D(tD,u).r),k=1./(.002+abs(q-z)/z);s+=texture2D(tF,u)*k;w+=k;}
          s/=w;c.rgb=c.rgb*s.a+s.rgb;}gl_FragColor=vec4(c.rgb,1.);}`);
      this.mPre = sh({ tC: v(null), uPx: v(new THREE.Vector2()), uT: v(1.1) }, `uniform sampler2D tC;uniform vec2 uPx;uniform float uT;
        vec3 g(vec2 o){vec3 c=texture2D(tC,vUv+o*uPx).rgb;float l=max(c.r,max(c.g,c.b)),k=clamp(l-uT*.5,0.,uT);k=k*k/(2.*uT+1e-4);c*=max(k,l-uT)/max(l,1e-4);return c/(1.+max(c.r,max(c.g,c.b))*.12);}
        void main(){vec3 c=g(vec2(-1,-1))+g(vec2(1,-1))+g(vec2(-1,1))+g(vec2(1,1));c*=.25;gl_FragColor=vec4(c/(1.-min(max(c.r,max(c.g,c.b))*.12,.9)),1.);}`);
      this.mDown = sh({ tC: v(null), uPx: v(new THREE.Vector2()) }, `uniform sampler2D tC;uniform vec2 uPx;vec3 g(float x,float y){return texture2D(tC,vUv+vec2(x,y)*uPx).rgb;}
        void main(){vec3 c=g(0.,0.)*.125+(g(-2.,-2.)+g(2.,-2.)+g(-2.,2.)+g(2.,2.))*.03125+(g(0.,-2.)+g(0.,2.)+g(-2.,0.)+g(2.,0.))*.0625+(g(-1.,-1.)+g(1.,-1.)+g(-1.,1.)+g(1.,1.))*.125;gl_FragColor=vec4(c,1.);}`);
      this.mUp = sh({ tC: v(null), uPx: v(new THREE.Vector2()), uW: v(1) }, `uniform sampler2D tC;uniform vec2 uPx;uniform float uW;vec3 g(float x,float y){return texture2D(tC,vUv+vec2(x,y)*uPx).rgb;}
        void main(){vec3 c=g(0.,0.)*.25+(g(-1.,0.)+g(1.,0.)+g(0.,-1.)+g(0.,1.))*.125+(g(-1.,-1.)+g(1.,-1.)+g(-1.,1.)+g(1.,1.))*.0625;gl_FragColor=vec4(c*uW,1.);}`, { blending: THREE.AdditiveBlending, transparent: true });
      this.mFin = sh({ tC: v(null), tB: v(null), uEx: v(1), uBl: v(.16), uT: v(0), uAs: v(1.7), uTint: v(new THREE.Color(1, 1, 1)), uSat: v(1.08), uPx: v(new THREE.Vector2()) }, `uniform sampler2D tC,tB;uniform float uEx,uBl,uT,uAs,uSat;uniform vec3 uTint;uniform vec2 uPx;
        vec3 aces(vec3 c){c=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*c;c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.432951)+.238081);return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.);}
        float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
        void main(){vec2 d=vUv-.5;float r2=dot(d*vec2(1.,1./uAs*1.2),d);vec3 c=texture2D(tC,vUv).rgb;
          c.r=mix(c.r,texture2D(tC,vUv+d*r2*.006).r,.8);c.b=mix(c.b,texture2D(tC,vUv-d*r2*.006).b,.8);
          vec3 a=texture2D(tC,vUv+vec2(uPx.x,0.)).rgb,b=texture2D(tC,vUv-vec2(uPx.x,0.)).rgb,e=texture2D(tC,vUv+vec2(0.,uPx.y)).rgb,f=texture2D(tC,vUv-vec2(0.,uPx.y)).rgb;c=clamp(c+(c-(a+b+e+f)*.25)*.65,min(c,min(min(a,b),min(e,f)))*.85,max(c,max(max(a,b),max(e,f)))*1.1);
          c+=texture2D(tB,vUv).rgb*uBl;c*=uEx*uTint*(1.-r2*1.05);float l=dot(c,vec3(.2126,.7152,.0722));c=max(mix(vec3(l),c,uSat),0.);c=aces(c*1.45);
          c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));c+=(h(gl_FragCoord.xy+fract(uT)*91.)-.5)*.018;gl_FragColor=vec4(c,1.);}`);
    }
    size(w, h, s) {
      w = Math.max(2, Math.round(w * s)); h = Math.max(2, Math.round(h * s)); const c = this.cfg, key = [w, h, c.msaa, c.refl].join(); if (key === this.key) return; this.key = key;
      for (const t of [this.main, this.fogT, this.comp, this.refl, ...(this.bl || [])]) if (t) { t.depthTexture && t.depthTexture.dispose(); t.dispose(); }
      const o = { type: HF, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
      this.main = new THREE.WebGLRenderTarget(w, h, { type: HF, samples: c.msaa, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
      this.fogT = new THREE.WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), o); this.comp = new THREE.WebGLRenderTarget(w, h, o);
      this.refl = new THREE.WebGLRenderTarget(Math.round(w * c.refl), Math.round(h * c.refl), { type: HF }); this.bl = []; for (let i = 0, a = w, b = h; i < 6; i++) { a = Math.max(4, a >> 1); b = Math.max(4, b >> 1); this.bl.push(new THREE.WebGLRenderTarget(a, b, o)); }
      this.mFin.uniforms.uAs.value = w / h; this.mFin.uniforms.uPx.value.set(1 / w, 1 / h);
    }
    pass(m, t) { this.quad.material = m; this.r.setRenderTarget(t); this.r.render(this.qs, this.qc); }
    reflect(water) {
      const { cam, mc, r, scene } = this, U = G.U; cam.updateMatrixWorld();
      // mirror the camera across y = 0
      const e = cam.matrixWorld.elements, p = new V3(e[12], -e[13], e[14]), f = new V3(-e[8], e[9], -e[10]), up = new V3(e[4], -e[5], e[6]);
      mc.position.copy(p); mc.up.copy(up); mc.lookAt(p.clone().add(f)); mc.projectionMatrix.copy(cam.projectionMatrix); mc.updateMatrixWorld(); mc.near = cam.near; mc.far = cam.far;
      this.rm.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(mc.projectionMatrix).multiply(mc.matrixWorldInverse); water.uniforms.uReflM.value.copy(this.rm);
      const pl = new THREE.Plane(new V3(0, 1, 0), .02).applyMatrix4(mc.matrixWorldInverse), c = new V4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), P = mc.projectionMatrix.elements;
      const q = new V4((Math.sign(c.x) + P[8]) / P[0], (Math.sign(c.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]); c.multiplyScalar(2 / c.dot(q)); P[2] = c.x; P[6] = c.y; P[10] = c.z + 1; P[14] = c.w; mc.projectionMatrixInverse.copy(mc.projectionMatrix).invert();
      U.uFogA.value = 1; r.setRenderTarget(this.refl); r.clear(); r.render(scene, mc); U.uFogA.value = 0; water.uniforms.tRefl.value = this.refl.texture;
    }
    render(o) {
      const { r, cam, scene, cfg } = this; r.shadowMap.needsUpdate = true; r.info.reset();
      if (cfg.reflOn && o.waterVisible) this.reflect(o.water);
      r.setRenderTarget(this.main); r.clear(); r.render(scene, cam);
      const F = this.fogU, D = this.main.depthTexture, C = this.mComp.uniforms, w = this.main.width, h = this.main.height;
      if (cfg.fog) {
        if (this.mFog.defines.STEPS !== cfg.steps) { this.mFog.defines.STEPS = cfg.steps; this.mFog.needsUpdate = true; }
        F.tD.value = D; F.tS.value = this.sun.shadow.map ? this.sun.shadow.map.texture : null; F.uSOn.value = F.tS.value ? 1 : 0; F.uIP.value.copy(cam.projectionMatrixInverse); F.uCW.value.copy(cam.matrixWorld); F.uSM.value.copy(this.sun.shadow.matrix); F.uCam.value.setFromMatrixPosition(cam.matrixWorld); this.pass(this.mFog, this.fogT);
      }
      C.tC.value = this.main.texture; C.tF.value = this.fogT.texture; C.tD.value = D; C.uPx.value.set(1 / this.fogT.width, 1 / this.fogT.height); C.uN.value.set(cam.near, cam.far); C.uOn.value = cfg.fog ? 1 : 0; this.pass(this.mComp, this.comp);
      const B = this.bl; this.mPre.uniforms.tC.value = this.comp.texture; this.mPre.uniforms.uPx.value.set(1 / w, 1 / h); this.pass(this.mPre, B[0]);
      if (cfg.bloom) {
        for (let i = 1; i < 6; i++) { const u = this.mDown.uniforms; u.tC.value = B[i - 1].texture; u.uPx.value.set(1 / B[i - 1].width, 1 / B[i - 1].height); this.pass(this.mDown, B[i]); }
        this.r.autoClear = false; for (let i = 5; i > 0; i--) { const u = this.mUp.uniforms; u.tC.value = B[i].texture; u.uPx.value.set(1 / B[i].width, 1 / B[i].height); u.uW.value = .85; this.pass(this.mUp, B[i - 1]); } this.r.autoClear = true;
      }
      const u = this.mFin.uniforms; u.tC.value = this.comp.texture; u.tB.value = B[0].texture; u.uT.value = o.time; this.pass(this.mFin, null);
    }
  };
}
