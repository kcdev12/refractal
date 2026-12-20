// All gameplay knobs in one place. Tune these while playtesting.
export const T = {
  // Where crystals live (metres). The sea is toward -Z; the player stands near z = 1..8.
  box: { minX: -22, maxX: 22, minY: 3.5, maxY: 15, minZ: -28, maxZ: 6 },
  crystalRadius: [0.6, 1.1],
  crystalSpeed: [0.6, 1.5],
  waveBase: 26, // crystals in wave 1
  waveGrow: 4, // extra crystals per wave
  maxCrystals: 48,
  aimAssist: 0.025, // extra hit radius per metre of distance
  punchRadius: 0.12, // controller reach added to the crystal radius
  punchSpeed: 0.6, // m/s the controller must be moving for a touch to count as a punch

  // Combo
  comboWindow: 0, // seconds to land the next hit before the combo drops; 0 = never times out
  tiers: [3, 5, 10, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100],
  // Explosion power per tier: index 0 is below 3 combo, index 1 is 3 combo, ... index 13 is 100 combo.
  // Every explosion size/strength below scales with this. Each tier should be a big, obvious jump.
  tierPower: [1, 1.7, 2.4, 3.3, 4.2, 5.2, 6.0, 6.8, 7.5, 8.2, 8.8, 9.4, 10, 11],
  supernovaCombo: 20, // reaching this combo detonates everything in the sky
  chainKeep: 0.8, // a chained explosion has this fraction of the power of the one that set it off
  minChainPower: 0.6, // chains weaker than this fizzle (no further chaining)

  // Generic shatter as a function of power p (1 = no combo)
  shardCount: (p) => Math.min(40, Math.round(6 * p)),
  shardSpeed: (p) => Math.min(20, 3.5 + 2.5 * (p - 1)),
  shardLife: (p) => Math.min(1.6, 0.55 + 0.15 * (p - 1)),
  blastRadius: (p) => (p < 1.5 ? 0 : Math.min(10, 1.5 * (p - 1))),
  shardHitRadius: 0.25,
  maxShards: 400,
};
