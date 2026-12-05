// Renders the world into a low-resolution buffer, then grades and dithers it to the
// canvas, which CSS scales up by an integer factor with crisp pixels. Interface text
// stays in the DOM at device resolution.
import * as THREE from 'three';

export class Pipeline {
  renderer: THREE.WebGLRenderer;
  rt: THREE.WebGLRenderTarget;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  post: THREE.ShaderMaterial;
  lowW = 480; lowH = 270;
  /** device pixels per game pixel */
  scale = 3;
  /** game pixels along the shorter side of the screen (before the pixel-size choice) */
  targetH = 300;
  /** the player's pixel-size choice: <1 chunkier, >1 finer */
  pixelMul = 1;

  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.BasicShadowMap;
    this.rt = new THREE.WebGLRenderTarget(this.lowW, this.lowH, { depthBuffer: true, type: THREE.HalfFloatType });
    this.post = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: this.rt.texture }, uRes: { value: new THREE.Vector2() }, uUnder: { value: 0 }, uFade: { value: 0 }, uWarm: { value: 0 }, uDark: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D tScene; uniform vec2 uRes; uniform float uUnder, uFade, uWarm, uDark;
        varying vec2 vUv;
        float bayer(vec2 p){ ivec2 q = ivec2(mod(p, 4.0)); int i = q.x + q.y*4;
          float m[16]; m[0]=0.;m[1]=8.;m[2]=2.;m[3]=10.;m[4]=12.;m[5]=4.;m[6]=14.;m[7]=6.;m[8]=3.;m[9]=11.;m[10]=1.;m[11]=9.;m[12]=15.;m[13]=7.;m[14]=13.;m[15]=5.;
          return (m[i]+0.5)/16.0 - 0.5; }
        vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
        void main(){
          vec3 c = texture2D(tScene, vUv).rgb;
          c = toSRGB(max(c, 0.0));
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          // coloured shadows: lift darks toward cool olive-teal, warm the highlights
          vec3 shadowTint = vec3(0.10, 0.14, 0.15);
          c = mix(c, c + shadowTint * (1.0 - l) * 0.35, 1.0 - smoothstep(0.0, 0.45, l));
          c = mix(c, c * vec3(1.05, 1.01, 0.93), smoothstep(0.55, 1.0, l) * (0.6 + uWarm));
          // gentle saturation lift in the midtones
          c = mix(vec3(l), c, 1.12);
          c *= 1.0 - uDark;
          if (uUnder > 0.0) c = mix(c, vec3(0.16, 0.26, 0.24) + c * 0.4, uUnder * 0.7);
          // vignette
          vec2 d = vUv - 0.5; c *= 1.0 - dot(d, d) * 0.35;
          // quantise with ordered dither -> crisp, painted steps
          float levels = 28.0;
          c = floor(c * levels + 0.5 + bayer(gl_FragCoord.xy) * 0.9) / levels;
          c = mix(c, vec3(0.0), uFade);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post);
    q.frustumCulled = false;
    this.postScene.add(q);
    this.resize();
  }

  resize() {
    // Work in device pixels and from the shorter side, so a phone held upright gets the same
    // pixel size as a desktop (sizing from CSS height made a portrait iPhone ~100 pixels wide,
    // each one 12 device pixels across).
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const Wd = Math.round(window.innerWidth * dpr), Hd = Math.round(window.innerHeight * dpr);
    const short = Math.min(Wd, Hd);
    this.scale = Math.max(1, Math.floor(short / (this.targetH * this.pixelMul)));
    this.lowW = Math.ceil(Wd / this.scale); this.lowH = Math.ceil(Hd / this.scale);
    this.renderer.setSize(this.lowW, this.lowH, false);
    this.canvas.style.width = (this.lowW * this.scale) / dpr + 'px';
    this.canvas.style.height = (this.lowH * this.scale) / dpr + 'px';
    this.rt.setSize(this.lowW, this.lowH);
    (this.post.uniforms.uRes.value as THREE.Vector2).set(this.lowW, this.lowH);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, overlay?: THREE.Scene, overlayCam?: THREE.Camera) {
    const r = this.renderer;
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, camera);
    if (overlay && overlayCam) { r.autoClear = false; r.clearDepth(); r.render(overlay, overlayCam); r.autoClear = true; }
    r.setRenderTarget(null);
    r.render(this.postScene, this.postCam);
  }
}
