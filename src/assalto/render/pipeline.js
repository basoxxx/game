// Assalto Baso — the rendering pipeline ("look moderno"), reusable by every mode and by other games.
// A browser cannot run DLSS: this approximates the look of AI-upscaled PC games with what WebGL2 offers.
//   high: the 3D scene at a dynamic internal resolution (Super risoluzione: Qualità 0.77 / Bilanciato 0.67 /
//         Prestazioni 0.5 of the output, raised or lowered to hold 60 fps), sub-pixel camera jitter + temporal
//         accumulation with depth reprojection and neighbourhood clamping (TAA), GTAO, a subtle bloom, ACES
//         Filmic tone mapping, then one full-resolution pass that upsamples with contrast-adaptive sharpening
//         (CAS-like), grades (S-curve, saturation, split toning), vignette, fine film grain and an optional
//         camera motion blur.
//   med:  full resolution (or 0.85 with Super risoluzione on), tone mapping, FXAA + sharpening + grade.
//   low:  the scene straight to the canvas with ACES tone mapping: the lean path for phones.
// Overlay scenes (the first-person weapon) are drawn after the world with a cleared depth buffer and go
// through the same tone mapping (not through TAA / AO).
//   const P = new Pipeline(renderer, { tier, sr: 'bilanciato', motionBlur: false })
//   P.setScene(scene, camera); P.addOverlay(scene2, camera2); P.resize(w, h, pr); P.render(dt)
//   P.dynamic = true (adapts the internal scale), P.scale (current), P.disable('ao' | 'bloom' | 'taa' | 'grain')
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export const SR_PRESETS = {
  qualita: { name: 'Qualità', scale: 0.77, min: 0.67, max: 0.9 },
  bilanciato: { name: 'Bilanciato', scale: 0.67, min: 0.55, max: 0.8 },
  prestazioni: { name: 'Prestazioni', scale: 0.5, min: 0.45, max: 0.62 },
  off: { name: 'Nativa', scale: 1, min: 0.75, max: 1 },
};
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
// Halton(2,3) jitter sequence
const HALTON = Array.from({ length: 8 }, (_, i) => { const h = (b, n) => { let f = 1, r = 0; while (n > 0) { f /= b; r += f * (n % b); n = Math.floor(n / b); } return r; }; return [h(2, i + 1) - 0.5, h(3, i + 1) - 0.5]; });

