import { T } from './tuning.js';

// Direct hits (either gun, or a punch) build one shared combo. Chain-reaction
// breaks neither add to it nor reset it. A miss resets it.
export class Combo {
  constructor() {
    this.value = 0;
    this.best = 0;
    this.tier = 0; // index into T.tierPower; 0 = below the first tier
    this.timer = 0;
    this.pulse = 0; // UI kick, decays
    this.onTier = null; // (threshold, tierIndex) => void
  }
  hit() {
    this.value++;
    this.best = Math.max(this.best, this.value);
    this.timer = T.comboWindow;
    this.pulse = 1;
    const tier = tierFor(this.value);
    if (tier > this.tier && this.onTier) this.onTier(T.tiers[tier - 1], tier);
    this.tier = tier;
  }
  miss() {
    this.value = 0;
    this.tier = 0;
    this.timer = 0;
  }
  update(dt) {
    this.pulse = Math.max(0, this.pulse - dt * 4);
    if (T.comboWindow > 0 && this.value > 0) {
      this.timer -= dt;
      if (this.timer <= 0) this.miss();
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
