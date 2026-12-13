// Only the fractional octave and elapsed frame time use Number. The scale of
// the whole view is never converted to a floating point number.
class Motion {
  constructor() {
    this.fraction = 0;
    this.rate = .25;
    this.setLocale("en");
    this.previous = null;
  }

  setLocale(locale) {
    this.format = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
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
      return [this.format.format(n) + "×", ""];
    }
    if (depth > 10n ** 25n) {
      return [this.format.format(2 ** this.fraction) + " · 2", depth.toString()];
    }
    const unit = 10n ** 32n;
    const log = 30102999566398119521373889472449n * depth;
    let exponent = log / unit;
    let m = 10 ** (Number(log % unit) / 1e32 + this.fraction * Math.LOG10E * Math.LN2);
    if (m >= 9.995) { exponent++; m *= .1; }
    return [this.format.format(m) + " · 10", exponent.toString()];
  }
}

if (typeof module !== "undefined") module.exports = {Motion};
