/**
 * Hardware-accelerated WebGL Visor Curvature (Fisheye / Barrel Dome) Post-Processor.
 * Uses the exact same radial distortion formula as FFmpeg's `lenscorrection` filter
 * (`r2 = (dx^2 + dy^2) / (W^2/4 + H^2/4)`, `mult = 1 + k1*r2 + k2*r2^2`)
 * so the Browser Preview matches the Backend FFmpeg Export 1:1!
 */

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
uniform vec2 u_res;
uniform float u_k1;
uniform float u_k2;
varying vec2 v_uv;

void main() {
  // Exact FFmpeg vf_lenscorrection.c radial equation (cx=0.5, cy=0.5)
  vec2 px = (v_uv - 0.5) * u_res;
  float maxR2 = 0.25 * (u_res.x * u_res.x + u_res.y * u_res.y);
  float r2 = dot(px, px) / maxR2;
  float mult = 1.0 + u_k1 * r2 + u_k2 * r2 * r2;
  vec2 srcUv = 0.5 + (v_uv - 0.5) * mult;

  if (srcUv.x < 0.0 || srcUv.x > 1.0 || srcUv.y < 0.0 || srcUv.y > 1.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  gl_FragColor = texture2D(u_tex, srcUv);
}
`;

export function computeVisorK(enabled, curvePct) {
  if (!enabled || !curvePct || curvePct <= 0) return { k1: 0, k2: 0 };
  const t = Math.max(0, Math.min(100, Number(curvePct))) / 100;
  return {
    k1: Number((t * 0.42).toFixed(4)),
    k2: Number((t * 0.08).toFixed(4)),
  };
}

export class VisorWarpGL {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl =
      canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true }) ||
      canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true });
    this.ready = false;
    if (!this.gl) return;

    const gl = this.gl;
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
    this.uRes = gl.getUniformLocation(prog, 'u_res');
    this.uK1 = gl.getUniformLocation(prog, 'u_k1');
    this.uK2 = gl.getUniformLocation(prog, 'u_k2');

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

    this.ready = true;
  }

  present(sourceCanvas, enabled, curvePct) {
    if (!this.ready) return;
    const gl = this.gl;
    const { k1, k2 } = computeVisorK(enabled, curvePct);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.prog);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

    gl.uniform2f(this.uRes, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.uK1, k1);
    gl.uniform1f(this.uK2, k2);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
