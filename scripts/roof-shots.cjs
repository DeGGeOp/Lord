// 기와지붕 촬영 스크립트 (docs/reference/giwa_roof_audit.md 대조용)
//
// 사용:
//   npm run build && npx vite preview --port 4173 &
//   node scripts/roof-shots.cjs [--url http://localhost:4173/Lord/] [--out docs/reference/screens/before]
//                               [--views docs/reference/screens/views.json] [--only anchae_giyeok]
//
// 건물 갤러리(dev.onGallery)를 열고 기와 건물 11종을 같은 조명(시간 정지)·같은 거리로 찍는다.
// 각도: top(위) · front(정면) · side(박공·합각 쪽) · inner(안쪽 모서리 — 회첨, 일자형은 뒤 귀) · under(처마 밑에서 올려다봄)
// 각도는 건물 기준 좌표(몸채 중심, x가 몸채 길이 방향)로 정해 views.json에 적어 두고,
// --views로 같은 파일을 주면 예전 커밋에서도 같은 각도로 다시 찍는다 (layoutOf가 없는 예전 판에서도).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const URL = arg('--url', 'http://localhost:4173/Lord/');
const OUT = arg('--out', 'docs/reference/screens/before');
const VIEWS = arg('--views', null);
const ONLY = arg('--only', null);
fs.mkdirSync(OUT, { recursive: true });

const TILE = [
  ['anchae', 'ilja'], ['anchae', 'giyeok'], ['anchae', 'digeut'], ['anchae', 'giyeok_barn'],
  ['sarangchae', 'ilja3'], ['sarangchae', 'numaru4'], ['sarangchae', 'giyeok'], ['sarangchae', 'gate'],
  ['granary', undefined], ['storehouse', undefined], ['gwana', undefined],
];

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 800, height: 560 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${URL}?region=gyeonggi&seed=777`);
  await p.waitForFunction(() => window.state && window.game && window.dev && !document.querySelector('.loading'), null, { timeout: 180000 });
  await p.evaluate(() => {
    dev.onGallery();
    const ui = document.getElementById('ui'); if (ui) ui.style.display = 'none';
    game.speed = 0;
  });
  await p.waitForTimeout(2500);

  // 건물 기준 각도 정하기 (현재 판: layoutOf로 몸채 크기를 읽는다)
  let views = VIEWS ? JSON.parse(fs.readFileSync(VIEWS, 'utf8')) : null;
  if (!views) {
    views = await p.evaluate((TILE) => {
      const out = {};
      for (const [id, v] of TILE) {
        const l = window.layoutOf ? window.layoutOf(id, v) : null;
        if (!l) continue;
        const m = l.masses[0].rect;
        const cx = (m.x0 + m.x1) / 2, cz = (m.z0 + m.z1) / 2;
        const hx = (m.x1 - m.x0) / 2, hz = (m.z1 - m.z0) / 2;
        const oh = l.spec.overhang ?? 1.3;
        const ph = (l.spec.pillarHeight ?? 2.8) + (l.spec.foundation?.height ?? 0.5);
        // 안쪽 모서리: 날개(두 번째 덩어리)가 몸채와 만나는 오목한 귀 (없으면 뒤 귀)
        let inner = { lx: cx + hx * 0.6, lz: cz - hz, yaw: Math.PI + 0.6, pitch: 0.7, dist: 18 };
        if (l.masses.length > 1) {
          const w = l.masses[1].rect;
          const ix = Math.abs(w.x0 - m.x1) < Math.abs(w.x1 - m.x0) && w.x0 > cx ? w.x0 : (w.x1 < cx ? w.x1 : w.x0);
          const iz = w.z1 > m.z1 ? m.z1 : m.z0;
          const side = ix > cx ? -1 : 1;
          inner = { lx: ix, lz: iz, yaw: (iz > cz ? 0 : Math.PI) + side * 0.35 * (iz > cz ? 1 : -1), pitch: 0.85, dist: 19 };
        }
        out[`${id}_${v ?? 'base'}`] = {
          center: { lx: cx, lz: cz },
          top: { lx: cx, lz: cz, yaw: 0.6, pitch: 1.3, dist: 32 },
          front: { lx: cx, lz: cz, yaw: 0, pitch: 0.38, dist: 24 },
          side: { lx: m.x0 + 1, lz: cz, yaw: -Math.PI / 2 + 0.4, pitch: 0.35, dist: 20 },
          inner,
          // 처마 밑: 앞 왼쪽 귀 아래 땅 가까이에서 귀 쪽을 올려다본다
          under: {
            eye: { lx: m.x0 + 3.0, ly: 0.9, lz: m.z1 + oh + 3.2 },
            at: { lx: m.x0 - oh * 0.4, ly: ph + 0.7, lz: m.z1 + oh * 0.5 },
          },
        };
      }
      return out;
    }, TILE);
  }
  fs.writeFileSync(path.join(OUT, 'views.json'), JSON.stringify(views, null, 1));

  const shots = [];
  for (const [id, v] of TILE) {
    const key = `${id}_${v ?? 'base'}`;
    if (ONLY && !key.includes(ONLY)) continue;
    const spec = views[key];
    const t = await p.evaluate(({ id, v }) => {
      const b = state.buildings.find((q) => q.defId === id && (!v || q.variantId === v));
      // 다른 건물은 숨긴다 (갤러리는 3m 간격으로 늘어서 있어 옆·안쪽 각도를 가린다)
      const vis = window.buildings && window.buildings.visuals;
      if (vis && b) for (const [uid, bv] of vis) if (bv.group) bv.group.visible = uid === b.uid;
      return b ? { x: b.x, z: b.z, rot: b.rot, y: terrain.heightAt(b.x, b.z) } : null;
    }, { id, v });
    if (!t || !spec) { console.log('없음', key); continue; }
    for (const vn of ['top', 'front', 'side', 'inner', 'under']) {
      const s = spec[vn];
      await p.evaluate(({ t, s, vn }) => {
        const c = Math.cos(t.rot), sn = Math.sin(t.rot);
        const W = (lx, lz) => [t.x + lx * c + lz * sn, t.z - lx * sn + lz * c];
        if (!cam.__upd) cam.__upd = cam.update.bind(cam);
        if (vn === 'under') {
          cam.update = () => {};
          const [ex, ez] = W(s.eye.lx, s.eye.lz), [ax, az] = W(s.at.lx, s.at.lz);
          const by = (state.buildings.find((q) => Math.abs(q.x - t.x) < 0.01 && Math.abs(q.z - t.z) < 0.01)?.baseY) ?? t.y;
          cam.camera.position.set(ex, by + s.eye.ly, ez);
          cam.camera.lookAt(ax, by + s.at.ly, az);
        } else {
          cam.update = cam.__upd;
          const [x, z] = W(s.lx, s.lz);
          cam.lookAt(x, z);
          cam.setView({ distance: s.dist, pitch: s.pitch, yaw: t.rot + s.yaw }, true);
        }
      }, { t, s, vn });
      await p.waitForTimeout(vn === 'top' ? 1200 : 600);
      const f = `${key}_${vn}.jpg`;
      await p.screenshot({ path: path.join(OUT, f), type: 'jpeg', quality: 85 });
      shots.push(f);
    }
  }
  fs.writeFileSync(path.join(OUT, 'list.json'), JSON.stringify(shots));
  console.log('찍음', shots.length, '오류', errs.slice(0, 5));
  await b.close();
})();
