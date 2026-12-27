// 로비 정지 그림: 수묵화 로비의 첫 장면을 그대로 그려 src/lobby/stills에 둔다 (외부 그림 아님)
// 사용: npm run lobby:still   — 로비 배경의 모습(셰이더·카메라 첫 자리·지형)을 바꿨으면 다시 만든다. 낡으면 visual 시험의 lobby가 알린다
const fs = require('fs'), path = require('path');
const { serve, launch, ROOT } = require('./lib/browser.cjs');
(async () => {
  const srv = await serve(), b = await launch();
  try {
    await Promise.all(['day', 'dusk'].map(async (look) => {
      const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); await p.goto(`${srv.url}?ink=${look}&tier=high&t=0`, { waitUntil: 'commit' });
      await p.waitForFunction(() => window.lobbyInk?.ink, null, { timeout: 120000 });
      const url = await p.evaluate(() => lobbyInk.snap(0, 'image/webp', 0.8)), f = path.join(ROOT, 'src', 'lobby', 'stills', `${look}.webp`), data = Buffer.from(url.split(',')[1], 'base64');
      fs.writeFileSync(f, data); console.log(`${path.relative(ROOT, f)} ${(data.length / 1024).toFixed(0)}KB`);
    }));
  } finally { await b.close(); srv.stop(); }
})();
