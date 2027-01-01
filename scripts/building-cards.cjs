// 건물 카드 그림: 게임의 건물 모델을 비스듬히 찍어 src/ui/cards에 둔다 (외부 그림 아님)
// 사용: npm run cards   — 건물을 새로 넣거나 모습을 바꿨으면 다시 만든다. 빠진 건물은 단위 시험(tests/icons)이 알린다
const fs = require('fs'), path = require('path');
const { serve, openGame, ROOT } = require('./lib/browser.cjs');
(async () => {
  const srv = await serve(), g = await openGame(srv.url, { draw: true }), dir = path.join(ROOT, 'src', 'ui', 'cards');
  try {
    const list = await g.p.evaluate(() => { game.running = false; return integrity.cards(); }); let sum = 0;
    fs.mkdirSync(dir, { recursive: true });
    for (const c of list) { const d = Buffer.from(c.url.split(',')[1], 'base64'); sum += d.length; fs.writeFileSync(path.join(dir, `${c.id}.webp`), d); }
    console.log(`건물 카드 ${list.length}장 · ${(sum / 1024).toFixed(0)}KB`, g.errors.slice(0, 3)); fs.writeFileSync(path.join(require('os').tmpdir(), 'cards.json'), JSON.stringify(Object.fromEntries(list.map((c) => [c.id, c.name]))));
  } finally { await g.close(); srv.stop(); }
})();
