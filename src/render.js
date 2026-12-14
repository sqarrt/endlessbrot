// WebGL2 only sees a local chart. No global coordinate or zoom exponent
// is packed into a 32-bit uniform.
class FractalRenderer {
  constructor(canvas, tail, fragment=FractalRenderer.fragment) {
    const gl = canvas.getContext("webgl2", {
      alpha: false, antialias: false, depth: false, stencil: false,
      powerPreference: "high-performance", preserveDrawingBuffer: false
    });
    if (!gl) throw new Error("Для отрисовки нужен WebGL 2. Включите аппаратное ускорение в браузере.");
    this.gl = gl;
    this.tail = tail;
    this.rows = new Float32Array(4 * (tail + 1));
    const program = this.program = FractalRenderer.compile(gl,fragment);
    gl.useProgram(program);
    gl.disable(gl.DITHER);
    this.u = {};
    for (const key of ["size", "a", "b", "t", "scale", "dc", "offset", "phase",
                       "mask", "masked", "tail", "horizon", "theme", "orbit", "first"]) {
      this.u[key] = gl.getUniformLocation(program, key);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.orbitTexture=gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG32F, tail + 1, 2);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.uniform1i(this.u.orbit, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTexture=gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, Pilot.maskSize, Pilot.maskSize);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.uniform1i(this.u.mask, 1);
    gl.activeTexture(gl.TEXTURE0);
  }

