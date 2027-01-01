// 아이콘 표: src/ui/icons.ts의 그림과 건물 카드(src/ui/cards)를 한 장에 모은다 (보는 용도 — 저장소에는 두지 않는다)
// 사용: node scripts/icon-sheet.mjs <나올 파일.png>
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
import { ICONS, icon, seasonArt } from '../src/ui/icons.ts';
const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.argv[2] ?? 'icon-sheet.png', CARDS = path.join(import.meta.dirname, '..', 'src', 'ui', 'cards');
const N = { wood: '목재', stone: '석재', clay: '흙', straw: '볏짚', food: '식량', tile: '기와', hide: '가죽', coin: '엽전', ore: '광석', know: '학식', people: '인구', water: '물', rice: '쌀', meat: '고기', fish: '생선', veg: '채소', egg: '달걀', ore_copper: '구리 광석', ore_iron: '철 광석', ore_gold: '금 광석',
  pause: '정지', speed1: '정배속', speed4: '4배속', speed8: '8배속', road: '길', build: '건축', map: '지도', book: '사전', gear: '설정',
  c_roads: '도로', c_bridges: '다리와 나루', c_housing: '거주', c_farming: '농사', c_production: '생산', c_storage: '저장', c_public: '행정', c_military: '군사', c_korea: '팔도 지도', c_view: '보기',
  t_path: '소로', t_lane: '중로', t_avenue: '대로', t_upgrade: '올리기', t_roadcut: '철거', t_bridge: '다리 놓기', t_bridgecut: '다리 허물기', t_ferry: '나루',
  p_commoner: '민가 부지', p_gentry: '양반가 부지', p_work: '생산 부지', p_public: '공공 부지', p_dryfield: '밭', p_paddy: '논', p_hwajeon: '화전', e_terrace: '축대', e_grade: '땅 깎기', e_undo: '되돌리기',
  f_mokchaek: '목책', f_mokchaekEarth: '흙 보강 목책', f_toseong: '토성', f_seokseong: '석축 읍성', f_gate: '성문', f_ongseong: '옹성', f_chi: '치', f_stairs: '등성 계단', f_tower: '망루', f_moat: '해자', f_mokik: '목익', f_nokgak: '녹각', f_cut: '허물기',
  v_land: '동물', v_water: '물고기', v_river: '물길', v_vein: '광맥', v_owner: '땅 소유', v_plots: '부지 경계',
  o_draw: '4점 그리기', o_quick: '빠른 그리기', o_follow: '곡선 길 맞춤', o_split: '자동 분할', o_width: '폭', o_square: '직각 맞춤', o_lay: '놓기', o_stop: '그만두기', d_job: '일', d_class: '신분', d_keys: '조작법', d_research: '발전표', d_news: '소식' };
const miss = Object.keys(ICONS).filter((k) => !N[k]); if (miss.length) console.log('이름 없는 그림:', miss.join(' '));
const keys = Object.keys(ICONS), cut = (a, b) => keys.slice(keys.indexOf(a), b ? keys.indexOf(b) : undefined);
const cell = (k) => `<div class="c"><div class="p">${icon(k, 'big')}${icon(k, 'small')}</div>${N[k]}</div>`;
const sec = (t, ks) => `<section><h2>${t}</h2><div class="g">${ks.map(cell).join('')}</div></section>`;
const cards = fs.existsSync(CARDS) ? fs.readdirSync(CARDS).filter((x) => x.endsWith('.webp')) : [], names = JSON.parse(process.env.CARD_NAMES ?? '{}');
const html = `<style>body{margin:0;padding:24px 30px;width:1860px;background:#efe7d3;color:#2f2a24;font:13px "Noto Serif KR","Nanum Myeongjo",serif}h1{margin:0 0 4px;font-size:25px}h2{margin:13px 0 5px;font-size:16px;color:#8e2f25;border-bottom:1px solid #c9b995}
.g{display:flex;flex-wrap:wrap;gap:5px 8px}.c{width:108px;text-align:center}.p{display:flex;align-items:flex-end;justify-content:center;gap:7px;height:56px}.big{width:52px}.small{width:24px}.s{width:150px;text-align:center}.s svg{width:120px}.k{width:138px;text-align:center}.k img{width:132px;height:99px;object-fit:contain}.two{display:grid;grid-template-columns:1fr 1fr;gap:0 30px}</style>
<h1>아이콘 표</h1>큰 것은 52픽셀, 곁의 작은 것은 24픽셀로 줄인 모습입니다.
<div class="two"><section><h2>계절 (큰 원)</h2><div class="g">${['봄', '여름', '가을', '겨울'].map((n, i) => `<div class="s">${seasonArt(i)}<br>${n}</div>`).join('')}</div></section><div>${sec('아래 둥근 단추', cut('road', 'c_roads'))}${sec('배속', cut('pause', 'road'))}</div></div>
${sec('자원', ['wood', 'stone', 'clay', 'straw', 'food', 'tile', 'hide', 'coin', 'ore', 'know', 'people', 'water', 'rice', 'meat', 'fish', 'veg', 'egg', 'ore_copper', 'ore_iron', 'ore_gold'])}
${sec('갈래', cut('c_roads', 't_path'))}<div class="two">${sec('길·다리·나루', cut('t_path', 'p_commoner'))}${sec('지도에서 보기', cut('v_land', 'o_draw'))}</div>${sec('부지와 비탈', cut('p_commoner', 'f_mokchaek'))}${sec('성벽', cut('f_mokchaek', 'v_land'))}<div class="two">${sec('도구 선택지', cut('o_draw', 'd_job'))}${sec('사전', cut('d_job'))}</div>
${cards.length ? `<h2>건물 카드 (게임 모델을 찍은 사진)</h2><div class="g">${cards.map((x) => `<div class="k"><img src="data:image/webp;base64,${fs.readFileSync(path.join(CARDS, x)).toString('base64')}"><br>${names[x.slice(0, -5)] ?? x.slice(0, -5)}</div>`).join('')}</div>` : ''}`;
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
await p.setContent(html); await p.screenshot({ path: OUT, fullPage: true }); await b.close(); console.log(OUT, keys.length + '개');
