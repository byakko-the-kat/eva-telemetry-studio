/**
 * Hardware-accelerated WebGL Concave Helmet-Visor + Radial Optical Chromatic Aberration Post-Processor.
 * Uses the exact same per-channel radial equation as FFmpeg's `lenscorrection` filter
 * (`r2 = (dx^2 + dy^2) / (W^2/4 + H^2/4)`, `mult = 1 + k1*r2 + k2*r2^2`)
 * so the Browser Preview matches the Backend FFmpeg Export 1:1!
 */

import { computeVisorParams } from '/shared/hud-renderer.js';

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_resScale;
uniform float u_k1R;
uniform float u_k2R;
uniform float u_k1G;
uniform float u_k2G;
uniform float u_k1B;
uniform float u_k2B;
uniform int u_active;
uniform int u_hasCA;
varying vec2 v_uv;

vec4 sampleWarp(float k1, float k2, float r2, float r4) {
  float mult = 1.0 + k1 * r2 + k2 * r4;
  vec2 srcUv = 0.5 + (v_uv - 0.5) * mult;
  if (srcUv.x < 0.0 || srcUv.x > 1.0 || srcUv.y < 0.0 || srcUv.y > 1.0) {
    return vec4(0.0);
  }
  return texture2D(u_tex, srcUv);
}

void main() {
  if (u_active == 0) {
    gl_FragColor = texture2D(u_tex, v_uv);
    return;
  }

  vec2 p = (v_uv - 0.5) * u_resScale;
  float r2 = dot(p, p);
  float r4 = r2 * r2;

  vec4 gSample = sampleWarp(u_k1G, u_k2G, r2, r4);
  if (u_hasCA == 0) {
    gl_FragColor = gSample;
    return;
  }

  // Exact match to FFmpeg gbrap per-channel lenscorrection + valid premultiplied alpha output (rgb <= a)
  vec4 rSample = sampleWarp(u_k1R, u_k2R, r2, r4);
  vec4 bSample = sampleWarp(u_k1B, u_k2B, r2, r4);
  float outA = max(max(rSample.a, gSample.a), bSample.a);
  gl_FragColor = vec4(min(rSample.r, outA), min(gSample.g, outA), min(bSample.b, outA), outA);
}
`;

export class VisorWarpGL {
  constructor(canvas) {
    this.canvas = canvas;
    this.ready = false;
    this._texW = 0;
    this._texH = 0;
    this._vpW = 0;
    this._vpH = 0;
    this._lastParamKey = '';

    const glOpts = {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false, // Fullscreen quad sampling linear texture — MSAA wastes 4x bandwidth with zero visual benefit
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    };
    this.gl = canvas.getContext('webgl2', glOpts) || canvas.getContext('webgl', glOpts);
    if (!this.gl) return;

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.ready = false;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this._texW = 0;
      this._texH = 0;
      this._vpW = 0;
      this._vpH = 0;
      this._lastParamKey = '';
      this._initResources();
    });

    this._initResources();
  }

  _initResources() {
    const gl = this.gl;
    if (!gl || gl.isContextLost()) return;

    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.warn('VisorWarpGL shader error:', gl.getShaderInfoLog(sh));
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

    this.prog = prog;
    this.uResScale = gl.getUniformLocation(prog, 'u_resScale');
    this.uK1R = gl.getUniformLocation(prog, 'u_k1R');
    this.uK2R = gl.getUniformLocation(prog, 'u_k2R');
    this.uK1G = gl.getUniformLocation(prog, 'u_k1G');
    this.uK2G = gl.getUniformLocation(prog, 'u_k2G');
    this.uK1B = gl.getUniformLocation(prog, 'u_k1B');
    this.uK2B = gl.getUniformLocation(prog, 'u_k2B');
    this.uActive = gl.getUniformLocation(prog, 'u_active');
    this.uHasCA = gl.getUniformLocation(prog, 'u_hasCA');

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    // Static GL state configured once instead of per-frame
    gl.useProgram(this.prog);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.clearColor(0, 0, 0, 0);

    this.ready = true;
  }

  present(sourceCanvas, curveEnabled, curvePct, caEnabled = true, caPct = 55) {
    if (!this.ready) return;
    const gl = this.gl;
    if (gl.isContextLost()) return;

    const w = this.canvas.width;
    const h = this.canvas.height;
    if (this._vpW !== w || this._vpH !== h) {
      gl.viewport(0, 0, w, h);
      const invHalfDiag = 2.0 / Math.hypot(w, h);
      gl.uniform2f(this.uResScale, w * invHalfDiag, h * invHalfDiag);
      this._vpW = w;
      this._vpH = h;
    }

    const paramKey = `${curveEnabled ? 1 : 0}:${curvePct}:${caEnabled ? 1 : 0}:${caPct}`;
    if (paramKey !== this._lastParamKey) {
      this._lastParamKey = paramKey;
      const p = computeVisorParams(curveEnabled, curvePct, caEnabled, caPct);
      gl.uniform1f(this.uK1R, p.k1R);
      gl.uniform1f(this.uK2R, p.k2R);
      gl.uniform1f(this.uK1G, p.k1);
      gl.uniform1f(this.uK2G, p.k2);
      gl.uniform1f(this.uK1B, p.k1B);
      gl.uniform1f(this.uK2B, p.k2B);
      gl.uniform1i(this.uActive, p.active ? 1 : 0);
      gl.uniform1i(this.uHasCA, p.hasCA ? 1 : 0);
    }

    if (this._texW !== sourceCanvas.width || this._texH !== sourceCanvas.height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
      this._texW = sourceCanvas.width;
      this._texH = sourceCanvas.height;
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
