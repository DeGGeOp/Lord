/**
 * 화면 그림(아이콘): 모두 여기서 직접 그린 SVG — 밖에서 가져온 그림은 없다.
 * 규칙: 48×48 판, 여백 4, 먹선 2.4, 둥근 끝, 옅은 색 한두 가지. 24px로 줄여도 구별되게 굵은 덩어리 위주로.
 * 새 그림은 ICONS에 한 줄 더하고, 한 장에 모아 보려면 `node scripts/icon-sheet.mjs`.
 */
const C = {
  ink: '#2f2a24', paper: '#f7efdb', wood: '#c9975c', woodDark: '#9a6a3c', stone: '#bdb9ad', stoneDark: '#96928a', soil: '#b9804f', straw: '#e6c667', tile: '#7b868c', brass: '#dcb24a',
  water: '#8fbacd', leaf: '#8fad68', leafDark: '#5f8248', red: '#c05a48', pink: '#ecaaa6', skin: '#ecc9a2', copper: '#cf7b45', iron: '#7e8795', blue: '#7d9bb6', snow: '#dce9ef', sun: '#eda545',
};
/** 칠한 꼴 · 선 · 동그라미 */
const f = (d: string, fill: string = 'none', w = 2.4) => `<path d="${d}" fill="${fill}" stroke-width="${w}"/>`;
const l = (d: string, color = C.ink, w = 2.4) => `<path d="${d}" stroke="${color}" stroke-width="${w}"/>`;
const o = (x: number, y: number, r: number, fill: string = 'none', w = 2.4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke-width="${w}"/>`;
const dot = (x: number, y: number, r = 1.6, color = C.ink) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="none"/>`;
/** 작게 줄여 겹쳐 넣기 */
const at = (x: number, y: number, s: number, body: string) => `<g transform="translate(${x} ${y}) scale(${s})" stroke-width="${2.4 / s}">${body}</g>`;
/** 허물기 표시: 오른쪽 아래 붉은 가위표 */
const X = `<circle cx="36" cy="36" r="9.5" fill="${C.red}" stroke-width="2"/>` + l('M32 32 L40 40 M40 32 L32 40', '#fff6e4', 2.8);

const log = (x: number, y: number, len: number) => f(`M${x} ${y - 6.5} H${x + len} a3.5 6.5 0 0 1 0 13 H${x} Z`, C.wood) + `<ellipse cx="${x}" cy="${y}" rx="5" ry="6.5" fill="${C.paper}"/><ellipse cx="${x}" cy="${y}" rx="1.7" ry="2.4" stroke-width="1.6"/>`;
const ore = (c: string) => f('M7 37 L11 21 L21 10 L33 13 L41 26 L39 38 Z', C.stoneDark) + l('M11 21 L22 24 L33 13 M22 24 L19 37', C.ink, 1.8) + f('M26 24 l6 -3 5 6 -4 6 -7 -2 Z', c, 1.8) + f('M12 29 l4 -2 2 4 -3 3 Z', c, 1.6);
const thatch = f('M12 25 V40 H36 V25', C.paper) + f('M5 27 Q9 10 24 8 Q39 10 43 27 Q24 21 5 27 Z', C.straw) + f('M20 40 V31 H28 V40', C.wood, 2);
const giwa = f('M11 26 V40 H37 V26', C.paper) + f('M3 26 Q11 23 14 12 H34 Q37 23 45 26 Q24 21 3 26 Z', C.tile) + l('M19 13 L17 23 M24 13 V22 M29 13 L31 23', C.ink, 1.5) + f('M20 40 V31 H28 V40', C.wood, 2);
const sprout = (x: number, y: number) => l(`M${x} ${y} V${y - 9}`) + f(`M${x} ${y - 6} q-7 0 -7 -7 q7 0 7 7 Z`, C.leaf, 1.8) + f(`M${x} ${y - 8} q7 0 7 -7 q-7 0 -7 7 Z`, C.leaf, 1.8);
/** 위에서 본 땅 네모와 네 귀 말뚝 */
const plot = (fill: string, dash = '') => `<path d="M8 17 L36 8 L42 32 L13 40 Z" fill="${fill}"${dash}/>` + [[8, 17], [36, 8], [42, 32], [13, 40]].map(([x, y]) => dot(x, y, 3)).join('');
const road = (w: number, fill: string = C.soil) => f(`M${24 - w * 0.42} 6 H${24 + w * 0.42} L${24 + w} 42 H${24 - w} Z`, fill);
const axe = l('M12 40 L32 12', C.ink, 5.4) + l('M12 40 L32 12', C.wood, 2.4) + f('M26 9 Q38 5 42 18 Q36 17 33 22 Z', C.iron);
const pick = l('M36 40 L20 13', C.ink, 5.4) + l('M36 40 L20 13', C.wood, 2.4) + f('M6 21 Q14 7 32 8 Q19 12 6 21 Z', C.iron);
const arch = f('M4 33 V25 Q24 8 44 25 V33 H36 Q34 22 24 22 Q14 22 12 33 Z', C.stone) + l('M4 39 q5 -4 10 0 t10 0 t10 0 t10 0', C.blue, 2.6);
const stakes = [9, 17, 25, 33].map((x) => f(`M${x} 40 V15 l3.5 -6 3.5 6 V40 Z`, C.wood, 2)).join('');
const masonry = l('M7 27 H41 M7 34 H41 M17 20 V27 M30 20 V27 M12 27 V34 M24 27 V34 M36 27 V34 M18 34 V41 M31 34 V41', C.ink, 1.6);
const wall = f('M6 41 V13 H13 V19 H20 V13 H28 V19 H35 V13 H42 V41 Z', C.stone) + masonry;
const person = f('M9 43 Q9 28 24 28 Q39 28 39 43 Z', C.paper) + l('M18 29 L26 38 M30 29 L22 38', C.ink, 2) + o(24, 18, 8.5, C.skin) + f('M15.5 17 Q16 8.5 24 8.5 Q32 8.5 32.5 17 Q24 12 15.5 17 Z', C.ink, 1.5) + o(24, 6.2, 2.6, C.ink, 1);
const fish = f('M5 25 Q16 11 33 22 L43 14 Q40 25 43 35 L33 27 Q16 39 5 25 Z', C.blue) + dot(13, 23.5, 2) + l('M20 19 Q23 25 20 31', C.ink, 1.8);
const gearD = (() => { let d = ''; for (let i = 0; i < 8; i++) for (const [a, r] of [[-15, 19], [15, 19], [18, 14], [27, 14]]) { const t = ((i * 45 + a) * Math.PI) / 180; d += `${d ? 'L' : 'M'}${(24 + Math.sin(t) * r).toFixed(1)} ${(24 - Math.cos(t) * r).toFixed(1)} `; } return d + 'Z'; })();
const chev = (xs: number[]) => xs.map((x) => l(`M${x} 13 L${x + 10} 24 L${x} 35`, C.ink, 5)).join('');
const koreaD = 'M11 16 L21 9 L30 8 L38 2 L42 6 L35 13 L28 18 L33 24 L38 32 L36 38 L29 41 L20 44 L18 37 L22 31 L18 28 L20 24 L12 24 L16 19 Z';

/** 기본 그림 (48×48) */
export const ICONS = {
  // ── 자원 ──
  wood: log(16, 16, 24) + log(10, 31, 28),
  stone: f('M14 8 H34 V21 H14 Z', C.stone) + f('M5 21 H24 V39 H5 Z', C.stone) + f('M24 21 H43 V39 H24 Z', C.stoneDark) + l('M19 13 l5 0 M10 27 l6 0 M30 32 l6 0', C.ink, 1.8),
  clay: f('M4 40 Q11 25 19 23 Q26 19 32 27 Q40 31 44 40 Z', C.soil) + dot(16, 33) + dot(25, 29) + dot(33, 35) + dot(23, 36) + l('M35 25 L42 7', C.ink, 2.8) + f('M38 6 L45 9 L43 13 L36 10 Z', C.wood, 1.8),
  straw: f('M8 9 Q16 16 20 26 L13 42 H35 L28 26 Q32 16 40 9 Q32 5 24 6 Q16 5 8 9 Z', C.straw) + l('M17 9 L23 24 M24 8 V24 M31 9 L25 24 M20 40 L23 30 M28 40 L25 30', C.woodDark, 1.8) + l('M17.5 26.5 H30.5', C.red, 4),
  food: f('M10 23 Q14 9 24 9 Q34 9 38 23 Z', '#fffaf0') + f('M5 23 H43 Q42 37 31 40 H17 Q6 37 5 23 Z', C.brass) + dot(19, 17, 1.3) + dot(25, 14, 1.3) + dot(29, 19, 1.3),
  rice: l('M18 43 Q20 22 32 8', C.leafDark, 2.8) + [[31, 10, 35], [25, 17, -25], [33, 18, 40], [21, 25, -25], [29, 26, 40], [19, 33, -25]].map(([x, y, a]) => `<ellipse cx="${x}" cy="${y}" rx="3.6" ry="6" transform="rotate(${a} ${x} ${y})" fill="${C.straw}" stroke-width="1.9"/>`).join(''),
  meat: l('M8 40 L20 28', C.ink, 7) + o(6.5, 37, 3, C.paper, 2) + o(11, 41.5, 3, C.paper, 2) + l('M9 39 L20 28', C.paper, 3.4) + f('M17 31 Q10 17 21 9 Q34 2 42 12 Q46 25 34 32 Q24 37 17 31 Z', C.woodDark) + l('M23 15 Q29 9 35 13', '#e0b184', 2.6) + l('M37 21 Q35 26 30 28', C.ink, 1.6),
  fish,
  veg: f('M14 20 Q9 31 19 38 Q23 40 24 45 Q25 40 29 38 Q39 31 34 20 Z', '#fffaf0') + f('M14 21 Q3 17 9 7 Q15 8 18 13 Q17 5 24 3 Q31 5 30 13 Q33 8 39 7 Q45 17 34 21 Q24 25 14 21 Z', C.leaf) + l('M24 9 V21 M14 12 L20 20 M34 12 L28 20', C.leafDark, 1.8),
  egg: '<ellipse cx="30" cy="22" rx="10.5" ry="14" fill="#f7efdb" transform="rotate(8 30 22)"/><ellipse cx="17" cy="31" rx="9.5" ry="12" fill="#ead2ab" transform="rotate(-10 17 31)"/>' + l('M13 25 q2 -3 4 -3.5', '#fff6e4', 2),
  tile: [6, 18, 30].map((x) => f(`M${x} 23 V14 a6 6 0 0 1 12 0 V23 Z`, C.tile)).join('') + [6, 18, 30].map((x) => f(`M${x} 40 V30 a6 6 0 0 1 12 0 V40 Z`, C.tile)).join('') + l('M4 41 H44', C.ink, 3),
  hide: f('M20 5 L24 8 L28 5 L31 13 L42 10 L40 18 L35 22 L36 30 L43 37 L36 42 L29 37 L24 44 L19 37 L12 42 L5 37 L12 30 L13 22 L8 18 L6 10 L17 13 Z', C.wood) + l('M24 15 V33', C.woodDark, 2),
  coin: o(30, 19, 13, C.woodDark) + o(20, 27, 15, C.brass) + f('M15 22 H25 V32 H15 Z', C.paper) + l('M20 15.5 v2 M20 36.5 v2 M8.5 27 h2 M29.5 27 h2', C.ink, 2),
  ore: ore(C.brass), ore_copper: ore(C.copper), ore_iron: ore('#4f5965'), ore_gold: ore('#f0c63c'),
  water: f('M14 13 H34 Q32 18 37 22 Q42 29 37 38 Q35 42 31 42 H17 Q13 42 11 38 Q6 29 11 22 Q16 18 14 13 Z', C.soil) + `<ellipse cx="24" cy="12" rx="10.5" ry="4.5" fill="${C.water}"/>` + l('M10 23 Q3 24 6 31 M38 23 Q45 24 42 31', C.ink, 2.4) + f('M24 21 Q30 28 28 32 Q24 36 20 32 Q18 28 24 21 Z', C.water, 1.8),
  know: f('M9 7 H35 V41 H9 Z', C.blue) + f('M35 9 L39 11 V43 H13 L9 41', C.paper, 2) + l('M14.5 7 V41 M9 14 h5.5 M9 21 h5.5 M9 28 h5.5 M9 35 h5.5', C.paper, 2) + f('M20 13 H29 V27 H20 Z', C.paper, 1.8) + f('M9 7 H35 V41 H9 Z'),
  people: person,

  // ── 배속 ──
  pause: l('M17 12 V36 M31 12 V36', C.ink, 6), speed1: chev([19]), speed4: chev([12, 24]), speed8: chev([7, 18, 29]),

  // ── 아래 둥근 단추 ──
  road: f('M28 5 Q44 10 30 18 Q14 25 27 31 Q37 36 33 43 H11 Q16 36 11 32 Q-2 22 17 15 Q29 10 22 5 Z', C.soil) + l('M25.5 8 Q31 11 24 15.5 M14 22 Q11 26 18 31 M22 36 Q23.5 39 22 42', C.paper, 2.2) + sprout(39, 30),
  build: l('M10 41 L27 20', C.ink, 7.4) + l('M10 41 L27 20', C.wood, 3.4) + f('M17 13 L26 5 Q34 5 36 9 L43 15 L36 23 L31 19 L27 22 Z', C.iron),
  map: f('M5 11 L17 6 L31 11 L43 6 V37 L31 42 L17 37 L5 42 Z', C.paper) + f('M17 6 L31 11 V42 L17 37 Z', '#e8d8b0') + l('M9 30 Q14 22 20 26 Q28 32 30 22', C.red, 2.4) + l('M34 15 l5 5 M39 15 l-5 5', C.red, 2.6) + l('M9 17 q3 -3 5 0', C.leafDark, 2.2),
  book: f('M24 12 Q15 6 4 9 V38 Q15 35 24 41 Q33 35 44 38 V9 Q33 6 24 12 Z', C.paper) + l('M24 12 V41') + l('M9 16 Q15 15 19 18 M9 23 Q15 22 19 25 M9 30 Q15 29 19 32 M29 18 Q33 15 39 16 M29 25 Q33 22 39 23', C.ink, 1.8) + f('M33 30 V43 L36.5 39.5 L40 43 V29 Z', C.red, 1.8),
  gear: f(gearD, C.stone) + o(24, 24, 6, C.paper),

  // ── 갈래 ──
  c_roads: l('M9 42 Q12 26 24 24 Q36 22 39 6', C.ink, 13) + l('M9 42 Q12 26 24 24 Q36 22 39 6', C.soil, 8.4) + l('M9 42 Q12 26 24 24 Q36 22 39 6', C.paper, 1.8),
  c_bridges: arch,
  c_housing: thatch,
  c_farming: f('M4 42 Q24 30 44 42 Z', C.soil) + sprout(12, 36) + sprout(24, 33) + sprout(36, 36),
  c_production: axe + pick,
  c_storage: f('M6 20 H42 V41 H6 Z', C.wood) + l('M6 27.5 H42 M6 34.5 H42 M13 20 V41 M35 20 V41', C.ink, 1.8) + f('M10 20 Q9 8 17 8 L19 5 L21 8 Q28 9 27 20 Z', C.straw) + f('M27 20 Q26 11 32 11 Q39 11 38 20 Z', C.straw),
  c_public: giwa,
  c_military: l('M9 42 L31 14', C.ink, 5) + l('M9 42 L31 14', C.wood, 2) + f('M28 17 Q29 7 39 4 Q40 14 31 19 Z', C.iron, 2) + l('M39 42 L17 14', C.ink, 5) + l('M39 42 L17 14', C.wood, 2) + f('M20 17 Q19 7 9 4 Q8 14 17 19 Z', C.iron, 2) + l('M21 26 l6 0', C.red, 4),
  c_korea: f('M6 6 H42 V42 H6 Z', C.water) + at(5.5, 5.5, 0.77, f(koreaD, C.leaf)),
  c_view: f('M3 24 Q24 4 45 24 Q24 44 3 24 Z', C.paper) + o(24, 24, 8, C.blue) + dot(24, 24, 3.6),

  // ── 길 ──
  t_path: road(6), t_lane: road(11) + l('M24 11 v5 M24 22 v6 M24 34 v6', C.paper, 2), t_avenue: road(19) + l('M20 9 L14 40 M28 9 L34 40', C.paper, 2),
  t_upgrade: road(11) + l('M38 26 V9', C.ink, 7) + f('M29 17 L38 5 L47 17 Z', C.leaf, 2) + l('M38 25 V12', C.leaf, 3.4), t_roadcut: road(11) + X,
  t_bridge: l('M4 40 q5 -4 10 0 t10 0 t10 0 t10 0', C.blue, 2.6) + l('M12 25 V37 M24 22 V37 M36 25 V37', C.ink, 3.6) + f('M3 23 Q24 13 45 23 V29 Q24 19 3 29 Z', C.wood) + l('M14 20 v6 M24 18 v6 M34 20 v6', C.ink, 1.6) + l('M24 3 V13 M19 8 L24 13.5 L29 8', C.leafDark, 3),
  t_bridgecut: arch + X,
  t_ferry: f('M4 27 H44 Q40 38 32 38 H14 Q7 38 4 27 Z', C.wood) + l('M34 6 L25 38', C.ink, 2.6) + o(17, 15, 4.5, C.skin) + f('M10 27 Q10 20 17 20 Q24 20 24 27 Z', C.paper) + l('M4 43 q5 -3 10 0 t10 0 t10 0 t10 0', C.blue, 2.4),

  // ── 부지 ──
  p_commoner: plot('#ead9ac') + at(13.5, 11, 0.5, thatch), p_gentry: plot('#dcc4dd') + at(13.5, 11, 0.5, giwa), p_work: plot('#c2d6e6') + at(14, 12, 0.48, axe), p_public: plot('#eec9a8') + l('M20 33 V14', C.ink, 2.4) + f('M20 14 H32 L29 18 L32 22 H20 Z', C.red, 1.8),
  p_dryfield: plot('#d9a877') + l('M16 17 L21 36 M23 14.5 L28 34 M30 12.5 L35 32', C.leafDark, 3.4),
  p_paddy: plot(C.water) + [[18, 22], [29, 18], [22, 33], [33, 29]].map(([x, y]) => l(`M${x} ${y} v-6 M${x} ${y} l-3.5 -5 M${x} ${y} l3.5 -5`, C.leafDark, 2)).join(''),
  p_hwajeon: plot('#a98a66') + f('M25 12 Q35 21 31 29 Q28 34 23 33 Q16 31 18 23 Q21 24 22 21 Q23 16 25 12 Z', C.sun, 2) + f('M25 23 Q29 28 26 32 Q22 32 22 28 Q24 27 25 23 Z', C.red, 1.4),

  // ── 비탈 ──
  e_terrace: f('M4 42 V36 H17 V28 H30 V19 H44 V42 Z', C.soil) + [[17, 28, 36], [30, 19, 28]].map(([x, a, b]) => f(`M${x - 3} ${a} h6 V${b} h-6 Z`, C.stone, 2)).join('') + sprout(9.5, 35) + sprout(38, 18),
  e_grade: `<path d="M8 32 L40 8 L44 12 V30 H8 Z" fill="${C.paper}" stroke-dasharray="4 4" stroke-width="2"/>` + f('M4 30 H44 V42 H4 Z', C.soil) + l('M33 15 Q24 15 18 23', C.red, 3) + l('M17 16 V24.5 H25', C.red, 3),
  e_undo: l('M14 17 H30 a10 10 0 0 1 0 21 H15', C.ink, 7) + l('M14 17 H30 a10 10 0 0 1 0 21 H15', C.leaf, 3) + f('M17 7 V27 L5 17 Z', C.leaf),

  // ── 성벽 ──
  f_mokchaek: stakes + l('M5 22 H44 M5 32 H44', C.ink, 4.4) + l('M5 22 H44 M5 32 H44', C.woodDark, 1.8),
  f_mokchaekEarth: stakes + l('M5 21 H44', C.ink, 4.4) + l('M5 21 H44', C.woodDark, 1.8) + f('M3 42 Q10 28 24 28 Q38 28 45 42 Z', C.soil),
  f_toseong: f('M4 41 L13 13 H35 L44 41 Z', C.soil) + l('M11 20 H37 M9 27 H39 M7 34 H41', C.woodDark, 2), f_seokseong: wall,
  f_gate: f('M5 42 V24 H43 V42 H31 V35 a7 7 0 0 0 -14 0 V42 Z', C.stone) + f('M3 18 Q11 15 13 7 H35 Q37 15 45 18 Q24 14 3 18 Z', C.tile) + l('M12 18 V24 M24 17 V24 M36 18 V24', C.ink, 2.6),
  f_ongseong: l('M4 13 H17 M31 13 H44', C.ink, 9) + l('M4 13 H17 M31 13 H44', C.stone, 4.4) + l('M9 15 Q8 39 27 38 M39 15 Q39.5 25 36.5 31', C.ink, 9) + l('M9 15 Q8 39 27 38 M39 15 Q39.5 25 36.5 31', C.stone, 4.4) + l('M24 9 V22 M19 17.5 L24 23 L29 17.5', C.red, 2.6),
  f_chi: l('M4 12 H16 V33 H32 V12 H44', C.ink, 9) + l('M4 12 H16 V33 H32 V12 H44', C.stone, 4.4) + l('M24 38 v6 M38 24 l5 3 M10 24 l-5 3', C.red, 2.6),
  f_stairs: f('M5 42 V34 H14 V26 H23 V18 H32 V10 H43 V42 Z', C.stone) + l('M14 34 V42 M23 26 V42 M32 18 V42', C.ink, 1.6),
  f_tower: l('M12 43 L17 22 M36 43 L31 22 M14 35 L33 28 M34 35 L15 28', C.ink, 2.8) + f('M11 16 H37 V23 H11 Z', C.wood) + f('M6 14 Q21 10 24 4 Q27 10 42 14 Z', C.straw),
  f_moat: f('M3 13 H13 L18 37 H30 L35 13 H45 V43 H3 Z', C.soil) + f('M15 23 H33 L30 37 H18 Z', C.water, 2) + l('M20 28.5 q2.5 -2 4 0 t4 0', C.ink, 1.6),
  f_mokik: f('M3 35 H45 V43 H3 Z', C.soil) + [8, 20, 32].map((x) => f(`M${x - 3} 36 L${x + 8} 9 L${x + 4} 36 Z`, C.wood, 2)).join(''),
  f_nokgak: l('M5 38 L41 27', C.ink, 6) + l('M5 38 L41 27', C.woodDark, 2.4) + l('M13 36 L8 20 M11 28 L16 20 M24 32 L20 13 M22 22 L29 14 M35 29 L32 12 M34 22 L42 15 M20 34 L24 43 M32 30 L37 40', C.ink, 2.8),
  f_cut: wall + X,

  // ── 지도에서 보기 ──
  v_land: f('M10 21 L30 20 Q32 13 31 8 L36 11 L43 13 L42 18 L37 20 L36 29 V42 H32 V31 H17 L16 42 H12 L11 30 Q7 27 10 21 Z', C.wood) + l('M34 10 L30 3 M34 10 L38 3 M32 6 L27 5 M36 6 L41 5', C.ink, 2) + dot(37.5, 14.5, 1.4),
  v_water: fish + l('M4 42 q5 -4 10 0 t10 0 t10 0 t10 0', C.blue, 2.4),
  v_river: f('M18 5 Q5 14 20 22 Q32 29 18 43 H35 Q46 27 31 19 Q21 13 31 5 Z', C.water) + l('M21 13 q4 -2 7 0 M27 27 q5 -2 8 1 M26 36 q4 -2 8 0', C.ink, 1.8),
  v_vein: f('M3 41 L18 10 L26 22 L32 15 L45 41 Z', C.stoneDark) + l('M13 37 L20 28 L26 33 L36 29', C.ink, 7) + l('M13 37 L20 28 L26 33 L36 29', C.brass, 3.6),
  v_owner: f('M6 14 L23 8 L27 24 L10 29 Z', C.red) + f('M23 8 L39 6 L43 20 L27 24 Z', C.leaf) + f('M10 29 L27 24 L31 41 L14 42 Z', C.blue) + f('M27 24 L43 20 L44 37 L31 41 Z', C.straw),
  v_plots: plot('#f3e6c4', ' stroke-dasharray="5 5"'),

  // ── 도구의 선택지 ──
  o_draw: f('M9 15 L37 8 L40 36 L12 40 Z', C.paper, 2) + [[9, 15], [37, 8], [40, 36], [12, 40]].map(([x, y]) => o(x, y, 4, C.red, 2)).join(''),
  o_quick: f('M4 32 H44 V42 H4 Z', C.soil) + f('M9 11 H37 V32 H9 Z', C.paper, 2) + f('M28 14 L44 23 L37 25 L41 32 L37 34 L33 27 L29 31 Z', '#fff'),
  o_follow: l('M4 38 Q24 38 42 8', C.ink, 10) + l('M4 38 Q24 38 42 8', C.soil, 5.4) + l('M4 27 Q18 27 30 7', C.red, 2.8) + o(4.5, 27, 3.4, C.red, 1.6) + o(30, 7, 3.4, C.red, 1.6),
  o_split: f('M6 13 H42 V37 H6 Z', C.paper) + l('M18 13 V37 M30 13 V37', C.red, 2.8), o_width: l('M5 11 V37 M43 11 V37') + l('M10 24 H38 M16 17 L9 24 L16 31 M32 17 L39 24 L32 31', C.red, 3),
  o_square: l('M10 6 V38 H42', C.ink, 7) + l('M10 6 V38 H42', C.wood, 3) + f('M14 26 H22 V34', 'none', 2.2), o_stop: l('M12 12 L36 36 M36 12 L12 36', C.red, 6), o_lay: l('M8 25 L20 37 L41 11', C.leafDark, 6),

  // ── 사전 ──
  d_job: f('M6 31 L28 6 Q38 3 41 12 Q34 10 31 13 L31 13 Z', C.iron) + l('M26 17 L42 42', C.ink, 5.8) + l('M27 18.5 L42 42', C.wood, 2.6),
  d_class: f('M14 31 L17 10 Q24 7 31 10 L34 31 Z', C.ink) + `<ellipse cx="24" cy="31" rx="21" ry="6.5" fill="#4a433a"/>` + l('M15.5 26 Q24 29.5 32.5 26', C.red, 2.4) + l('M13 36 Q14 43 20 44 M35 36 Q34 43 28 44', C.ink, 2),
  d_keys: f('M7 9 H41 V37 Q41 41 37 41 H11 Q7 41 7 37 Z', C.stone) + f('M12 9 H36 V31 H12 Z', C.paper, 2) + l('M18 26 L24 14 L30 26 M20.5 21.5 H27.5', C.ink, 2.6),
  d_research: l('M24 42 V29 M24 29 L11 21 M24 29 L37 21 M24 29 V14', C.ink, 2.8) + o(24, 11, 6, C.sun) + o(10, 19, 6, C.leaf) + o(38, 19, 6, C.leaf) + f('M16 37 H32 V44 H16 Z', C.paper),
  d_news: f('M5 12 H43 V37 H5 Z', C.paper) + l('M5 13 L24 27 L43 13') + o(24, 28, 5, C.red, 2),
} as const;
export type IconId = keyof typeof ICONS;

const petal = (x: number, y: number, s: number) => at(x, y, s, [0, 72, 144, 216, 288].map((a) => `<ellipse cx="0" cy="-8" rx="6" ry="7.5" transform="rotate(${a})" fill="${C.pink}" stroke-width="1.8"/>`).join('') + `<circle r="3.4" fill="${C.sun}" stroke-width="1.4"/>`);
const leafAt = (x: number, y: number, a: number, s = 1) => `<g transform="translate(${x} ${y}) rotate(${a}) scale(${s})">${f('M0 0 Q9 -12 26 0 Q9 12 0 0 Z', C.leaf, 2)}${l('M2 0 H21', C.leafDark, 1.6)}</g>`;
const flake = [0, 60, 120, 180, 240, 300].map((a) => `<g transform="rotate(${a} 48 48)">${l('M48 48 V14 M48 24 L40 16 M48 24 L56 16 M48 35 L41 28 M48 35 L55 28', '#3f6c86', 4)}</g>`).join('');
const mapleD = 'M36.2 66.8 L25.1 69.3 L32.2 60.5 L31.4 58.5 L24.5 57.1 L10.4 49.7 L26.0 46.6 L33.1 46.8 L27.2 39.3 L21.0 22.8 L36.2 31.8 L42.2 39.0 L41.6 27.2 L48.0 9.0 L54.4 27.2 L53.8 39.0 L59.8 31.8 L75.0 22.8 L68.8 39.3 L62.9 46.8 L70.0 46.6 L85.6 49.7 L71.5 57.1 L64.6 58.5 L63.8 60.5 L70.9 69.3 L59.8 66.8 L48.0 64.0 Z';
/** 계절 큰 그림 (96×96) — 차례는 data/calendar의 봄·여름·가을·겨울 */
export const SEASON_ART = [
  `<circle cx="48" cy="48" r="46" fill="#f6e7df" stroke="none"/>` + l('M6 74 Q34 68 50 50 Q64 36 88 30 M50 50 Q50 32 40 16 M32 65 Q48 70 62 82', C.ink, 7) + l('M6 74 Q34 68 50 50 Q64 36 88 30 M50 50 Q50 32 40 16 M32 65 Q48 70 62 82', C.woodDark, 3) + petal(38, 20, 1) + petal(70, 33, 1.15) + petal(62, 79, 0.95) + petal(33, 51, 0.95) + o(88, 29, 3.6, C.pink, 1.8) + o(55, 32, 3.2, C.pink, 1.8) + o(16, 66, 3.4, C.pink, 1.8),
  `<circle cx="48" cy="48" r="46" fill="#e7eed6" stroke="none"/>` + o(54, 38, 17, C.sun, 2.6) + Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5, s = Math.sin(a), c = Math.cos(a); return l(`M${(54 + s * 22).toFixed(1)} ${(38 - c * 22).toFixed(1)} L${(54 + s * 28).toFixed(1)} ${(38 - c * 28).toFixed(1)}`, C.red, 3); }).join('') + l('M6 84 Q32 76 62 72', C.ink, 3) + leafAt(14, 81, -62, 1.15) + leafAt(28, 77, -42, 1.2) + leafAt(44, 74, -24, 1.15) + leafAt(60, 72, 2, 1.1) + leafAt(36, 76, 26, 0.9),
  `<circle cx="48" cy="48" r="46" fill="#f5e3c6" stroke="none"/><g transform="rotate(14 48 48)">${l('M48 62 Q49 76 43 86', C.ink, 4.4)}${f(mapleD, '#d2552f', 2.6)}${l('M48 58 L31.1 65.6 M48 58 L20.2 51.1 M48 58 L28.0 31.2 M48 58 L48.0 21.0 M48 58 L68.0 31.2 M48 58 L75.8 51.1 M48 58 L64.9 65.6', '#8a3320', 1.8)}</g>`,
  `<circle cx="48" cy="48" r="46" fill="#dfeaf0" stroke="none"/>` + flake + `<circle cx="48" cy="48" r="5" fill="#fff" stroke="#3f6c86" stroke-width="3"/>` + [[22, 20], [76, 24], [18, 66], [78, 70]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.4" fill="#fff" stroke="none"/>`).join(''),
];

const wrap = (body: string, box: number, cls: string) => `<svg class="${cls}" viewBox="0 0 ${box} ${box}" fill="none" stroke="${C.ink}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const icon = (id: IconId, cls = 'ico') => wrap(ICONS[id], 48, cls);
export const seasonArt = (season: number, cls = 'season-art') => wrap(SEASON_ART[season], 96, cls);
/** 그림이 있는 이름인가 (자원 id 등) */
export const hasIcon = (id: string): id is IconId => id in ICONS;