// ── temporal accumulation: reprojects the history with the depth of the current frame, clamps it to the
// 3x3 neighbourhood of the current pixel (no ghosting on moving players) and blends 10% of the new frame.
// It draws the scene itself (jittered camera) into its own target with a depth texture, then resolves into the
// composer's write buffer: the depth it reprojects with is never attached to the framebuffer being written.
class TAAPass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene; this.camera = camera; this.needsSwap = true; this.reset = true;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true });
    this.rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.FloatType);
    this.hist = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.ri = 0;
    this.prevVP = new THREE.Matrix4(); this.curVP = new THREE.Matrix4(); this.invVP = new THREE.Matrix4();
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tCur: { value: null }, tDepth: { value: null }, tHist: { value: null }, uInvVP: { value: this.invVP }, uPrevVP: { value: this.prevVP }, uTexel: { value: new THREE.Vector2() }, uReset: { value: 1 }, uAlpha: { value: 0.1 } },
      vertexShader: VS,
      fragmentShader: /* glsl */`
        uniform sampler2D tCur, tDepth, tHist; uniform mat4 uInvVP, uPrevVP; uniform vec2 uTexel; uniform float uReset, uAlpha; varying vec2 vUv;
        vec3 toY(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
        vec3 fromY(vec3 y) { return vec3(y.x + y.y - y.z, y.x + y.z, y.x - y.y - y.z); }
        void main() {
          vec3 c = texture2D(tCur, vUv).rgb;
          if (uReset > 0.5) { gl_FragColor = vec4(c, 1.0); return; }
          float d = texture2D(tDepth, vUv).x;
          vec4 wp = uInvVP * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); wp /= wp.w;
          vec4 pp = uPrevVP * wp; vec2 puv = pp.xy / pp.w * 0.5 + 0.5;
          vec3 mn = toY(c), mx = mn, sum = mn, sq = mn * mn;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            if (i == 0 && j == 0) continue;
            vec3 s = toY(texture2D(tCur, vUv + vec2(float(i), float(j)) * uTexel).rgb); mn = min(mn, s); mx = max(mx, s); sum += s; sq += s * s;
          }
          // variance clipping box, intersected with min/max
          vec3 mu = sum / 9.0, sg = sqrt(max(sq / 9.0 - mu * mu, 0.0));
          mn = max(mn, mu - sg * 1.25); mx = min(mx, mu + sg * 1.25);
          vec3 h = toY(texture2D(tHist, puv).rgb);
          h = clamp(h, mn, mx);
          float off = step(0.0, puv.x) * step(puv.x, 1.0) * step(0.0, puv.y) * step(puv.y, 1.0);
          float a = mix(1.0, uAlpha, off);
          gl_FragColor = vec4(max(fromY(mix(h, toY(c), a)), 0.0), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.mat);
  }
  setSize(w, h) { this.rt.setSize(w, h); for (const r of this.hist) r.setSize(w, h); this.mat.uniforms.uTexel.value.set(1 / w, 1 / h); this.reset = true; }
  render(renderer, writeBuffer) {
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(this.scene, this.camera);
    const U = this.mat.uniforms, out = this.hist[this.ri ^ 1];
    U.tCur.value = this.rt.texture; U.tDepth.value = this.rt.depthTexture; U.tHist.value = this.hist[this.ri].texture; U.uReset.value = this.reset ? 1 : 0;
    U.uInvVP.value.copy(this.curVP).invert();
    renderer.setRenderTarget(out); this.quad.render(renderer);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
    this.prevVP.copy(this.curVP); this.ri ^= 1; this.reset = false;
  }
  dispose() { this.rt.depthTexture?.dispose(); this.rt.dispose(); for (const r of this.hist) r.dispose(); this.mat.dispose(); this.quad.dispose(); }
}

// ── the full-resolution output pass: upsample + FXAA (medium) + CAS sharpening + grade + vignette + grain + blur
const FinalShader = {
  uniforms: {
    tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) }, uSharp: { value: 0.6 }, uFxaa: { value: 0 },
    uCon: { value: 1.06 }, uSat: { value: 1.06 }, uVig: { value: 0.28 }, uGrain: { value: 0.018 }, uTime: { value: 0 }, uBlur: { value: new THREE.Vector2() }, uWarm: { value: 0.025 }, uFlash: { value: new THREE.Vector4(0, 0, 0, 0) },
  },
  vertexShader: VS,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform vec2 uTexel, uBlur; uniform float uSharp, uFxaa, uCon, uSat, uVig, uGrain, uTime, uWarm; uniform vec4 uFlash; varying vec2 vUv;
    vec3 tx(vec2 uv) { return texture2D(tDiffuse, uv).rgb; }
    float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
    vec3 fxaa(vec2 uv) {
      vec3 cM = tx(uv), cNW = tx(uv + vec2(-1.0, -1.0) * uTexel), cNE = tx(uv + vec2(1.0, -1.0) * uTexel), cSW = tx(uv + vec2(-1.0, 1.0) * uTexel), cSE = tx(uv + vec2(1.0, 1.0) * uTexel);
      float lM = lum(cM), lNW = lum(cNW), lNE = lum(cNE), lSW = lum(cSW), lSE = lum(cSE);
      float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
      if (lMax - lMin < max(0.03, lMax * 0.12)) return cM;
      vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
      float red = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
      dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -8.0, 8.0) * uTexel;
      vec3 a = 0.5 * (tx(uv + dir * (1.0 / 3.0 - 0.5)) + tx(uv + dir * (2.0 / 3.0 - 0.5)));
      vec3 b = a * 0.5 + 0.25 * (tx(uv - dir * 0.5) + tx(uv + dir * 0.5));
      float lb = lum(b); return (lb < lMin || lb > lMax) ? a : b;
    }
    float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    void main() {
      vec2 uv = vUv;
      vec3 c = uFxaa > 0.5 ? fxaa(uv) : tx(uv);
      if (dot(uBlur, uBlur) > 1e-7) { vec3 acc = c; for (int i = 1; i < 6; i++) { float f = float(i) / 5.0 - 0.5; acc += tx(uv + uBlur * f); } c = acc / 6.0; }
      if (uSharp > 0.0) {
        vec3 a = tx(uv + vec2(0.0, -uTexel.y)), b = tx(uv + vec2(-uTexel.x, 0.0)), d = tx(uv + vec2(uTexel.x, 0.0)), e = tx(uv + vec2(0.0, uTexel.y));
        vec3 mn = min(c, min(min(a, b), min(d, e))), mx = max(c, max(max(a, b), max(d, e)));
        vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
        vec3 w = -amp * mix(0.125, 0.2, uSharp);
        c = clamp((c + (a + b + d + e) * w) / (1.0 + 4.0 * w), 0.0, 1.0);
      }
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      vec3 s = c * c * (3.0 - 2.0 * c); c = mix(c, s, uCon - 1.0);
      c += uWarm * vec3(1.0, 0.4, -0.5) * smoothstep(0.5, 1.0, l) + uWarm * vec3(-0.3, 0.0, 0.45) * (1.0 - smoothstep(0.0, 0.3, l));
      vec2 dv = vUv - 0.5; dv.x *= 1.3; c *= mix(1.0, 1.0 - smoothstep(0.2, 0.95, length(dv)), uVig);
      c += (hash(vUv * 1000.0 + uTime) - 0.5) * uGrain;
      c = mix(c, uFlash.rgb, uFlash.a);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

export class Pipeline {
  constructor(renderer, o = {}) {
    this.r = renderer; this.tier = o.tier || 'high'; this.sr = SR_PRESETS[o.sr] ? o.sr : 'bilanciato'; this.motionBlur = !!o.motionBlur;
    this.overlays = []; this.scene = null; this.camera = null; this.comp = null; this.frame = 0; this.off = new Set();
    this.scale = this.tier === 'high' ? SR_PRESETS[this.sr].scale : this.tier === 'med' ? (this.sr === 'off' ? 1 : 0.85) : 1;
    this.dynamic = this.tier !== 'low' && this.sr !== 'off'; this.ms = 16; this.adaptT = 0;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = o.exposure ?? 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.blur = new THREE.Vector2(); this.flash = new THREE.Vector4(0, 0, 0, 0);
  }
  setScene(scene, camera) { this.scene = scene; this.camera = camera; this.build(); }
  addOverlay(scene, camera) { this.overlays.push({ scene, camera }); this.build(); }
  build() {
    this.disposeComp();
    if (!this.scene || this.tier === 'low') return;
    const r = this.r, size = r.getSize(new THREE.Vector2()), pr = r.getPixelRatio();
    try {
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true });
      const comp = this.comp = new EffectComposer(r, rt);
      comp.setPixelRatio(pr * this.scale); comp.setSize(size.x, size.y);
      // the world: plain (medium, or TAA switched off) or jittered and accumulated (high)
      const rp = this.rp = new RenderPass(this.scene, this.camera); comp.addPass(rp);
      if (this.tier === 'high') {
        this.taa = new TAAPass(this.scene, this.camera); comp.addPass(this.taa);
        try {
          const g = this.ao = new GTAOPass(this.scene, this.camera, Math.round(size.x * pr * this.scale), Math.round(size.y * pr * this.scale));
          g.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.2, scale: 1, samples: 10 });
          g.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 8 });
          g.blendIntensity = 0.8; comp.addPass(g);
        } catch (e) { console.warn('AO off', e); this.ao = null; }
      }
      for (const o of this.overlays) { const op = new RenderPass(o.scene, o.camera); op.clear = false; op.clearDepth = true; comp.addPass(op); }
      if (this.tier === 'high') { this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.16, 0.45, 0.9); comp.addPass(this.bloom); }
      comp.addPass(new OutputPass());
      const fp = this.final = new ShaderPass(FinalShader);
      const U = fp.uniforms;
      U.uFxaa.value = this.tier === 'med' ? 1 : 0; U.uSharp.value = this.tier === 'high' ? 0.55 : 0.35; U.uGrain.value = this.tier === 'high' ? 0.016 : 0;
      U.uVig.value = this.tier === 'high' ? 0.28 : 0.2;
      comp.addPass(fp);
      this.applyOff();
    } catch (e) { console.warn('pipeline off', e); this.disposeComp(); }
  }
  applyOff() {
    if (this.ao) this.ao.enabled = !this.off.has('ao');
    if (this.bloom) this.bloom.enabled = !this.off.has('bloom');
    if (this.taa) { this.taa.enabled = !this.off.has('taa'); this.rp.enabled = !this.taa.enabled; }
    if (this.final && this.off.has('grain')) this.final.uniforms.uGrain.value = 0;
  }
  disable(k) { if (this.off.has(k)) return false; if (k === 'ao' && !this.ao) return false; if (k === 'bloom' && !this.bloom) return false; if (k === 'taa' && !this.taa) return false; this.off.add(k); this.applyOff(); return true; }
  setScale(s) {
    s = Math.max(0.35, Math.min(1, s));
    if (!this.comp || Math.abs(s - this.scale) < 0.02) return false;
    this.scale = s;
    const size = this.r.getSize(new THREE.Vector2());
    this.comp.setPixelRatio(this.r.getPixelRatio() * s); this.comp.setSize(size.x, size.y);
    return true;
  }
  resize(w, h, pr) {
    this.r.setPixelRatio(pr); this.r.setSize(w, h, false);
    if (this.comp) { this.comp.setPixelRatio(pr * this.scale); this.comp.setSize(w, h); }
    if (this.final) this.final.uniforms.uTexel.value.set(1 / Math.max(1, w * pr * this.scale), 1 / Math.max(1, h * pr * this.scale));
    if (this.taa) this.taa.reset = true;
  }
  // frame time feedback for the dynamic resolution (ms of the last frame)
  adapt(ms, dt) {
    if (!this.dynamic || !this.comp) return;
    this.ms = this.ms * 0.92 + Math.min(100, ms) * 0.08;
    this.adaptT += dt; if (this.adaptT < 1.2) return; this.adaptT = 0;
    const P = this.tier === 'high' ? SR_PRESETS[this.sr] : { min: 0.7, max: 1 };
    if (this.ms > 18.5 && this.scale > P.min) this.setScale(this.scale - 0.05);
    else if (this.ms < 13 && this.scale < P.max) this.setScale(this.scale + 0.03);
    if (this.final) this.final.uniforms.uTexel.value.set(1 / Math.max(1, this.r.domElement.width * this.scale), 1 / Math.max(1, this.r.domElement.height * this.scale));
  }
  // yaw / pitch change of the frame (radians) -> camera motion blur (when enabled)
  setMotion(dyaw, dpitch, fov) {
    if (!this.motionBlur || !this.final) { this.blur.set(0, 0); }
    else { const k = 1 / (2 * Math.tan(fov * Math.PI / 360)); this.blur.set(Math.max(-0.04, Math.min(0.04, dyaw * k * 0.5)), Math.max(-0.04, Math.min(0.04, -dpitch * k * 0.5))); }
  }
  render(time = 0) {
    const r = this.r;
    this.frame++;
    if (!this.comp) {
      r.autoClear = true; r.render(this.scene, this.camera);
      if (this.overlays.length) { r.autoClear = false; for (const o of this.overlays) { r.clearDepth(); r.render(o.scene, o.camera); } r.autoClear = true; }
      return;
    }
    const cam = this.camera;
    if (this.taa && this.taa.enabled) {
      cam.updateMatrixWorld(); cam.clearViewOffset?.();
      this.taa.curVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      const w = this.taa.rt.width, h = this.taa.rt.height, J = HALTON[this.frame % 8];
      cam.setViewOffset(w, h, J[0], J[1], w, h);
    }
    const U = this.final.uniforms;
    U.uTime.value = time % 100; U.uBlur.value.copy(this.blur); U.uFlash.value.copy(this.flash);
    this.comp.render();
    if (this.taa && this.taa.enabled) cam.clearViewOffset();
  }
  info() { return { tier: this.tier, sr: this.sr, scale: Math.round(this.scale * 100) / 100, ao: !!this.ao && !this.off.has('ao'), taa: !!this.taa && !this.off.has('taa'), bloom: !!this.bloom && !this.off.has('bloom') }; }
  disposeComp() {
    try { for (const p of this.comp?.passes || []) p.dispose?.(); this.comp?.dispose?.(); } catch {}
    this.comp = null; this.rp = null; this.ao = null; this.taa = null; this.bloom = null; this.final = null;
  }
  dispose() { this.disposeComp(); }
}
