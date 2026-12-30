// Verified Overgeared Hero pet curve for Lv. 1..56 (captured 2026-12-30).
// Format: [atk, costToNextLevel] for level (index + 1).
//
// Observed invariants:
// - HP is strictly 5 * ATK at every level (in-game UI truncates HP to 1 decimal place
//   starting at Lv. 37, e.g. 10,350 displays as "10.3K"). Always derive HP as ATK * 5.
// - ATK/lv is constant in 5-level blocks and jumps at every (5k + 1) level.
// - Upgrade cost increases linearly in 10-level blocks after Lv. 10:
//   +10/lv (10..20), +20/lv (20..30), +40/lv (30..40), +70/lv (40..50), +110/lv (50..56).
// - Do NOT append unverified/extrapolated levels to RAW; Lv. 57..EXTRAPOLATED_MAX_LV
//   are derived dynamically by extrapolateRaw() and flagged with `estimated: true`.
export const RAW = [
  [30, 1], [36, 2], [42, 4], [48, 6], [54, 9],
  [66, 12], [78, 16], [90, 20], [102, 25], [114, 30],
  [132, 40], [150, 50], [168, 60], [186, 70], [204, 80],
  [240, 90], [276, 100], [312, 110], [348, 120], [384, 130],
  [444, 150], [504, 170], [564, 190], [624, 210], [684, 230],
  [768, 250], [852, 270], [936, 290], [1020, 310], [1104, 330],
  [1230, 370], [1356, 410], [1482, 450], [1608, 490], [1734, 530],
  [1902, 570], [2070, 610], [2238, 650], [2406, 690], [2574, 730],
  [2808, 800], [3042, 870], [3276, 940], [3510, 1010], [3744, 1080],
  [4050, 1150], [4356, 1220], [4662, 1290], [4968, 1360], [5274, 1430],
  [5712, 1540], [6150, 1650], [6588, 1760], [7026, 1870], [7464, 1980],
  [8034, 2090]
];

export const VERIFIED_MAX_LV = RAW.length;
export const EXTRAPOLATED_MAX_LV = 80;

// Extrapolates Lv. 57..maxLv from observed patterns (clearly flagged `estimated: true` in UI):
// - Cost: exact quadratic 10-lv slope formula 10 + 5 * (tier - 1) * tier (+110 for 51..60, +160 for 61..70, +220 for 71..80).
// - ATK: keeps verified b_5 = 95 (+570/lv) through Lv. 60, then decays peak 10-lv jump efficiency
//   via a power-law fit on Lv. 16..56 (slope ~= -0.4355) anchored at verified Lv. 56 (570 / 1980),
//   using the observed midpoint rule for each tier's first 5-level half.
export function extrapolateRaw(raw = RAW, maxLv = EXTRAPOLATED_MAX_LV) {
  const rows = raw.map(([atk, nextCost]) => [atk, nextCost]);
  if (rows.length >= maxLv) return rows;

  const costs = rows.map((r) => r[1]);
  while (costs.length < maxLv) {
    const lv = costs.length + 1;
    const costTier = Math.floor((lv - 1) / 10);
    costs.push(costs[costs.length - 1] + 10 + 5 * (costTier - 1) * costTier);
  }

  // Fit power-law slope on ln(eff) vs ln(t) for verified 10-lv jump tiers t=2..6 (Lv. 16, 26, 36, 46, 56).
  const ts = [2, 3, 4, 5, 6];
  const effs = ts.map((t) => {
    const lv = t * 10 - 4;
    return (rows[lv - 1][0] - rows[lv - 2][0]) / rows[lv - 2][1];
  });
  const lnt = ts.map(Math.log);
  const lne = effs.map(Math.log);
  const mt = lnt.reduce((a, b) => a + b, 0) / ts.length;
  const me = lne.reduce((a, b) => a + b, 0) / ts.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < ts.length; i++) {
    num += (lnt[i] - mt) * (lne[i] - me);
    den += (lnt[i] - mt) ** 2;
  }
  const slope = num / den;
  const baseEff = effs[effs.length - 1];

  const bTier = [2, 6, 14, 28, 51, 95]; // dATK/6 at each 10-lv tier's second half; 95 observed at Lv. 55->56
  while (bTier.length * 10 < maxLv) {
    const t = bTier.length + 1;
    const prevCostAt5k = costs[t * 10 - 6];
    const targetEff = baseEff * Math.pow(t / 6, slope);
    bTier.push(Math.round((prevCostAt5k * targetEff) / 6));
  }

  let atk = rows[rows.length - 1][0];
  for (let lv = rows.length + 1; lv <= maxLv; lv++) {
    const block = Math.floor((lv - 1) / 5);
    const t = Math.floor(block / 2);
    const units = block % 2 === 1 ? bTier[t] : Math.floor((bTier[t - 1] + bTier[t]) / 2);
    atk += units * 6;
    rows.push([atk, costs[lv - 1]]);
  }
  return rows;
}

export function buildLevels(raw = RAW, verifiedCount = raw.length) {
  let cum = 0;
  return raw.map(([atk, nextCost], i) => {
    const row = { lv: i + 1, atk, hp: atk * 5, nextCost, cumCost: cum, estimated: i >= verifiedCount };
    cum += nextCost;
    return row;
  });
}

export const EXTENDED_RAW = extrapolateRaw(RAW, EXTRAPOLATED_MAX_LV);
export const VERIFIED_LEVELS = buildLevels(RAW, RAW.length);
export const LEVELS = buildLevels(EXTENDED_RAW, VERIFIED_MAX_LV);
export const VERIFIED_MAX_BUDGET = LEVELS[VERIFIED_MAX_LV - 1].cumCost * 3;
export const MAX_BUDGET = LEVELS[LEVELS.length - 1].cumCost * 3;
