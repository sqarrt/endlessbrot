// Only the fractional octave and elapsed frame time use Number. The scale of
// the whole view is never converted to a floating point number.
class Motion {
  constructor() {
    this.fraction = 0;
    this.rate = .5;
    this.previous = null;
  }

  step(zoom, now) {
    const elapsed = this.previous === null ? 0 : now - this.previous;
    this.previous = now;
    if (elapsed <= 0) return 0;
    // Do not fast-forward after a sleeping computer or a suspended tab.
    if (elapsed >= 2000) return 0;
    this.fraction += elapsed * this.rate / 1000;
    while (this.fraction >= 1) {
      zoom.double();
      this.fraction--;
    }
    return elapsed;
  }

  // Decimal approximation for display only. Retain the exact binary exponent
  // for values beyond the precision of the conversion constant.
  label(depth) {
    if (depth < 14n) {
      const n = 2 ** (Number(depth) + this.fraction);
      return [n.toLocaleString("ru-RU", {minimumFractionDigits: 2, maximumFractionDigits: 2}) + "×", ""];
    }
    if (depth > 10n ** 25n) {
      return [(2 ** this.fraction).toFixed(2).replace(".", ",") + " · 2", depth.toString()];
    }
    const unit = 10n ** 32n;
    const log = 30102999566398119521373889472449n * depth;
    let exponent = log / unit;
    let m = 10 ** (Number(log % unit) / 1e32 + this.fraction * Math.LOG10E * Math.LN2);
    if (m >= 9.995) { exponent++; m *= .1; }
    return [m.toFixed(2).replace(".", ",") + " · 10", exponent.toString()];
  }
}

// Keep motion independent of GPU load. Prefer native pixels, reduce spatial
// supersampling first, and drop resolution only on slower devices.
class Quality {
  static levels = [[.32, 1], [.46, 1], [.62, 1], [.79, 1], [1, 1], [1, 2], [1, 4]];
  constructor(gl) {
    this.gl = gl;
    this.timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    this.level = 5;
    this.frames = 0;
    this.good = this.slow = 0;
    this.query = null;
    this.lastChange = 0;
  }

  get setting() { return Quality.levels[this.level]; }

  observe(slow, fast, now) {
    this.slow = slow ? this.slow + 1 : 0;
    this.good = fast ? this.good + 1 : 0;
    const minSlow = this.timer ? 2 : 5;
    const minFast = this.timer ? 12 : 180;
    if (this.slow >= minSlow && this.level > 0) {
      this.level--;
    } else if (this.good >= minFast && this.level < Quality.levels.length - 1 &&
               now - this.lastChange > 1800) {
      this.level++;
    } else return;
    this.lastChange = now;
    this.good = this.slow = 0;
  }

  begin(now, elapsed) {
    const {gl, timer, query} = this;
    if (!timer) {
      if (elapsed > 0) this.observe(elapsed > 24, elapsed < 18.5, now);
      return false;
    }
    if (query && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
        const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        this.observe(ms > 11, ms < 3.8, now);
      }
      gl.deleteQuery(query);
      this.query = null;
    }
    if (this.query || this.frames++ % 5 !== 0) return false;
    this.query = gl.createQuery();
    if (!this.query) return false;
    gl.beginQuery(timer.TIME_ELAPSED_EXT, this.query);
    return true;
  }

  end() { this.gl.endQuery(this.timer.TIME_ELAPSED_EXT); }
}

if (typeof module !== "undefined") module.exports = {Motion, Quality};
