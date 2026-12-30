import type { Avatar } from '@vtubify/runtime';

const VS = `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
uniform vec4 u_xform; // scale.xy, translate.xy (model px → clip)
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_pos * u_xform.xy + u_xform.zw, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision mediump float;
// highp: on phones mediump is fp16 (10-bit mantissa), too coarse to address a 4096 atlas's texels
in highp vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_opacity;
uniform float u_alphaTest;
uniform vec4 u_tint; // wireframe colour when a > 0
out vec4 o;
void main() {
  if (u_tint.a > 0.0) { o = u_tint; return; }
  // The atlas is straight alpha with colours bled into transparent texels (pipeline package.bleed_colors),
  // so filtering/mipmaps never pull in black or a neighbour; premultiply here, after filtering.
  vec4 t = texture(u_tex, v_uv);
  vec4 c = vec4(t.rgb * t.a, t.a) * u_opacity;
  if (c.a < u_alphaTest) discard;
  o = c;
}`;

export interface ViewOptions {
  /** CSS colour or null for a transparent canvas (OBS). */
  background: string | null;
  /** Extra zoom on top of fit-to-canvas, and pan in model pixels. */
  zoom: number;
  pan: [number, number];
  showMesh: boolean;
  /** Multiply the device pixel ratio for crisper output (below 1 for a lighter canvas on phones). */
  pixelRatio: number;
  /** Largest texture side uploaded (atlases above it are scaled down; UVs are normalised so nothing else changes).
   * The GPU's own limit always applies. Phones: 2048 keeps a 4096 atlas from taking ~85 MB of GPU memory. */
  maxTextureSize: number;
  /** Multisampled drawing buffer (read once, when the canvas' WebGL context is first created). */
  antialias: boolean;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
  return s;
}

function parseColor(css: string): [number, number, number, number] {
  const c = document.createElement('canvas').getContext('2d')!;
  c.fillStyle = css;
  const hex = c.fillStyle as string;
  if (hex.startsWith('#')) {
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  }
  const m = hex.match(/[\d.]+/g)!.map(Number);
  return [m[0] / 255, m[1] / 255, m[2] / 255, m[3] ?? 1];
}

/** Draws an Avatar's deformed meshes with WebGL2. */
export class AvatarView {
  options: ViewOptions = { background: null, zoom: 1, pan: [0, 0], showMesh: false, pixelRatio: 1, maxTextureSize: Infinity, antialias: true };
  /** Rolling average frame time in ms (update + draw). */
  frameMs = 0;
  fps = 0;

  /** True while the browser has taken the WebGL context away (memory pressure, a backgrounded tab on a phone). */
  contextLost = false;
  /** Side each atlas was uploaded at, after `maxTextureSize`, the GPU limit and out-of-memory retries. */
  readonly textureSizes: number[] = [];

  private gl: WebGL2RenderingContext;
  private prog!: WebGLProgram;
  private vao!: WebGLVertexArrayObject;
  private posBuf!: WebGLBuffer;
  private uvBuf!: WebGLBuffer;
  private textures: WebGLTexture[] = [];
  private triOffset: Int32Array; // index offset (elements) per part
  private triCount: Int32Array;
  private lineOffset: Int32Array;
  private lineCount: Int32Array;
  private lineBuf!: WebGLBuffer;
  private triBuf!: WebGLBuffer;
  private readonly uvs: Float32Array;
  private readonly tris: Uint32Array;
  private readonly lines: Uint32Array;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private raf = 0;
  private running = false;
  private last = 0;
  private ready: Promise<void>;
  private fpsFrames = 0;
  private fpsTime = 0;
  private disposed = false;
  /** Bumped on every (re)build of the GL objects: an upload of an older build stops. */
  private gen = 0;
  private bg: { css: string; rgba: [number, number, number, number] } | null = null;
  private readonly onLost = (e: Event) => {
    e.preventDefault(); // allows webglcontextrestored
    this.contextLost = true;
    this.gen++;
    this.textures = [];
  };
  private readonly onRestored = () => {
    if (this.disposed) return;
    this.contextLost = false;
    this.setup();
  };

  constructor(readonly canvas: HTMLCanvasElement, readonly avatar: Avatar, options: Partial<ViewOptions> = {}) {
    Object.assign(this.options, options);
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, stencil: true, antialias: this.options.antialias, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 not supported');
    this.gl = gl;
    this.contextLost = gl.isContextLost();

    const parts = avatar.model.parts;
    this.uvs = new Float32Array(avatar.positions.length);
    const tris: number[] = [];
    const lines: number[] = [];
    this.triOffset = new Int32Array(parts.length);
    this.triCount = new Int32Array(parts.length);
    this.lineOffset = new Int32Array(parts.length);
    this.lineCount = new Int32Array(parts.length);
    parts.forEach((p, i) => {
      const base = avatar.vertexOffset[i] / 2;
      this.uvs.set(p.mesh.uvs, avatar.vertexOffset[i]);
      this.triOffset[i] = tris.length;
      for (const t of p.mesh.triangles) tris.push(base + t);
      this.triCount[i] = p.mesh.triangles.length;
      this.lineOffset[i] = lines.length;
      const tr = p.mesh.triangles;
      for (let k = 0; k < tr.length; k += 3)
        lines.push(base + tr[k], base + tr[k + 1], base + tr[k + 1], base + tr[k + 2], base + tr[k + 2], base + tr[k]);
      this.lineCount[i] = lines.length - this.lineOffset[i];
    });
    this.tris = new Uint32Array(tris);
    this.lines = new Uint32Array(lines);

    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.ready = Promise.resolve();
    if (!this.contextLost) this.setup();
  }

