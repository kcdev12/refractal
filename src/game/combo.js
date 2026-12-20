import { T } from './tuning.js';

// Hits in a row build the combo. Missing, or waiting too long, drops it.
export class Combo {
  constructor() {
    this.value = 0;
    this.best = 0;
    this.timer = 0;
    this.pulse = 0; // UI kick, decays
  }
  hit(amount = 1) {
    this.value += amount;
    this.best = Math.max(this.best, this.value);
    this.timer = T.comboWindow;
    this.pulse = 1;
  }
  miss() {
    this.value = 0;
    this.timer = 0;
  }
  update(dt) {
    this.pulse = Math.max(0, this.pulse - dt * 4);
    if (this.value > 0) {
      this.timer -= dt;
      if (this.timer <= 0) this.value = 0;
    }
  }
  get level() { return Math.floor(this.value); }
}
