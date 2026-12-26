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
    if (!best) { say(`${def.name} 자리 없음`); return null; }
    const b = build(id, best.v, 7, best.fp, best.ev.baseY);
    if (best.auto) { b.plot = plots.create(best.auto.type, best.auto.shape, true).id; game.bus.emit('plots:changed', { id: b.plot }); }
    b.crew = 3; mine.push(b); say(`${def.name} 착공`);
    return b;
  };

  V.addField = (type = 'dryfield', w = 9) => {
    let best = null;
    for (let x = -150; x <= 150; x += 6) for (let z = -150; z <= 150; z += 6) {
      const d = Math.hypot(x, z); if (best && d >= best.d) continue;
      const s = plots.quadShape([[x - w, z - w], [x + w, z - w], [x + w, z + w], [x - w, z + w]], [], false, true);
      if (s.shape && plots.touchesRoad(s.shape.poly) && plots.evaluate(s.shape.poly, type).ok) best = { d, s: s.shape };
    }
    if (!best) { say('밭 자리 없음'); return null; }
    const f = plots.create(type, best.s); f.farmers = 2; game.bus.emit('plots:changed', { id: f.id }); say(`밭 ${Math.round(f.area)}㎡`);
    return f;
  };

  const trees = (x, z) => { let n = 0; for (const t of state.nodes) if (t.kind === 'tree' && Math.abs(t.x - x) < 26 && Math.abs(t.z - z) < 26) n++; return n < 12 ? null : Math.min(n, 40) - Math.hypot(x, z) * 0.4; };
  const game_ = (x, z) => { const q = Math.min(...eco.zones.filter((e) => e.kind === 'land').map((e) => Math.hypot(e.cx - x, e.cz - z))); return q > 60 ? null : -Math.hypot(x, z) - q; };
  const HOUSE = ['choga_house', near, 'commoner'];
  V.BASIC = () => [['lumber_camp', trees], HOUSE, ['hunting_lodge', game_], HOUSE, ['fishing_hut', near], ['well', near], HOUSE, ['granary', near], HOUSE, ['storehouse', near], HOUSE, HOUSE];

  V.start = (o = {}) => {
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