  static compile(gl,fragment) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, FractalRenderer.vertex],
                                 [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader));
      }
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }
    return program;
  }

  bind() {
    const {gl}=this;
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,this.maskTexture);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,this.orbitTexture);
  }

  dispose() {
    const {gl}=this;
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.orbitTexture);
    gl.deleteTexture(this.maskTexture);
  }

  updateMask(zoom) {
    const {gl,u,forecast}=this;
    const ready=forecast?.camera===zoom && forecast.depth===zoom.depth &&
      forecast.revision===zoom.stream.revision;
    const mask=ready ? forecast.mask : Pilot.interiorMask(Pilot.chart(zoom));
    if (mask) {
      gl.activeTexture(gl.TEXTURE1);
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,Pilot.maskSize,Pilot.maskSize,gl.RED,gl.UNSIGNED_BYTE,mask);
      gl.activeTexture(gl.TEXTURE0);
    }
    gl.uniform1i(u.masked,!!mask);
  }

  draw(zoom, fraction, theme = 0) {
    const {gl, u} = this;
    const {width, height} = gl.canvas;
    if (this.width !== width || this.height !== height) {
      this.width = width;
      this.height = height;
      gl.viewport(0, 0, width, height);
      gl.uniform2f(u.size, width, height);
    }
    if (this.stream !== zoom.stream || this.last !== zoom.skipped ||
        this.revision !== zoom.stream.revision) {
      this.stream = zoom.stream;
      this.revision = this.stream.revision;
      this.last = zoom.skipped;
      this.stream.rows(this.rows);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.stream.tail + 1, 2, gl.RG, gl.FLOAT, this.rows);
    }
    // An escape at the same absolute iteration has identical brightness
    // on either side of a doubling. Only newly reachable detail fades in.
    const horizon=this.stream.tail-(zoom.gained || 0)*(1-fraction);
    gl.uniform1i(u.tail, Math.max(0, Math.ceil(horizon)));
    gl.uniform1f(u.horizon, horizon);
    const scale = 2 ** -fraction;
    const [cx, cy] = this.stream.center;
    const offset = zoom.offset ? zoom.offset(fraction) :
      [(-.735 - cx)*scale*zoom.dc, -cy*scale*zoom.dc];
    gl.uniform2f(u.offset, offset[0], offset[1]);
    gl.uniform1f(u.scale, scale);
    // Between doublings only pan and fractional magnification change.
    if (this.camera !== zoom || this.depth !== zoom.depth ||
        this.chartRevision !== zoom.stream.revision) {
      this.updateMask(zoom);
      this.camera = zoom;
      this.depth = zoom.depth;
      this.chartRevision = zoom.stream.revision;
      gl.uniform1f(u.dc, zoom.dc);
      gl.uniform2f(u.a, zoom.ax, zoom.ay);
      gl.uniform2f(u.b, zoom.bx, zoom.by);
      gl.uniform2f(u.t, zoom.tx, zoom.ty);
      gl.uniform1f(u.phase, Number(zoom.skipped % 32n));
      gl.uniform1i(u.first, zoom.skipped === 1n);
    }
    if (this.theme !== theme) {
      this.theme = theme;
      gl.uniform1i(u.theme, theme);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  static vertex = `#version 300 es
  void main() {
    vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
    gl_Position = vec4(p, 0., 1.);
  }`;

  static sampling = `#version 300 es
  precision highp float;
  precision highp int;
  uniform highp sampler2D orbit, mask;
  uniform bool masked;
  uniform vec2 size, a, b, t, offset;
  uniform float scale, dc, phase, horizon;
  uniform int tail, theme;
  uniform bool first;
  out vec4 outColor;
  const vec3 ink = vec3(.009, .014, .030);

  vec2 mul(vec2 x, vec2 y) {
    return vec2(x.x*y.x - x.y*y.y, x.x*y.y + x.y*y.x);
  }

  vec3 palette(float n) {
    float q = fract(n / 32.);
    vec3 dark = vec3(.028, .060, .153);
    vec3 mid = vec3(.055, .38, .56);
    vec3 bright = vec3(.61, .962, .94);
    vec3 hot = vec3(1., .719, .315);
    vec3 rust = vec3(.49, .151, .076);
    if (theme == 1) {
      dark = vec3(.095, .036, .168);
      mid = vec3(.40, .19, .745);
      bright = vec3(.97, .68, .90);
      hot = vec3(1., .441, .228);
      rust = vec3(.534, .076, .236);
    } else if (theme == 2) {
      dark = vec3(.030, .044, .051);
      mid = vec3(.22, .403, .477);
      bright = vec3(.999, .999, .96);
      hot = vec3(.555, .81, .819);
      rust = vec3(.072, .229, .279);
    }
    vec3 col = mix(dark, mid, smoothstep(.034, .217, q));
    col = mix(col, bright, smoothstep(.213, .363, q));
    col = mix(col, vec3(1., .972, .846), smoothstep(.355, .426, q));
    col = mix(col, hot, smoothstep(.42, .525, q));
    col = mix(col, rust, smoothstep(.51, .726, q));
    return mix(col, dark, smoothstep(.71, 1., q));
  }

  float escapeRadius;
  vec3 sampleSet(vec2 frag) {
    escapeRadius=0.;
    float pixel = 2. * max(1.30 / size.y, 1.62 / size.x);
    vec2 u = ((frag - size * .5) * pixel + offset) * scale;
    if (masked && all(lessThan(abs(u),vec2(2.5))) &&
        textureLod(mask,u*.2+.5,0.).r>.5) return ink;
    vec2 delta = mul(a + mul(b + mul(t, u), u), u);
    vec2 deriv = a + mul(2. * b + mul(3. * t, u), u);
    vec2 add = dc * u;
    vec2 ref = texelFetch(orbit, ivec2(0), 0).rg;
    vec2 z = ref + delta;
    if (first) {
      // Here the current orbit index is 1. A conservative margin avoids
      // rounding interior tests across the boundary of the main two bulbs.
      vec2 m = z - vec2(.25, 0.);
      float q = dot(m, m);
      vec2 bulb = z + vec2(1., 0.);
      if (q * (q + m.x) < .25 * m.y * m.y - 0.000002 ||
          dot(bulb, bulb) < .062498) return ink;
    }

    int j = 0, row = 0;
    float weight = 1.;
    // Finish the divergent loop before shading so lanes can shade together.
    int i = 0;
    for (; i < tail; i++) {
      float d2 = dot(z, z);
      if (d2 > 256.) break;

      // Perturbation with rebasing. Ref and delta are kept separate until
      // testing escape, even when adding them would erase the displacement.
      if (d2 < dot(delta, delta)) {
        delta = z;
        ref = vec2(0.);
        j = 0;
        row = 1;
      }
      deriv = 2. * mul(z, deriv) + vec2(dc * weight, 0.);
      if (dot(deriv, deriv) > 1e24) {
        deriv *= 5.960464477539063e-8;
        weight *= 5.960464477539063e-8;
      }
      delta = mul(2. * ref + delta, delta) + add;
      j++;
      ref = texelFetch(orbit, ivec2(j, row), 0).rg;
      z = ref + delta;
    }
    if (i == tail) return ink;
    float d2 = dot(z, z);
    float logRadius = .5 * log(d2);
    float n = phase + float(i) + 1. - log2(logRadius);
    float distance = sqrt(d2) * logRadius / max(length(deriv), 1e-20);
    distance *= weight / scale;
    vec2 normal = mul(z, vec2(deriv.x, -deriv.y));
    normal /= max(length(normal), 1e-20);
    float light = clamp(.5 + .5 * dot(normal, vec2(-.6, .8)), 0., 1.);
    float radius = sqrt(distance);
    escapeRadius=radius;
    float glow = exp(-1.52 * radius);
    vec3 col = palette(n);
    col *= .67 + .48 * light;
    col += .10 * pow(light, 9.) * vec3(1., .96, .91);
    col += .10 * exp(-4. * radius) * palette(n + 11.);
    // The distance estimate is in view units. Below a pixel, neighbouring
    // samples can land on unrelated palette cycles and specular highlights.
    // Keep a soft, palette-specific rim until those details resolve.
    float span = distance / pixel;
    vec3 rim = ink + .36 * palette(8.) * smoothstep(.005, .075, span);
    vec3 shaded = mix(rim, mix(ink, col, glow), smoothstep(.03, .65, span));
    return mix(ink, shaded, smoothstep(0., 128., horizon - float(i)));
  }

  `;

  static fragment = FractalRenderer.sampling + `
  void main() {
    vec2 p = gl_FragCoord.xy;
    // Reference path for exports and devices without room for the grids.
    vec3 c = .25 * (sampleSet(p + vec2(-.125, -.375)) + sampleSet(p + vec2(.375, -.125))
                 + sampleSet(p + vec2(.125, .375)) + sampleSet(p + vec2(-.375, .125)));
    float noise = fract(52.982 * fract(dot(p, vec2(.06711056, .00583715))));
    outColor = vec4(c + (noise - .5) / 255., 1.);
  }`;
}
