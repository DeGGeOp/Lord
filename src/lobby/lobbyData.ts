/** 로비 전용 지형 (tools/korea/lobby.mjs가 게임 자료를 줄여 만든 파일). 길이는 실제 km */
export interface LobbyLand {
  w: number; h: number; cell: number;
  /** 첫 칸의 왼쪽 위 모서리 */
  x0: number; z0: number;
  ids: string[];
  /** 지역 한가운데 */
  at: [number, number][];
  rivers: [number, number, number][][];
  borders: [number, number][][];
  /** 높이(km) · 바닷가까지 거리(km, 바다는 음수) · 지역 번호 */
  height: Float32Array; sdf: Float32Array; reg: Uint8Array;
}

export async function loadLobbyLand(): Promise<LobbyLand> {
  const r = await fetch(new URL('./data/lobby.bin', import.meta.url).href);
  if (!r.ok || !r.body) throw new Error(`로비 지형을 읽지 못함 (${r.status})`);
  return unpackLand(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
export function unpackLand(buf: ArrayBuffer): LobbyLand {
  const len = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as Omit<LobbyLand, 'height' | 'sdf' | 'reg'>;
  const { w, h } = head, n = w * h, b = new Uint8Array(buf, 4 + len), height = new Float32Array(n), sdf = new Float32Array(n);
  for (let j = 0; j < h; j++) {
    let a = 0;
    for (let i = 0; i < w; i++) {
      const k = j * w + i, s = ((b[n * 2 + k] << 24) >> 24) / 127;
      a = (a + (b[k] | (b[n + k] << 8))) & 0xffff; height[k] = a * 0.008; sdf[k] = Math.sign(s) * s * s * 30;
    }
  }
  return { ...head, height, sdf, reg: b.slice(n * 3, n * 4) };
}
