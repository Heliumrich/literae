import * as THREE from 'three';

/**
 * GPU layer of the timeline: every card, bar, band and grid line is one instance of a single
 * rounded-rectangle shader, drawn back to front in one call. Text stays on a 2D canvas above.
 *
 * World units are CSS pixels on the z = 0 plane, y pointing up. A fixed perspective camera looks
 * straight at that plane, so anything pushed back in z (pile layers) recedes with real parallax.
 */

export type Sprite = {
  x: number; y: number; w: number; h: number; z: number;
  fill: number[]; alpha: number;
  stroke?: number[]; strokeWidth?: number;
  radius?: number; shadow?: number; dim?: number; shade?: number;
  /** Atlas rectangle (u0, v0, u1, v1) and how much of the image shows (fade-in). */
  uv?: number[] | null; image?: number;
  fadeLeft?: number; fadeRight?: number;
};

const FLOATS = { rect: 4, z: 1, uv: 4, fill: 4, stroke: 4, style: 4, extra: 4 };

const vertexShader = /* glsl */ `
precision highp float;
in vec3 position;
in vec4 aRect;
in float aZ;
in vec4 aUv;
in vec4 aFill;
in vec4 aStroke;
in vec4 aStyle;
in vec4 aExtra;
uniform mat4 projectionMatrix;
uniform mat4 modelViewMatrix;
out vec2 vLocal;
out vec2 vHalf;
flat out vec4 vUv;
flat out vec4 vFill;
flat out vec4 vStroke;
flat out vec4 vStyle;
flat out vec4 vExtra;
flat out float vMargin;
void main() {
  vec2 halfSize = aRect.zw * 0.5;
  float margin = aStyle.y > 0.0 ? 4.0 + 0.16 * min(aRect.z, aRect.w) : 1.5;
  vec2 local = position.xy * 2.0 * (halfSize + margin);
  vLocal = local;
  vHalf = halfSize;
  vUv = aUv;
  vFill = aFill;
  vStroke = aStroke;
  vStyle = aStyle;
  vExtra = aExtra;
  vMargin = margin;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(aRect.xy + local, aZ, 1.0);
}`;

const fragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D uAtlas;
uniform vec3 uBackground;
uniform vec4 uShadow;
in vec2 vLocal;
in vec2 vHalf;
flat in vec4 vUv;
flat in vec4 vFill;
flat in vec4 vStroke;
flat in vec4 vStyle;
flat in vec4 vExtra;
flat in float vMargin;
out vec4 fragColor;

float roundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  float radius = min(vStyle.x, min(vHalf.x, vHalf.y));
  float d = roundedBox(vLocal, vHalf, radius);
  float aa = max(fwidth(vLocal.x), 0.0001) * 0.8;
  float inside = 1.0 - smoothstep(-aa, aa, d);
  vec4 color = vec4(0.0);

  if (vStyle.y > 0.0) {
    float blur = vMargin;
    float ds = roundedBox(vLocal + vec2(0.0, blur * 0.35), vHalf, radius);
    float a = vStyle.y * uShadow.a * (1.0 - smoothstep(-blur * 0.4, blur, ds)) * vFill.a;
    color = vec4(uShadow.rgb * a, a);
  }

  vec3 base = vFill.rgb;
  if (vUv.z > 0.0) {
    vec2 t = (vLocal + vHalf) / (2.0 * vHalf);
    t.y = 1.0 - t.y;
    vec3 image = texture(uAtlas, mix(vUv.xy, vUv.zw, t)).rgb;
    base = mix(base, image, vExtra.z);
  }
  vec3 stroke = vStroke.rgb;
  float dim = vStyle.z;
  float shade = vStyle.w;
  base *= 1.0 - shade;
  stroke *= 1.0 - shade * 0.6;
  float grey = dot(base, vec3(0.299, 0.587, 0.114));
  base = mix(mix(base, vec3(grey), 0.8 * dim), uBackground, 0.62 * dim);
  float strokeGrey = dot(stroke, vec3(0.299, 0.587, 0.114));
  stroke = mix(mix(stroke, vec3(strokeGrey), 0.8 * dim), uBackground, 0.55 * dim);

  float width = vStroke.w;
  float edge = width > 0.0 ? smoothstep(-width - aa, -width + aa, d) : 0.0;
  vec3 body = mix(base, stroke, edge);

  float alpha = vFill.a * inside;
  if (vExtra.x > 0.0) alpha *= smoothstep(-vHalf.x, -vHalf.x + vExtra.x, vLocal.x);
  if (vExtra.y > 0.0) alpha *= 1.0 - smoothstep(vHalf.x - vExtra.y, vHalf.x, vLocal.x);
  color = color * (1.0 - alpha) + vec4(body * alpha, alpha);
  fragColor = color;
}`;

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly atlas: THREE.DataTexture;
  readonly atlasSize: number;
  readonly slotSize: number;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(20, 1, 1, 10000);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.RawShaderMaterial;
  private capacity = 0;
  private buffers = {} as Record<keyof typeof FLOATS, THREE.InstancedBufferAttribute>;
  private width = 1;
  private height = 1;
  private mipmapsDirty = false;
  /** Distance from the camera to the z = 0 plane, in CSS pixels. */
  distance = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: false, powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const gl = this.renderer.getContext();
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const large = max >= 4096 && !matchMedia('(pointer: coarse)').matches;
    this.atlasSize = large ? 4096 : 2048;
    this.slotSize = large ? 256 : 128;
    this.atlas = new THREE.DataTexture(null, this.atlasSize, this.atlasSize, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.atlas.source.dataReady = false;
    this.atlas.generateMipmaps = true;
    this.atlas.mipmapsAutoUpdate = false;
    this.atlas.minFilter = THREE.LinearMipmapLinearFilter;
    this.atlas.magFilter = THREE.LinearFilter;
    this.atlas.colorSpace = THREE.NoColorSpace;
    this.atlas.anisotropy = 4;
    this.atlas.needsUpdate = true;
    this.renderer.initTexture(this.atlas);

    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader, fragmentShader,
      uniforms: {
        uAtlas: { value: this.atlas },
        uBackground: { value: new THREE.Color() },
        uShadow: { value: new THREE.Vector4(0.1, 0.07, 0.04, 0.45) },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.grow(2048);
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private grow(capacity: number) {
    this.capacity = capacity;
    for (const [name, size] of Object.entries(FLOATS) as [keyof typeof FLOATS, number][]) {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      this.buffers[name] = attribute;
      this.geometry.setAttribute(`a${name[0].toUpperCase()}${name.slice(1)}`, attribute);
    }
  }

  setTheme(background: number[], shadow: number[]) {
    // Theme colours are sRGB values: the clear colour goes through three.js colour management,
    // the raw shader uniforms do not.
    this.renderer.setClearColor(new THREE.Color().setRGB(background[0], background[1], background[2], THREE.SRGBColorSpace), 1);
    (this.material.uniforms.uBackground.value as THREE.Color).setRGB(background[0], background[1], background[2]);
    (this.material.uniforms.uShadow.value as THREE.Vector4).set(shadow[0], shadow[1], shadow[2], shadow[3]);
  }

  resize(width: number, height: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.width, this.height, false);
    const fov = this.camera.fov * Math.PI / 180;
    this.distance = this.height / 2 / Math.tan(fov / 2);
    this.camera.aspect = this.width / this.height;
    this.camera.near = 10;
    this.camera.far = this.distance * 4;
    this.camera.position.set(this.width / 2, this.height / 2, this.distance);
    this.camera.lookAt(this.width / 2, this.height / 2, 0);
    this.camera.updateProjectionMatrix();
  }

  /** Scale and screen position of a world point, for hit tests and labels. */
  project(x: number, y: number, z: number) {
    const scale = this.distance / (this.distance - z);
    return {
      x: this.width / 2 + (x - this.width / 2) * scale,
      y: this.height / 2 - (y - this.height / 2) * scale,
      scale,
    };
  }

  /** Copies a decoded image into an atlas slot. */
  upload(bitmap: ImageBitmap | HTMLImageElement | HTMLCanvasElement, slot: number) {
    const columns = this.atlasSize / this.slotSize;
    const position = new THREE.Vector2((slot % columns) * this.slotSize, Math.floor(slot / columns) * this.slotSize);
    const source = new THREE.Texture(bitmap as unknown as HTMLImageElement);
    source.flipY = false;
    this.renderer.copyTextureToTexture(source, this.atlas, null, position);
    source.dispose();
    this.mipmapsDirty = true;
  }

  /** Atlas rectangle for an image of the given size in a slot, inset to avoid bleeding. */
  slotUv(slot: number, width: number, height: number) {
    const columns = this.atlasSize / this.slotSize;
    const x = (slot % columns) * this.slotSize;
    const y = Math.floor(slot / columns) * this.slotSize;
    const inset = 1.5;
    return [
      (x + inset) / this.atlasSize, (y + inset) / this.atlasSize,
      (x + width - inset) / this.atlasSize, (y + height - inset) / this.atlasSize,
    ];
  }

  private updateMipmaps() {
    if (!this.mipmapsDirty) return;
    this.mipmapsDirty = false;
    const gl = this.renderer.getContext();
    const texture = (this.renderer.properties.get(this.atlas) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (!texture) return;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.renderer.resetState();
  }

  draw(sprites: Sprite[], refreshMipmaps: boolean) {
    if (refreshMipmaps) this.updateMipmaps();
    if (sprites.length > this.capacity) this.grow(Math.ceil(sprites.length * 1.5));
    const { rect, z, uv, fill, stroke, style, extra } = this.buffers;
    const r = rect.array as Float32Array, zz = z.array as Float32Array, u = uv.array as Float32Array;
    const f = fill.array as Float32Array, s = stroke.array as Float32Array;
    const st = style.array as Float32Array, ex = extra.array as Float32Array;
    sprites.forEach((sprite, i) => {
      const i4 = i * 4;
      r[i4] = sprite.x; r[i4 + 1] = sprite.y; r[i4 + 2] = sprite.w; r[i4 + 3] = sprite.h;
      zz[i] = sprite.z;
      const map = sprite.uv;
      u[i4] = map ? map[0] : 0; u[i4 + 1] = map ? map[1] : 0; u[i4 + 2] = map ? map[2] : 0; u[i4 + 3] = map ? map[3] : 0;
      f[i4] = sprite.fill[0]; f[i4 + 1] = sprite.fill[1]; f[i4 + 2] = sprite.fill[2]; f[i4 + 3] = sprite.alpha;
      const line = sprite.stroke ?? sprite.fill;
      s[i4] = line[0]; s[i4 + 1] = line[1]; s[i4 + 2] = line[2]; s[i4 + 3] = sprite.strokeWidth ?? 0;
      st[i4] = sprite.radius ?? 0; st[i4 + 1] = sprite.shadow ?? 0; st[i4 + 2] = sprite.dim ?? 0; st[i4 + 3] = sprite.shade ?? 0;
      ex[i4] = sprite.fadeLeft ?? 0; ex[i4 + 1] = sprite.fadeRight ?? 0; ex[i4 + 2] = sprite.image ?? 0; ex[i4 + 3] = 0;
    });
    for (const attribute of Object.values(this.buffers)) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, sprites.length * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    this.geometry.instanceCount = sprites.length;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.atlas.dispose();
    this.renderer.dispose();
  }
}
