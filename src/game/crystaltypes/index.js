import { lightning } from './lightning.js';
import { mandelbrot } from './mandelbrot.js';
import { paint } from './paint.js';
import { blackhole } from './blackhole.js';

export const TYPES = [lightning, mandelbrot, paint, blackhole];

// allow: { typeName: multiplier } for the current level (missing = not in this level).
export function pickType(allow = null) {
  const w = (t) => t.weight * (allow ? allow[t.name] || 0 : 1);
  const total = TYPES.reduce((s, t) => s + w(t), 0);
  if (total <= 0) return TYPES[0];
  let r = Math.random() * total;
  for (const t of TYPES) if ((r -= w(t)) <= 0) return t;
  return TYPES[0];
}
