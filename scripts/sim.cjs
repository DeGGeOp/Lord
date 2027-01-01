// 통합 시험 (화면 없이 게임 규칙만 돌린다): 한 마을 · 같은 시드 같은 결과 · 팔도 10년 · 공성 · 저장 왕복 · 저장 칸 · 다리 장면 · AI의 다리 전쟁 · 고을을 오가는 다리
// 사용: node scripts/sim.cjs [--url <이미 띄운 주소>] [--part village|same|campaign|siege|save|slots|bridge|aiwar|travel|speed|same3k]
//       최적화 패치의 전후 비교: --part same3k [--only mid|late] [--write] (3,000틱 상태 지문을 tests/baseline/same3k.json과 맞춘다. 오래 걸려서 그냥 부르면 돌지 않는다)
const { spawn } = require('child_process');
const { serve, openGame, arg } = require('./lib/browser.cjs');
const PARTS = {
  // 최적화 전후 비교: 중반 마을과 후반 공성에서 시계 예산을 끄고 3,000틱 — 500틱마다의 상태 지문이 적어 둔 것과 같다
  async same3k(url, ok) {
    const fs = require('fs'), file = require('path').join(__dirname, '../tests/baseline/same3k.json');
    const only = arg('--only', null), list = only ? [only] : ['mid', 'late'], errors = [], got = {};
    await Promise.all(list.map(async (id) => {
      const g = await openGame(url, { region: 'honam', q: '&perf=scene' });
      await g.p.waitForFunction(() => window.perf);
      got[id] = await g.p.evaluate(async (id) => {
        const hash = (v) => { const s = JSON.stringify(v); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
        const out = [perf.build(id)];
        for (let k = 0; k < 6; k++) {
          for (let i = 0; i < 10; i++) { game.advance(5); await new Promise((r) => setTimeout(r, 0)); }
          const d = JSON.parse(JSON.stringify(serialize(state))), { units, buildings, plots, households } = d;
          for (const q of ['units', 'buildings', 'plots', 'households', 'savedAt', 'date', 'cam', 'game']) delete d[q];
          out.push(`사람 ${hash(units)} 건물 ${hash(buildings)} 부지 ${hash(plots)} 가구 ${hash(households)} 나머지 ${hash(d)} 난수 ${hash(simRngState())}`);
        }
        return out;
      }, id);
      errors.push(...g.errors); await g.close();
    }));
    const was = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    if (process.argv.includes('--write')) { fs.writeFileSync(file, `${JSON.stringify({ ...was, ...got }, null, 1)}\n`); console.log('    지문을 새로 적음'); }
    else for (const id of list) {
      const at = got[id].findIndex((v, i) => v !== was[id]?.[i]);
      if (at >= 0) console.log(`    ${at * 500}틱: ${was[id]?.[at]}\n       지금: ${got[id][at]}`);
      ok(at < 0, `${id}: 3,000틱 뒤까지 적어 둔 것과 같음`);
    }
    return { errors, close() {} };
  },
  // 배속: 화면 한 장에 틱을 하나씩(정배속쯤) 돌리든 넷씩(8배속이 밀릴 때) 돌리든 끝 상태가 같다
  async speed(url, ok) {
    const errors = [], run = async (k) => {
      const g = await openGame(url, { region: 'honam', q: '&perf=scene' }); await g.p.waitForFunction(() => window.perf);
      const r = await g.p.evaluate(async (k) => {
        const hash = (v) => { const s = JSON.stringify(v); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
        perf.build('mid'); const out = {}, days = () => JSON.parse(JSON.stringify(serialize(state)));
        for (let i = 1; i <= 1200; i++) { game.liveStep(); if (i % k === 0) game.drawFrame(1 / 60); if (i % 100 === 0) await new Promise((r) => setTimeout(r, 0)); if (i % 400 === 0) { const d = days(); for (const q of ['savedAt', 'cam', 'game']) delete d[q]; for (const [n, v] of Object.entries(d)) out[`${i} ${n}`] = hash(v); out[`${i} 난수`] = hash(simRngState()); } }
        return out;
      }, k); errors.push(...g.errors); await g.close(); return r;
    };
    const [a, b] = await Promise.all([run(1), run(4)]), bad = Object.keys(a).filter((k) => a[k] !== b[k]);
    ok(!bad.length, `한 장에 틱 1번 · 4번 → 1,200틱 뒤 같은 상태${bad.length ? `: ${bad.slice(0, 12).join(', ')}` : ''}`);
    return { errors, close() {} };
  },
  // 마을 하나를 처음부터: 막히거나 장부가 어긋나거나 사람이 끼이지 않는다
  async village(url, ok) {
    const g = await openGame(url), days = Number(arg('--days', 14));
    const s = await g.p.evaluate(async (days) => { village.start({ threats: false }); await village.step(days); return { ...village.status(), log: village.log, cal: campaignCalibrate() }; }, days);
    console.log('   ', JSON.stringify({ ...s, log: undefined, cal: undefined }));
    // 같은 마을을 사람 단위로 센 하루 생산과 간추린 셈의 하루 생산
    for (const r of s.cal.rows) console.log(`    ${r.res}: 사람 단위 ${r.real} · 간추림 ${r.abstract}`);
    ok(s.cal.rows.length > 0 && s.cal.rows.every((x) => Number.isFinite(x.real) && Number.isFinite(x.abstract)), '사람 단위 셈과 간추린 셈을 나란히 냄');
    ok(s.houses >= 2, `${days}일 안에 초가집 ${s.houses}채`);
    ok(s.people >= 15, `사람이 줄지 않음 (${s.people}명)`);
    ok(s.ledger === 0, `자원 장부 어긋남 ${s.ledger}`);
    ok(s.inside === 0, `건물에 끼인 사람 ${s.inside}`);
    if (s.houses < 2) console.log(s.log.join('\n'));
    return g;
  },
  async same(url, ok) {
    const run = async () => { const g = await openGame(url), h = await g.p.evaluate(async () => { village.start(); await village.step(2.5); return village.hash(); }); await g.close(); return [h, g.errors]; };
    const [a, b] = await Promise.all([run(), run()]);
    ok(a[0] === b[0], `같은 시드·같은 입력 → 같은 결과 (${a[0]} · ${b[0]})`);
    return { errors: [...a[1], ...b[1]], close() {} };
  },
  async campaign(url, ok) {
    const g = await openGame(url);
    const r = await g.p.evaluate(() => { const r = campaignTest(10), q = campaignTest(3, 77), q2 = campaignTest(3, 77); const f = (x) => JSON.stringify(x.rows.map((y) => y.factions)); return { ms: r.msPerDay, last: r.rows.at(-1), fallen: r.fallen, same: f(q) === f(q2) }; });
    ok(r.ms < 20, `팔도 하루 셈 ${r.ms.toFixed(2)}ms (20 아래 — 다른 시험과 나란히 돌 때의 넉넉한 한도)`);
    const live = r.last.factions.filter((f) => f.regions > 0);
    ok(live.every((f) => f.pop > 40 && Number.isFinite(f.food) && f.tech > 0), `10년 뒤 살아 있는 세력 ${live.length} 모두 자람 (무너짐: ${r.fallen.join('·') || '없음'})`);
    ok(r.same, '같은 시드의 팔도는 같은 결과');
    return g;
  },
  // 세 성을 저마다 친다: 끝이 나고 뚫림이 없다
  async siege(url, ok) {
    const g = await openGame(url, { region: 'honam' });
    const r = await g.p.evaluate(async () => {
      state.time = Math.floor(state.time) + 0.3; state.threats = { bandits: false, waegu: false };
      const T = siegeTest(), kinds = { mokchaek: ['bije'], toseong: ['bije', 'unje'], seokseong: ['unje', 'dangcha'] };
      const c = T.map((t) => siegeAttack(t, kinds[t.type])), strong = () => state.units.filter((u) => u.role === 'warrior' && !u.fallen).length, n0 = strong();
      let sec = 0; for (; sec < 400; sec += 10) { game.advance(10); await new Promise((r) => setTimeout(r, 0)); if (c.every((id) => !siege.camp(id))) break; }
      return { towns: T.length, camps: c.filter((x) => x != null).length, n0, n1: strong(), clip: clipLog.length, sec, open: c.filter((id) => siege.camp(id)).length, bad: state.units.filter((u) => !Number.isFinite(u.x + u.z)).length };
    });
    console.log('   ', JSON.stringify(r));
    ok(r.towns === 3 && r.camps === 3, '목책·토성·석축 읍성에 저마다 진을 침');
    ok(r.n1 < r.n0, `싸움이 벌어짐 (${r.n0} → ${r.n1}명)`);
    ok(r.clip === 0 && r.bad === 0, `무기가 성벽을 뚫은 자리 ${r.clip} · 이상한 자리 ${r.bad}`);
    return g;
  },
  // 저장 왕복: 여러 순간에 저장 → 불러오기 → 다시 저장한 것이 같다.
  // 다시 고르는 순간 동작(걷는 길·자세·맡은 자리)만 빼고 모두 본다 — 목록은 MOMENT
  async save(url, ok) {
    const g = await openGame(url, { region: 'honam' });
    const r = await g.p.evaluate(async () => {
      const MOMENT = /^\.units\.#\.(state|action|act|posture|inside|rest|align|duty|spot|hold|hit|timer|target|task|seatH|run|weapon|fortAct|engine|climb|rot|ownFarm|speed|water|aux)\b|^\.squads\.#\.rout|^\.siege\.engines\.#\.(crew|state)|^\.nextUnitId$|^\.campaign\.regions\.\w+\.(res|pop|garrison|labor|buildings|made)/;
      const out = [], copy = (v) => JSON.parse(JSON.stringify(v));
      // 없음·0·거짓·빈 묶음은 같은 뜻
      const nil = (v) => v == null || v === 0 || v === false || (typeof v === 'object' && Object.values(v).every(nil));
      const diff = (a, b, path = '', o = {}) => {
        if (nil(a) && nil(b)) return o;
        if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') { if (a !== b && !(typeof a === 'number' && Math.abs(a - b) < 1e-6) && !MOMENT.test(path)) (o[path] ??= []).push(`${JSON.stringify(a)}→${JSON.stringify(b)}`.slice(0, 90)); return o; }
        for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], `${path}.${/^\d+$/.test(k) ? '#' : k}`, o); return o;
      };
      const one = (name) => { const A = copy(serialize(state)), n = [state.units.filter((u) => u.carry).length, state.squads.length]; const why = loadGame(copy(A)), d = why ? { 불러오기: [why] } : diff(A, copy(serialize(state))); const k = Object.keys(d); out.push({ name: `${name} (짐 ${n[0]} · 부대 ${n[1]})`, n: k.length, d: k.slice(0, 8).map((x) => `${x} ${d[x].length}곳 ${d[x][0]}`) }); };
      village.start({ threats: false }); one('시작');
      await village.step(0.35); one('건설·운반 중'); await village.step(1.2); one('마을 이틀째');
      camp().raiseArmy('yeongnam', 'yeongnam', { podol: 12 }, 40, 'attack', 'honam'); simStep(0.1); one('군대 이동 중');
      state.threats = { bandits: true, waegu: false }; const T = siegeTest(['mokchaek', 'toseong'], 'honam'); T.forEach((t) => siegeAttack(t, ['bije'], { def: 'honam' }));
      state.time = exams.next() + 0.35; simStep(0.03); one('잡과 날');
      for (let i = 0; i < 4; i++) { simStep(20 / 720); one(`공성 ${(i + 1) * 20}초 무기 ${state.siege.engines.map((e) => e.state).join('·')}`); await new Promise((r) => setTimeout(r, 0)); }
      const before = village.status(); simStep(0.1); const after = village.status();
      return { out, before, after, bad: state.units.filter((u) => !Number.isFinite(u.x + u.z)).length };
    });
    for (const o of r.out) ok(o.n === 0, `왕복 — ${o.name}${o.n ? `: 다른 곳 ${o.n}\n      ${o.d.join('\n      ')}` : ''}`);
    ok(r.bad === 0, '불러온 뒤에도 이어서 흐름');
    return g;
  },
  // 저장 칸: 쓰기 · 용량 부족 · 자동 저장 · 파일 · 깨진 저장 · 다시 세워 불러오기
  async slots(url, ok) {
    const g = await openGame(url), { p } = g, text = () => p.evaluate(() => [...document.querySelectorAll('.dlg')].map((e) => e.textContent).join(' '));
    const r = await p.evaluate(async () => {
      const o = {}; village.start({ threats: false }); await village.step(0.2);
      o.save = await saveToSlot('1'); const first = await readSlot('1');
      // 용량 부족: 셋째 쓰기에서 실패하게
      simStep(0.1); const put = IDBObjectStore.prototype.put; let n = 0;
      IDBObjectStore.prototype.put = function (...a) { if (++n === 2) throw new DOMException('가득', 'QuotaExceededError'); return put.apply(this, a); };
      o.quota = await saveToSlot('1'); IDBObjectStore.prototype.put = put;
      o.kept = (await readSlot('1')).time === first.time && listSlots().find((s) => s.slot === '1').savedAt === first.savedAt;
      // 파일로 내보냈다가 다른 칸에
      const f = await exportSlot('1'); o.name = f.name; o.kb = Math.round(f.blob.size / 1024);
      o.imp = await importFile(f.blob, '2'); const b = await readSlot('2'); delete first.savedAt; delete b.savedAt; o.same = JSON.stringify(first) === JSON.stringify(b);
      o.junk = await importFile(new Blob(['안녕']), '2'); o.cut = await importFile(f.blob.slice(0, f.blob.size / 2), '2');
      o.newer = saveProblem({ ...first, version: 9999 }); o.broken = saveProblem({ ...first, units: [{ id: 1 }] }); o.fine = saveProblem(first);
      // 자동 저장 네 번 → 칸 셋을 돌아가며
      game.speed = 1; for (let i = 0; i < 4; i++) { autoSave.season = -1; autoSave.tick(); while (autoSave.busy) await new Promise((r) => setTimeout(r, 20)); }
      game.speed = 0; o.auto = listSlots().filter((s) => s.slot[0] === 'a').length; o.hash = first.buildings.length + '/' + first.units.length + '/' + first.time;
      return o;
    });
    console.log('   ', JSON.stringify(r));
    ok(r.save === null && r.quota?.includes('저장 공간이 모자랍니다') && r.kept, '용량이 모자라면 알리고 예전 저장은 그대로');
    ok(r.imp === null && r.same, '내보낸 파일을 가져오면 같은 저장'); ok(!!r.junk && !!r.cut && !!r.newer && !!r.broken && r.fine === null, '이상한 파일·깨진 저장·더 새 버전은 까닭을 알림');
    ok(r.auto === 3, '자동 저장은 칸 셋을 돌아가며');
    // 칸에서 불러오기 (페이지를 다시 세운다)
    await Promise.all([p.waitForEvent('load'), p.evaluate(() => void bootSlot('1'))]);
    await p.waitForFunction(() => window.state && window.game && !document.querySelector('.loading:not(.gone)'));
    ok((await p.evaluate(() => state.buildings.length + '/' + state.units.length)) === r.hash.split('/').slice(0, 2).join('/'), '칸에서 불러온 마을이 저장한 마을과 같음');
    // 겉은 멀쩡하지만 속이 깨진 저장: 로비로 돌아와 알린다
    await p.evaluate(async () => { const d = await readSlot('1'); d.buildings[0].defId = undefined; d.buildings[0] = { ...d.buildings[0], defId: 'choga_house', x: 0, z: 0, stageIndex: 'x', variantId: 7 }; d.households = [{ id: 1, members: [1], plot: 1, couples: null, surname: null }]; d.roads = { nodes: 5 }; const f = { format: 'sangryang-save', version: 29, data: d, snaps: {} }; await importFile(new Blob([JSON.stringify(f)]), '3'); });
    g.errors.length = 0;
    await Promise.all([p.waitForEvent('load'), p.evaluate(() => void bootSlot('3'))]);
    await p.waitForSelector('.lobby .lobby-item', { timeout: 120000 }); await p.waitForSelector('.dlg');
    const t = await text(); ok(t.includes('문제가 생겨 로비로'), `깨진 저장 → 로비에서 알림 (${t.slice(0, 90)})`);
    g.errors.length = 0; return g;
  },
  // 장면 '다리 테스트': 개울·작은 강·큰 강의 다리와 나루를 사람·수레·병사가 오간다. 그 뒤 모양 검사, 배가 떠 있는 채로 저장 왕복
  async bridge(url, ok) {
    const g = await openGame(url, { region: 'honam' });
    const r = await g.p.evaluate(async () => {
      const a = bridgeSceneTest(), t = await integrity.bridges(), copy = (v) => JSON.parse(JSON.stringify(v)), runs = (d) => d.buildings.filter((b) => b.ferry).map((b) => b.ferry.run);
      // 사람을 태우고 건너는 순간에 저장
      let A; for (let i = 0; i < 1200; i++) { game.advance(0.5); A = copy(serialize(state)); if (runs(A).some((q) => q.side === null && q.riders.length > 1) && runs(A).some((q) => q.queue[0].length + q.queue[1].length)) break; }
      const why = loadGame(copy(A)), B = copy(serialize(state)), afloat = state.units.filter((u) => ferries.aboard(u.id)).length;
      return { a, total: t.total, n: t.rows.length, where: t.where.slice(0, 8), why, same: JSON.stringify(runs(A)) === JSON.stringify(runs(B)), riders: runs(A).reduce((n, q) => n + q.riders.length, 0), afloat, br: JSON.stringify(A.bridges) === JSON.stringify(B.bridges) };
    });
    for (const s of r.a.sites) console.log(`    ${s.이름} ${s.폭} · 사람 ${s.사람} 수레 ${s.수레} 병사 ${s.병사} 줄 ${s.줄}`);
    ok(r.a.miss.length === 0 && r.a.sites.length === 12, `다리 열 곳과 나루 두 곳을 놓음 ${r.a.miss.join(', ')}`);
    ok(r.a.bad.length === 0, `수레는 못 건너는 다리를 피하고, 좁은 다리에서 기다리고, 나루에 줄을 선다 ${r.a.bad.join(' | ')}`);
    ok(r.total === 0, `다리 ${r.n}곳 모양 어긋남 ${r.total} ${r.where.join(' / ')}`);
    ok(!r.why && r.same && r.riders > 1 && r.afloat === r.riders && r.br, `강 가운데서 저장해도 배와 탄 사람 ${r.afloat}/${r.riders}, 줄, 다리가 그대로`);
    return g;
  },
  // AI끼리 일곱 해: 방어하는 쪽은 길목의 다리를 끊고 막아서고, 치는 쪽은 임시 다리를 놓는다
  async aiwar(url, ok) {
    const g = await openGame(url, { den: 70 }), r = await g.p.evaluate(() => { const t = campaignTest(7, 11); return { news: t.bridges, temps: t.temps, ms: t.msPerDay, kinds: [...new Set(t.c.cross.map((q) => q.kind))] }; });
    const has = (re) => r.news.filter((n) => re.test(n)).length, cut = has(/끊었습니다|태웠습니다/), guard = has(/지키러/), built = has(/놓았습니다/);
    r.news.filter((n) => /끊었|태웠|지키러/.test(n)).forEach((n) => console.log(`    ${n}`));
    ok(built >= 10, `AI가 놓은 다리와 나루 ${built} (${r.kinds.join(', ')})`); ok(cut > 0, `길목의 다리를 끊음 ${cut}`); ok(guard > 0, `건널목에 부대를 보냄 ${guard}`); ok(r.temps > 0, `임시 다리를 놓음 ${r.temps}`);
    return g;
  },
  // 내 고을에 다리를 놓고 적 고을을 치러 갔다가 돌아온다: 양쪽 다리가 팔도 셈과 이어진다
  async travel(url, ok) {
    const g = await openGame(url), p = g.p, to = 'hoseo';
    const go = async (id, army) => {
      await Promise.all([p.waitForEvent('load'), p.evaluate(([id, army]) => { const cp = camp(), a = army ? cp.raiseArmy(cp.c.player, cp.c.active, { podol: 14 }, 200, 'attack', id) : undefined; void switchRegion(id, a); }, [id, army])]);
      await p.waitForFunction(() => window.state && window.camp?.() && !document.querySelector('.loading:not(.gone)')); await p.evaluate(() => { game.speed = 0; game.running = false; renderer.render = () => {}; });
    };
    const live = () => p.evaluate(() => ({ at: state.region, bridges: bridges.list.map((b) => [b.kind, b.faction ?? '', b.down?.why ?? '', +bridges.ratio(b).toFixed(2)].join()), ferries: ferries.list().map((b) => [b.defId, b.faction ?? '', b.status].join()) }));
    const mine = await p.evaluate((to) => {
      const T = campaignTest(6, 4242).c, c = camp().c, keep = ['buildings', 'res', 'pop', 'garrison', 'wall', 'far'];
      for (const id of Object.keys(c.regions)) if (id !== c.active) for (const k of keep) c.regions[id][k] = T.regions[id][k];
      c.cross = T.cross.filter((q) => q.region !== c.active); c.nextCrossId = T.nextCrossId; for (const q of c.cross) q.owner = c.regions[q.region].owner;
      const L = layBridge('namu', { wet: [5, 36] }); bridges.hurt(L.id, 0.4);
      return { namu: bridges.get(L.id).kind, there: c.cross.filter((q) => q.region === to).map((q) => q.kind) };
    }, to);
    await go(to, true); const a = await live();
    ok(a.at === to && a.bridges.length + a.ferries.length > 0 && a.bridges.every((b) => b.includes(`,${to},`)) && a.ferries.every((f) => f.includes(`,${to},complete`)), `적 고을의 다리가 실제 지도에 섬 (${[...a.bridges, ...a.ferries].join(' / ')} ← ${mine.there.join()})`);
    await p.evaluate(() => { const c = camp().c, q = c.cross.find((q) => q.region === 'gyeonggi'); q.hp = 0.33; });
    await go('gyeonggi'); const b = await live();
    ok(b.at === 'gyeonggi' && b.bridges.join('/') === 'namu,,,0.33', `돌아오면 내 다리가 그동안 낡은 만큼 (${b.bridges.join('/')})`);
    // 34판 앞의 저장은 고을 터가 강을 메운 예전 땅으로 다시 열린다
    const dry = () => p.evaluate(() => { const t = world.t; let n = 0; for (const q of t.p.pads) for (let u = -120; u <= 120; u += 6) for (let v = -120; v <= 120; v += 6) { const r = t.river(q.x + u, q.z + v); if (r.edge < -2 && t.heightAt(q.x + u, q.z + v) > r.y) n++; } return { n, fill: state.padFill, houses: state.buildings.length }; }), now = await dry();
    await Promise.all([p.waitForEvent('load'), p.evaluate(() => { const d = JSON.parse(JSON.stringify(serialize(state))); d.version = 33; loadGame(d); })]);
    await p.waitForFunction(() => window.state && window.game && !document.querySelector('.loading:not(.gone)')); const old = await dry();
    ok(now.n === 0 && !now.fill && old.n > 0 && old.fill && old.houses === now.houses, `터에 메워진 강: 새 판 ${now.n}곳, 33판 저장 ${old.n}곳 (예전 땅 그대로)`);
    return g;
  },
};
(async () => {
  const part = arg('--part', null);
  if (!part) {
    const sv = await serve(), t = Date.now(); let bad = 0;
    // 한 번에 셋씩 (컴퓨터가 버겁지 않게)
    const list = Object.keys(PARTS).filter((k) => k !== 'same3k'), one = async () => { while (list.length) { const k = list.shift(); await new Promise((done) => { const c = spawn(process.execPath, [__filename, '--url', sv.url, '--part', k]); let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d)); c.on('close', (e) => { process.stdout.write(o); if (e) bad++; done(); }); }); } };
    await Promise.all([one(), one(), one()]);
    sv.stop(); console.log(`통합 시험 ${bad ? `실패 ${bad}` : '모두 통과'} · ${Math.round((Date.now() - t) / 1000)}초`); process.exit(bad ? 1 : 0);
  }
  const fails = [], ok = (c, m) => { console.log(`${c ? '  통과' : '  실패'} · ${m}`); if (!c) fails.push(m); }, t = Date.now();
  console.log(`[${part}]`);
  const g = await PARTS[part](arg('--url'), ok);
  ok(g.errors.length === 0, `페이지 오류 ${g.errors.length} ${g.errors.slice(0, 2).join(' / ')}`);
  await g.close(); console.log(`  ${Math.round((Date.now() - t) / 1000)}초`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('  실패 ·', e.message.slice(0, 600)); process.exit(1); });