  /** (Re)creates every GL object: at construction and after the browser restores a lost context. */
  private setup() {
    const gl = this.gl;
    const gen = ++this.gen;
    this.textures = [];
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(prog, 0, 'a_pos');
    gl.bindAttribLocation(prog, 1, 'a_uv');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link error');
    this.prog = prog;
    for (const n of ['u_xform', 'u_tex', 'u_opacity', 'u_alphaTest', 'u_tint']) this.u[n] = gl.getUniformLocation(prog, n);

    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.posBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.avatar.positions.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.uvBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.uvs, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    this.triBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.triBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.tris, gl.STATIC_DRAW);
    this.lineBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.lineBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.lines, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    this.ready = this.loadTextures(gen);
  }

  /** Resolves once the texture atlases are uploaded (after a lost context: once they are uploaded again). */
  whenReady() {
    return this.ready;
  }

  /** Uploads every atlas, scaled down to `maxTextureSize` / the GPU limit, and halved again while the GPU reports
   * running out of memory: a texture that fails to upload samples as opaque BLACK in WebGL2 (the black avatar seen
   * on phones). Stops when the view is disposed or the context is lost meanwhile (no textures leak into a shared
   * canvas' context). */
  private async loadTextures(gen: number) {
    const gl = this.gl;
    const stale = () => this.disposed || gen !== this.gen || gl.isContextLost();
    const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number || 4096, this.options.maxTextureSize || Infinity);
    const textures: WebGLTexture[] = [];
    for (const [ti, t] of this.avatar.model.textures.entries()) {
      const blob = new Blob([this.avatar.files[t.path] as Uint8Array<ArrayBuffer>], { type: 'image/png' });
      const full = Math.max(t.width, t.height);
      let side = full;
      while (side > limit) side /= 2;
      const tex = gl.createTexture()!;
      for (;;) {
        const scale = side / full;
        const bmp = await createImageBitmap(blob, scale < 1
          ? { premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: Math.max(1, Math.round(t.width * scale)),
              resizeHeight: Math.max(1, Math.round(t.height * scale)), resizeQuality: 'high' }
          : { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        if (stale()) {
          bmp.close();
          if (!gl.isContextLost()) gl.deleteTexture(tex);
          return;
        }
        while (gl.getError() !== gl.NO_ERROR) { /* clear older errors: only this upload's count */ }
        gl.bindTexture(gl.TEXTURE_2D, tex);
        // Kept straight (premultiplied in the shader); browsers don't reliably premultiply bitmaps here.
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
        // Atlas regions are 8 px apart (pipeline GUTTER): levels 0–3 never blend a neighbouring part in; a texture
        // scaled down by 2^k has a 8/2^k px gutter, so it keeps 3 - k levels.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, Math.max(0, 3 - Math.round(Math.log2(full / side))));
        gl.generateMipmap(gl.TEXTURE_2D);
        bmp.close();
        const err = gl.getError();
        if (err === gl.NO_ERROR) break;
        if (err === gl.CONTEXT_LOST_WEBGL || gl.isContextLost()) return;
        if (side <= 512) throw new Error(`texture upload failed (GL error ${err})`);
        side /= 2; // out of memory: try a smaller copy
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      textures.push(tex);
      this.textureSizes[ti] = side;
    }
    // drawn only once every atlas is up (never a frame with some parts sampling a missing texture)
    this.textures = textures;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.ready.then(() => {
      if (!this.running || this.raf || this.disposed) return;
      this.last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min((now - this.last) / 1000, 0.1);
        this.last = now;
        const t0 = performance.now();
        this.avatar.update(dt);
        this.render();
        this.frameMs = this.frameMs * 0.95 + (performance.now() - t0) * 0.05;
        this.fpsFrames++;
        if (now - this.fpsTime > 500) {
          this.fps = (this.fpsFrames * 1000) / (now - this.fpsTime);
          this.fpsFrames = 0;
          this.fpsTime = now;
        }
        if (this.running) this.raf = requestAnimationFrame(tick); // a frame listener may have stopped the view
      };
      this.raf = requestAnimationFrame(tick);
    });
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Whether the frame loop is on (between start() and stop()). */
  get isRunning() {
    return this.running;
  }

  /** Model-space point under a canvas CSS-pixel position (for editor picking). */
  canvasToModel(x: number, y: number): [number, number] {
    const [sx, sy, tx, ty] = this.transform();
    const cw = this.canvas.clientWidth;
    const ch = this.canvas.clientHeight;
    const nx = (x / cw) * 2 - 1;
    const ny = 1 - (y / ch) * 2;
    return [(nx - tx) / sx, (ny - ty) / sy];
  }

  /** Canvas CSS-pixel position of a model-space point (inverse of `canvasToModel`). */
  modelToCanvas(x: number, y: number): [number, number] {
    const [sx, sy, tx, ty] = this.transform();
    return [((x * sx + tx + 1) / 2) * this.canvas.clientWidth, ((1 - (y * sy + ty)) / 2) * this.canvas.clientHeight];
  }

  private resize() {
    const dpr = (window.devicePixelRatio || 1) * this.options.pixelRatio;
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  /** The model-space rect framed at zoom 1 (meta.view, or the whole canvas). */
  frame(): [number, number, number, number] {
    const m = this.avatar.model.meta;
    return m.view ? [...m.view] as [number, number, number, number] : [0, 0, m.canvas.width, m.canvas.height];
  }

  private transform(): [number, number, number, number] {
    const [vx, vy, vw, vh] = this.frame();
    const cw = this.canvas.clientWidth || this.canvas.width;
    const ch = this.canvas.clientHeight || this.canvas.height;
    const fit = Math.min(cw / vw, ch / vh) * this.options.zoom;
    const sx = (2 * fit) / cw;
    const sy = (-2 * fit) / ch;
    const [px, py] = this.options.pan;
    return [sx, sy, -(vx + vw / 2 + px) * sx, -(vy + vh / 2 + py) * sy];
  }

  render() {
    const gl = this.gl;
    this.resize();
    if (this.contextLost || gl.isContextLost()) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const css = this.options.background;
    if (css && this.bg?.css !== css) this.bg = { css, rgba: parseColor(css) }; // parsed once, not per frame
    const bg = css ? this.bg!.rgba : [0, 0, 0, 0];
    gl.clearColor(bg[0] * bg[3], bg[1] * bg[3], bg[2] * bg[3], bg[3]);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    if (!this.textures.length) return;

    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.avatar.positions);
    gl.uniform4fv(this.u.u_xform, this.transform());
    gl.uniform1i(this.u.u_tex, 0);
    gl.uniform4f(this.u.u_tint, 0, 0, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.triBuf);

    const parts = this.avatar.model.parts;
    const op = this.avatar.opacity;
    for (const i of this.avatar.drawOrder) {
      const p = parts[i];
      if (op[i] <= 0.001 || this.triCount[i] === 0) continue;
      const masked = p.maskedBy.length > 0;
      if (masked) {
        gl.enable(gl.STENCIL_TEST);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        gl.uniform1f(this.u.u_alphaTest, 0.5);
        for (const mid of p.maskedBy) {
          const mi = this.avatar.partIndexOf(mid);
          gl.uniform1f(this.u.u_opacity, 1);
          this.drawPart(mi);
        }
        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.EQUAL, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      }
      switch (p.blend) {
        case 'additive': gl.blendFunc(gl.ONE, gl.ONE); break;
        case 'multiply': gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA); break;
        default: gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.uniform1f(this.u.u_alphaTest, 0.002);
      gl.uniform1f(this.u.u_opacity, op[i]);
      this.drawPart(i);
      if (masked) gl.disable(gl.STENCIL_TEST);
    }

    if (this.options.showMesh) {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.lineBuf);
      gl.uniform4f(this.u.u_tint, 0.0, 0.55, 0.9, 0.9);
      for (const i of this.avatar.drawOrder)
        if (op[i] > 0.001) gl.drawElements(gl.LINES, this.lineCount[i], gl.UNSIGNED_INT, this.lineOffset[i] * 4);
      gl.uniform4f(this.u.u_tint, 0, 0, 0, 0);
    }
    gl.bindVertexArray(null);
  }

  private drawPart(i: number) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.textures[this.avatar.model.parts[i].texture.atlas]);
    gl.drawElements(gl.TRIANGLES, this.triCount[i], gl.UNSIGNED_INT, this.triOffset[i] * 4);
  }

  /** Render the current frame to a PNG blob (thumbnails, snapshot tests). */
  async snapshot(): Promise<Blob> {
    this.render();
    return new Promise((res, rej) => this.canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));
  }

  dispose() {
    this.stop();
    this.disposed = true;
    this.gen++;
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    const gl = this.gl;
    if (gl.isContextLost() || !this.prog) return;
    this.textures.forEach((t) => gl.deleteTexture(t));
    this.textures = [];
    gl.deleteBuffer(this.posBuf);
    gl.deleteBuffer(this.uvBuf);
    gl.deleteBuffer(this.triBuf);
    gl.deleteBuffer(this.lineBuf);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.prog);
  }
}
