# 조선 8도 + 제주 지도 모양 만들기: python3 scripts/korea_map.py ne_10m_admin_1_states_provinces.geojson src/data/koreaMap.ts
# 입력: Natural Earth 1:10m Admin 1 (퍼블릭 도메인) — github.com/nvkelso/natural-earth-vector/geojson/. 필요: shapely
import json, math, sys
from shapely.geometry import shape, MultiPolygon, Polygon
from shapely.ops import unary_union, polylabel
src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src))
G = {
 'gwanbuk': ['KP-09','KP-08','KP-10','KP-13'],
 'gwanseo': ['KP-03','KP-02','KP-04','KP-01'],
 'haeseo':  ['KP-06','KP-05'],
 'gwandong':['KR-42','KP-07'],
 'gyeonggi':['KR-41','KR-11','KR-28'],
 'hoseo':   ['KR-43','KR-44','KR-30','KR-50'],
 'honam':   ['KR-45','KR-46','KR-29'],
 'yeongnam':['KR-47','KR-48','KR-26','KR-27','KR-31'],
 'jeju':    ['KR-49'],
}
geo = {}
for f in d['features']:
  p = f['properties']
  if p.get('adm0_a3') in ('KOR','PRK'): geo[p['iso_3166_2']] = shape(f['geometry'])
LON0, LAT1 = 124.0, 43.05
K = 100.0
C = math.cos(math.radians(38))
def proj(lon, lat): return ((lon - LON0) * C * K, (LAT1 - lat) * K)
res = {}
allx=[]; ally=[]
for gid, codes in G.items():
  u = unary_union([geo[c] for c in codes]).buffer(0.004).buffer(-0.004)
  polys = list(u.geoms) if isinstance(u, MultiPolygon) else [u]
  polys.sort(key=lambda q: -q.area)
  keep = [q for i, q in enumerate(polys) if i == 0 or q.area > 0.0025]
  parts = []
  for q in keep:
    q = q.simplify(0.012 if q.area > 0.05 else 0.006, preserve_topology=True)
    ring = list(q.exterior.coords)
    pts = [proj(x, y) for x, y in ring]
    for x, y in pts: allx.append(x); ally.append(y)
    s = 'M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in pts[:-1]) + 'Z'
    parts.append(s)
  lab = polylabel(polys[0], 0.01)
  res[gid] = {'d': ''.join(parts), 'label': [round(v, 1) for v in proj(lab.x, lab.y)], 'islands': len(keep) - 1}
w, h = max(allx), max(ally)
lines = ['/**',
 ' * 조선 8도 + 제주 지도 모양 (지역 선택 화면). 만든 스크립트가 낸 파일 — 손으로 고치지 않는다.',
 ' * 출처: Natural Earth 1:10m Admin 1 – States, Provinces (퍼블릭 도메인, naturalearthdata.com)',
 ' * 남북 오늘날 도·광역시를 조선 8도로 묶어 합치고(경기=경기·서울·인천, 관동=강원 남북, 관북=함경 남북·양강·나선,',
 ' * 관서=평안 남북·자강·평양, 해서=황해 남북, 호서=충청 남북·대전·세종, 호남=전라 남북·광주, 영남=경상 남북·부산·대구·울산),',
 ' * 단순화(약 1km)·작은 섬 빼기 뒤 등장방형 투영(위도 38도 기준). 옛 도 경계와는 조금 다르다.',
 ' */',
 f'export const KOREA_VIEW = {{ w: {w:.0f}, h: {h:.0f} }};',
 'export const KOREA_SHAPES: Record<string, { d: string; label: [number, number] }> = {']
for gid, r in res.items():
  lines.append(f"  {gid}: {{ label: [{r['label'][0]}, {r['label'][1]}], d: '{r['d']}' }},")
lines.append('};')
open(out, 'w').write('\n'.join(lines) + '\n')
for gid, r in res.items(): print(gid, len(r['d']), r['islands'], r['label'])
print('view', w, h)
