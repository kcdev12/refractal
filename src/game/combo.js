import { T } from './tuning.js';

// A gun's combo: direct hits with that gun. A miss with that gun keeps only
// T.missKeep of it (half, rounded down; the other gun keeps its own); a critter
// reaching you, the combo timeout or a restart reset it to 0. The combo tier drives that gun's
// explosion power, bullet look and black hole size.
export class Combo {
  constructor() {
    this.value = 0;
    this.best = 0;
    this.tier = 0; // index into T.tierPower; 0 = below the first tier
    this.timer = 0;
    this.pulse = 0; // UI kick, decays
  }
  hit(n = 1) {
    this.value += n;
    this.best = Math.max(this.best, this.value);
    this.timer = T.comboWindow;
    this.pulse = 1;
    this.tier = tierFor(this.value);
  }
  // A miss: 20 -> 10, 7 -> 3.
  miss() {
    this.value = Math.floor(this.value * T.missKeep);
    this.tier = tierFor(this.value);
    if (!this.value) this.timer = 0;
  }
  reset() {
    this.value = 0;
    this.tier = 0;
    this.timer = 0;
  }
  update(dt) {
    this.pulse = Math.max(0, this.pulse - dt * 4);
    if (T.comboWindow > 0 && this.value > 0) {
      this.timer -= dt;
      if (this.timer <= 0) this.reset();
    }
  }
  // Explosion power multiplier for the current tier.
  get power() { return T.tierPower[this.tier] * T.explosionScale; }
}

export function tierFor(value) {
  let t = 0;
  while (t < T.tiers.length && value >= T.tiers[t]) t++;
  return t;
}
