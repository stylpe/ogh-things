// Verified Overgeared Hero pet curve for Lv. 1..56 (captured 2026-12-30).
// Format: [atk, costToNextLevel] for level (index + 1).
//
// Observed invariants (for sanity-checking new captures, NOT blind extrapolation):
// - HP is strictly 5 * ATK at every level (in-game UI truncates HP to 1 decimal place
//   starting at Lv. 37, e.g. 10,350 displays as "10.3K"). Always derive HP as ATK * 5.
// - ATK/lv is constant in 5-level blocks and jumps at every (5k + 1) level.
// - Upgrade cost increases linearly in 10-level blocks after Lv. 10:
//   +10/lv (10..20), +20/lv (20..30), +40/lv (30..40), +70/lv (40..50), +110/lv (50..56).
// - Do NOT append unverified/extrapolated levels here.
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

export function buildLevels(raw = RAW) {
  let cum = 0;
  return raw.map(([atk, nextCost], i) => {
    const row = { lv: i + 1, atk, hp: atk * 5, nextCost, cumCost: cum };
    cum += nextCost;
    return row;
  });
}

export const LEVELS = buildLevels(RAW);
export const MAX_BUDGET = LEVELS[LEVELS.length - 1].cumCost * 3;
