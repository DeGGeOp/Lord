import { otherEnd, ROUTES } from '../data/campaign';
import { DAY } from '../data/daynight';
import { ECONOMY } from '../data/economy';
import { KOREA } from '../data/koreaWorld';
import { REGIONS } from '../data/regions';
import { SETTLE_ZONES } from '../data/settlements';
import { REAL, type WorldSize } from '../data/worldSizes';
import { lonLat } from './KoreaTerrain';

/** 지역의 감영 자리 (실제 km) — 정착 지대의 seat는 지역 순서대로 하나씩 */
const seats = SETTLE_ZONES.filter((q) => q.seat).map((q) => lonLat(q.p.reduce((s, c) => s + c[0], 0) / q.p.length, q.p.reduce((s, c) => s + c[1], 0) / q.p.length));

export interface WorldInfo { ns: number; ew: number; land: number; region: number; walks: { id: string; name: string; days: number; sea: boolean }[] }
/** 지형을 만들지 않고 셈하는 크기 정보: 길이(km)·넓이(km²)·이웃 지역 가운데까지 걷는 날 */
export function worldInfo(size: WorldSize, region: string | null): WorldInfo {
  const k = 1 / size.den, a = REGIONS.findIndex((r) => r.id === region);
  const days = (b: number) => (Math.hypot(seats[a][0] - seats[b][0], seats[a][1] - seats[b][1]) * 1000 * k * KOREA.detour) / ECONOMY.walkSpeed / DAY.length;
  return {
    ns: KOREA.realLength * k, ew: REAL.width * k,
    land: Object.values(REAL.km2).reduce((s, v) => s + v, 0) * k * k,
    region: region ? REAL.km2[region] * k * k : 0,
    walks: a < 0 ? [] : ROUTES.filter((r) => r.a === region || r.b === region).map((r) => { const id = otherEnd(r, region!), b = REGIONS.findIndex((x) => x.id === id); return { id, name: REGIONS[b].name, days: days(b), sea: r.kind === 'sea' }; }),
  };
}
/** 게임 속 걷는 시간 글 */
export const walkText = (days: number) => (days < 1 ? `${Math.round(days * 24)}시간` : `${days.toFixed(1)}일`);
