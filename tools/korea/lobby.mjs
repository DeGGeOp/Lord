// 로비 전용 가벼운 지형: 게임의 한반도 자료(src/korea/data)를 줄여 src/lobby/data/lobby.bin 하나로 묶는다.
// 사용: node tools/korea/lobby.mjs   (korea.bin·korea.json을 다시 만들었으면 이것도 다시)
// 담는 것: 높이(8m 단위) · 바닷가까지 거리 · 지역 번호 + 큰 강 · 지역 경계 · 지역 한가운데
import fs from 'node:fs';
import zlib from 'node:zlib';
const CELL = 1.2, SHARP = 0.55, RIVER = 900;   // 칸(km) · 도로 세우는 세기 · 그릴 강의 유역 넓이(km2)
const dir = new URL('../../src/', import.meta.url);
const v = JSON.parse(fs.readFileSync(new URL('korea/data/korea.json', dir))), b = zlib.gunzipSync(fs.readFileSync(new URL('korea/data/korea.bin', dir)));
const { w, h } = v, n = w * h, H = new Float32Array(n), S = new Float32Array(n), R = b.subarray(n * 3, n * 4);
for (let j = 0; j < h; j++) { let a = 0; for (let i = 0; i < w; i++) { const k = j * w + i; a = ((a + (b[k] | (b[n + k] << 8))) << 16) >> 16; H[k] = Math.max(0, a * 2); const s = ((b[n * 2 + k] << 24) >> 24) / 127; S[k] = Math.sign(s) * s * s * 30; } }
const W = Math.floor(w / CELL), D = Math.floor(h / CELL), m = W * D, out = Buffer.alloc(m * 4);
const lerp = (a, u, t) => { const i = Math.min(w - 2, Math.max(0, Math.floor(u))), j = Math.min(h - 2, Math.max(0, Math.floor(t))), x = u - i, y = t - j, k = j * w + i; return (a[k] * (1 - x) + a[k + 1] * x) * (1 - y) + (a[k + w] * (1 - x) + a[k + w + 1] * x) * y; };
for (let j = 0; j < D; j++) {
  let last = 0;
  for (let i = 0; i < W; i++) {
    const u = (i + 0.5) * CELL - 0.5, t = (j + 0.5) * CELL - 0.5, k = j * W + i, c = lerp(H, u, t); let ring = 0;
    // 줄이며 뭉개진 만큼 봉우리와 골을 도로 세운다 (둘레 평균과의 차이를 더한다)
    for (const [x, y] of [[-1.6, 0], [1.6, 0], [0, -1.6], [0, 1.6], [-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) ring += lerp(H, u + x, t + y) / 8;
    const q = Math.max(0, Math.round((c + SHARP * (c - ring)) / 8)), d = (q - last) & 0xffff; last = q; out[k] = d & 255; out[m + k] = d >> 8;
    const s = lerp(S, u, t); out[m * 2 + k] = Math.round(Math.sign(s) * Math.sqrt(Math.min(1, Math.abs(s) / 30)) * 127) & 255;
    out[m * 3 + k] = R[Math.min(h - 1, Math.round(t)) * w + Math.min(w - 1, Math.round(u))];
  }
}
const head = Buffer.from(JSON.stringify({ w: W, h: D, cell: CELL, x0: v.x0 - 0.5, z0: v.z0 - 0.5, ids: v.ids, at: v.ids.map((id) => v.regions[id].c), rivers: v.rivers.filter((r) => r.a >= RIVER).map((r) => r.p), borders: v.borders.filter((q) => q.a).map((q) => q.p) }));
const len = Buffer.alloc(4); len.writeUInt32LE(head.length);
const f = zlib.gzipSync(Buffer.concat([len, head, out]), { level: 9 });
fs.writeFileSync(new URL('lobby/data/lobby.bin', dir), f);
console.log(`lobby.bin ${W}×${D} (${CELL}km) · ${(f.length / 1024).toFixed(0)}KB`);
