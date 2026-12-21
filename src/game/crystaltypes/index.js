import { lightning } from './lightning.js';
import { mandelbrot } from './mandelbrot.js';
import { paint } from './paint.js';
import { blackhole } from './blackhole.js';

export const TYPES = [lightning, mandelbrot, paint, blackhole];

export function pickType() {
  const total = TYPES.reduce((s, t) => s + t.weight, 0);
  let r = Math.random() * total;
  for (const t of TYPES) if ((r -= t.weight) <= 0) return t;
  return TYPES[0];
}
