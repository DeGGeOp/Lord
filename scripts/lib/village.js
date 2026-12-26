// 브라우저 안에서 도는 자동 놀이꾼 (시험용). 사람이 하는 일만 한다: 자리 찾기 → 짓기 → 일꾼 배정 → 병사.
// window.village = { start(options), step(days), status() }
(() => {
  const V = (window.village = {});
  let plan = [], mine = [], done = new Set(), opt = {}, field = 0, day0 = 0;
  V.log = [];
  const D = () => +(state.time - day0).toFixed(2);
  const near = (x, z) => -Math.hypot(x, z);
  const say = (t) => V.log.push(`${D()} ${t}`);

  /** 가장 점수가 높은 자리에 짓는다 (게임 규칙이 허락하는 자리만) */
  V.place = (id, score = near, plotType, spread = 160) => {
    const def = Registry.building(id), v = def.variants?.length ? def.variants[0].id : 'base';
    let best = null;
    for (let x = -spread; x <= spread; x += 6) for (let z = -spread; z <= spread; z += 6) {
      if (terrain.isWater(x, z)) continue;
      const s = score(x, z);
      if (s == null || (best && s <= best.s)) continue;
      for (const rot of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        let fp = occupancy.footprint(def, v, 7, x, z, rot);
        if (id === 'fishing_hut') {
          if (rot) continue;
          const q = placer.riverRot(x, z, fp); if (q === null) continue;
          fp = occupancy.footprint(def, v, 7, x, z, q); if (!dockFor(fp, terrain).dock) continue;
        }
        const ev = occupancy.evaluate(fp); if (!ev.ok) continue;
        let auto = null;
        if (plotType) { auto = { shape: plots.autoShape(fp), type: plotType }; if (!plots.touchesRoad(auto.shape.poly) || !plots.evaluate(auto.shape.poly, plotType).ok) continue; }
        else { const f = plots.fit(fp); if (!f.ok) continue; if (f.auto) auto = { shape: f.auto, type: f.autoType ?? 'work' }; }
        best = { s, fp, ev, v, auto }; break;
      }
    }
    if (!best) { say(`${def.name} 자리 없음`); if (plotType) V.road(); return null; }
    const b = build(id, best.v, 7, best.fp, best.ev.baseY);
    if (best.auto) { b.plot = plots.create(best.auto.type, best.auto.shape, true).id; game.bus.emit('plots:changed', { id: b.plot }); }
    b.crew = 3; mine.push(b); say(`${def.name} 착공`);
    if (id === 'quarry') V.pit(b);
    return b;
  };

  /** 채석장 구덩이: 가까운 빈 평지 (나무·바위 없는 곳) */
  V.pit = (b) => {
    const fp = occupancy.footprintOf(b.uid), polys = [...fp.core, fp.clear];
    for (let r = 9; r < 40; r += 2) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, d = { x: b.x + Math.cos(a) * r, z: b.z + Math.sin(a) * r, rot: 0, w: 8, d: 6, stair: 0, rimY: 0 };
      const lx = b.x - d.x, lz = b.z - d.z; d.stair = Math.abs(lz) / d.d >= Math.abs(lx) / d.w ? (lz > 0 ? 0 : 1) : lx > 0 ? 2 : 3;
      if (pitTool.check(b.x, b.z, polys, d) || state.nodes.some((n) => Math.abs(n.x - d.x) < 6 && Math.abs(n.z - d.z) < 5)) continue;
      b.pit = pits.create(b.uid, d.x, d.z, d.rot, d.w, d.d, d.stair, d.rimY).uid; return;
    }
    say('구덩이 자리 없음');
  };

  /** 길이 모자라 자리가 없으면 있는 길에서 가지를 친다 */
  let roadDay = -9;
  V.road = () => {
    if (D() - roadDay < 1) return;
    roadDay = D();
    let best = null;
    for (const e of roadNet.roads.edges) for (const p of [e.pts[0], e.pts[Math.floor(e.pts.length / 2)], e.pts[e.pts.length - 1]]) {
      if (Math.hypot(p[0], p[1]) > 120) continue;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2, c = [[p[0], p[1]], [p[0] + Math.cos(a) * 28, p[1] + Math.sin(a) * 28], [p[0] + Math.cos(a) * 56, p[1] + Math.sin(a) * 56]];
        const [ex, ez] = c[2];
        const free = Math.min(60, ...roadNet.roads.edges.flatMap((q) => q.pts.map((v) => Math.hypot(v[0] - ex, v[1] - ez))));
        const s = free * 2 - Math.hypot(ex, ez);
        if ((best && s <= best.s) || free < 25 || !roadNet.plan(c, 'small').ok) continue;
        best = { s, c };
      }
    }
    if (best) { roadNet.commit(best.c, 'small'); say('길'); } else say('길 낼 자리 없음');
  };

  V.addField = (type = 'dryfield', w = 9) => {
    let best = null;
    for (let x = -150; x <= 150; x += 6) for (let z = -150; z <= 150; z += 6) {
      const d = Math.hypot(x, z); if (best && d >= best.d) continue;
      const s = plots.quadShape([[x - w, z - w], [x + w, z - w], [x + w, z + w], [x - w, z + w]], [], false, true);
      if (s.shape && plots.touchesRoad(s.shape.poly) && plots.evaluate(s.shape.poly, type).ok) best = { d, s: s.shape };
    }
    if (!best) { say('밭 자리 없음'); V.road(); return null; }
    const f = plots.create(type, best.s); f.farmers = 2; game.bus.emit('plots:changed', { id: f.id }); say(`밭 ${Math.round(f.area)}㎡`);
    return f;
  };

  const trees = (x, z) => { let n = 0; for (const t of state.nodes) if (t.kind === 'tree' && Math.abs(t.x - x) < 26 && Math.abs(t.z - z) < 26) n++; return n < 12 ? null : Math.min(n, 40) - Math.hypot(x, z) * 0.4; };
  const game_ = (x, z) => { const q = Math.min(...eco.zones.filter((e) => e.kind === 'land').map((e) => Math.hypot(e.cx - x, e.cz - z))); return q > 60 ? null : -Math.hypot(x, z) - q; };
  const rocks = (x, z) => { const q = Math.min(...state.nodes.filter((n) => n.kind === 'rock').map((n) => Math.hypot(n.x - x, n.z - z)), 999); return -Math.hypot(x, z) - (q < 999 ? q : 0); };
  const HOUSE = ['choga_house', near, 'commoner'];
  V.BASIC = () => [['lumber_camp', trees], HOUSE, ['hunting_lodge', game_], HOUSE, ['fishing_hut', near], ['well', near], ['quarry', rocks], HOUSE, ['granary', near], HOUSE, ['storehouse', near], HOUSE, HOUSE];

  /** 둘레 나무가 다한 벌목장마다 새 숲에 하나 더 · 사람이 늘면 밭도 */
  const grow = () => {
    const camps = state.buildings.filter((b) => b.defId === 'lumber_camp' && b.status === 'complete');
    const left = (b) => state.nodes.reduce((n, t) => n + (t.kind === 'tree' && (t.state ?? 'stand') === 'stand' && Math.hypot(t.x - b.x, t.z - b.z) < 30 ? 1 : 0), 0);
    if (camps.every((b) => left(b) < 4) && !plan.some((q) => q[0] === 'lumber_camp') && !mine.some((b) => b.defId === 'lumber_camp' && b.status !== 'complete')) plan.unshift(['lumber_camp', trees]);
    const people = state.units.filter((u) => u.household != null).length;
    if (state.plots.filter((p) => p.type === 'dryfield' || p.type === 'paddy').length < Math.min(12, Math.floor(people / 5))) V.addField();
    // 양식이 넉넉할 때만 집을 더 짓는다 (가을·겨울에는 겨울날 만큼). 모자라면 사냥막·낚시터를 늘린다
    const fd = advice.foodDays(), cold = eco.season() >= 2;
    // 쌓인 자재의 일꾼은 쉬게 하고 밭으로 보낸다 (조언대로)
    for (const [id, res] of [['lumber_camp', 'wood'], ['quarry', 'stone']]) for (const b of state.buildings) if (b.defId === id && b.status === 'complete') {
      const j = labor.jobForBuilding(b), n = stock.availableTotal(res); if (j) labor.setWant(j, n > 60 ? 0 : n < 30 ? Math.min(j.max, 2) : 1);
    }
    for (const f of state.plots) if (f.type === 'dryfield' || f.type === 'paddy') f.farmers = fd < 15 ? 3 : 2;
    const more = ['hunting_lodge', 'fishing_hut'].map((id) => [id, state.buildings.filter((b) => b.defId === id).length]).sort((a, b) => a[1] - b[1])[0];
    if (fd < 10 && !plan.length && people > more[1] * 20) plan.push([more[0], more[0] === 'fishing_hut' ? near : game_]);
    if (!plan.length && fd > (cold ? 20 : 6) && state.households.length >= state.buildings.filter((b) => b.defId === 'choga_house').length) plan.push(HOUSE);
  };
  let grown = 0; roadDay = -9;
  V.start = (o = {}) => {
    grown = 0;
    opt = o; game.speed = 0; day0 = state.time; mine = []; done = new Set(); field = 0; V.log = [];
    plan = o.plan ?? V.BASIC();
    if (o.threats === false) state.threats = { bandits: false, waegu: false };
    stock.ledger.checking = true; stock.ledger.warnings = 0; stock.rebase();
  };
  const manage = () => {
    for (const b of mine) if (b.status === 'complete' && !done.has(b.uid)) {
      done.add(b.uid); say(`${Registry.building(b.defId).name} 완공`);
      const j = labor.jobForBuilding(b); if (j && j.role !== 'build') labor.setWant(j, Math.min(j.max, 2));
    }
    mine = mine.filter((b) => state.building(b.uid));
    if (mine.filter((b) => b.status !== 'complete').length < 2 && plan.length) V.place(...plan.shift());
    if (field < (opt.fields ?? 2) && D() > 0.4) { field++; V.addField(); }
    if (D() - grown >= 1) { grown = D(); if (!opt.plan) grow(); }
    opt.each?.(D());
  };
  /** 게임 날 수만큼 (화면이 굳지 않게 조금씩 쉰다) */
  V.step = async (days) => { for (let t = 0; t < days - 1e-6; t += 0.05) { manage(); simStep(0.05); await new Promise((r) => setTimeout(r, 0)); } };
  V.status = () => {
    const r = {}; for (const k of ['rice', 'fish', 'meat', 'veg', 'wood', 'stone', 'clay', 'straw', 'tile']) r[k] = Math.round(stock.availableTotal(k));
    const H = state.households;
    return {
      day: D(), people: state.units.filter((u) => u.household != null).length, homes: H.length, houses: state.buildings.filter((b) => b.defId === 'choga_house' && b.status === 'complete').length,
      res: r, hunger: +Math.max(0, ...H.map((h) => h.hunger ?? 0)).toFixed(1), mood: +(H.reduce((a, h) => a + homes.satisfactionOf(h), 0) / Math.max(1, H.length)).toFixed(2),
      building: mine.filter((b) => b.status !== 'complete').length, ledger: stock.ledger.warnings, inside: colliders.insideWarnings, oldest: Math.round(Math.max(0, ...state.units.filter((u) => u.household != null).map((u) => u.age ?? 0))),
    };
  };
  /** 상태 지문: 같은 시드·같은 입력이면 같아야 한다 */
  V.hash = () => { const s = JSON.stringify([state.time, state.units.map((u) => [u.id, u.x, u.z, u.state, u.role]), state.buildings.map((b) => [b.uid, b.defId, b.status, b.store]), state.campaign?.factions, simRngState()]); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h; };
})();
