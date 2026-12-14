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

  step(zoom, now, history, paced=false) {
    let elapsed = this.previous === null ? 0 : now - this.previous;
    if (this.previous===null || elapsed>=2000) {
      this.interval=1000/60;
      this.delay=0;
    }
    this.previous = now;
    if (elapsed <= 0) return 0;
    // Do not fast-forward after a sleeping computer or a suspended tab.
    if (elapsed >= 2000) return 0;
    // Absorb isolated stalls over several frames. Limit catch-up after a
    // long GPU stall and adapt to sustained changes in the refresh rate.
    if (paced) {
      const interval=this.interval || elapsed;
      this.interval=interval+.15*(Math.min(elapsed,interval*2)-interval);
      const due=elapsed+(this.delay||0);
      elapsed=Math.min(due,interval*1.3,elapsed+(this.delay||0)*.12);
      this.delay=Math.min(65,due-elapsed);
    }
    this.fraction += elapsed * this.rate / 1000;
    while (this.fraction >= 1) {
      history?.save(history.copy(zoom),1,0);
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

// Between camera changes the fractional zoom alone determines the view.
// Orbit points are immutable. Copy mutable lists, never pixels or in-flight searches.
class FlightHistory {
  constructor() { this.reset(0); }

  reset(fraction) {
    this.entries=[];
    this.start=fraction;
  }

  copy(z) {
    const stream=Object.assign(Object.create(Object.getPrototypeOf(z.stream)),z.stream);
    stream.queue=stream.queue.slice();
    stream.origin=stream.origin.slice();
    if (stream.landing) stream.landing={...stream.landing};
    const camera=Object.assign(Object.create(Object.getPrototypeOf(z)),z,{
      stream,plan:null,memory:z.memory.slice(),
      tour:z.tour && {...z.tour,turns:z.tour.turns.slice(),aims:z.tour.aims.slice(),jumps:z.tour.jumps.slice()}
    });
    return camera;
  }

  save(camera,end,start,jump=false) {
    this.entries.push({camera,end,start:this.start,jump});
    if (this.entries.length>128) this.entries.shift();
    this.start=start;
  }

  available(fraction) {
    return fraction>this.start || this.entries.length>0;
  }

  back(camera,fraction,amount) {
    while (amount>=fraction-this.start && this.entries.length) {
      const last=this.entries[this.entries.length-1];
      if (amount===fraction-this.start && last.end===1) break;
      amount-=fraction-this.start;
      this.entries.pop();
      camera=last.camera;
      fraction=last.end;
      this.start=last.start;
      // A forward seek skipped the intervening frames entirely.
      if (last.jump) { amount=0; break; }
    }
    return {camera,fraction:Math.max(this.start,fraction-amount)};
  }
}

if (typeof module !== "undefined") module.exports = {Motion,FlightHistory};
