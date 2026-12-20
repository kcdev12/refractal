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
  comboWindow: 1.0, // seconds to land the next hit before the combo drops
  chainComboGain: 0.5, // combo added by each chain-reaction shatter
  supernovaCombo: 20, // combo that detonates the whole sky

  // Shatter as a function of energy e (= combo at the moment of the break)
  shardCount: (e) => Math.min(36, Math.round(5 + e * 2.2)),
  shardSpeed: (e) => Math.min(18, 3 + e * 0.9),
  shardLife: (e) => Math.min(1.4, 0.5 + e * 0.06),
  blastRadius: (e) => (e < 4 ? 0 : Math.min(8, (e - 3) * 0.6)),
  chainEnergyKeep: 0.9, // chained shatter energy = max(shard energy * this, current combo)
  shardHitRadius: 0.25,
  maxShards: 400,
};
