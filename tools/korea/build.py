#!/usr/bin/env python3
"""한반도 지도 원본 → 작은 결과물.

  python3 tools/korea/build.py <원본 폴더> src/korea/data

원본 폴더 (저장소에 넣지 않는다. tools/korea/fetch.py 가 받는다):
  land.json   Natural Earth 1:10m land           (퍼블릭 도메인)
  adm1.json   Natural Earth 1:10m admin-1        (퍼블릭 도메인)
  rivers.json Natural Earth 1:10m rivers         (퍼블릭 도메인)
  tiles/9_x_y.png  Terrain Tiles z9 (한반도 둘레는 SRTM·GMTED2010·ETOPO1 — 모두 미국 정부 퍼블릭 도메인)
결과물:
  korea.bin.gz  1km 격자: 높이(m) · 해안까지 거리 · 지역 번호
  korea.json    국경 줄기, 강 줄기, 지역 넓이·가운데
좌표: 시뉴소이드 투영 km (가운데 동경 127.5도, 북위 38.05도). x = 동쪽, z = 남쪽. 넓이가 그대로 지켜진다.
"""
import gzip, heapq, json, math, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from shapely.geometry import shape, box, MultiPolygon, Polygon, Point
from shapely.ops import unary_union, linemerge

SRC, OUT = sys.argv[1], sys.argv[2]
LON0, LAT0, KM = 127.5, 38.05, 111.195
W, H = 860, 1230                 # km = 칸 수
X0, Z0 = -W / 2, -H / 2          # 격자 왼쪽 위
REG = {                          # src/data/regions.ts 와 같은 차례 (1부터). 묶음은 scripts/korea_map.py 와 같다
 'gwanbuk': ['KP-09','KP-08','KP-10','KP-13'], 'gwanseo': ['KP-03','KP-02','KP-04','KP-01'],
 'haeseo': ['KP-06','KP-05'], 'gyeonggi': ['KR-41','KR-11','KR-28'], 'gwandong': ['KR-42','KP-07'],
 'hoseo': ['KR-43','KR-44','KR-30','KR-50'], 'honam': ['KR-45','KR-46','KR-29'],
 'yeongnam': ['KR-47','KR-48','KR-26','KR-27','KR-31'], 'jeju': ['KR-49'],
}
IDS = list(REG)
FOREIGN = 10
MIN_ISLE = 5.0                   # 이보다 작은 섬(제곱km)은 뺀다
STREAM_KM2 = 260                 # 물 모이는 넓이가 이만하면 개울
MAIN_KM2 = 3500                  # 이만하면 큰 강
RIVER_NAMES = [                  # 하구(대략) — 이름 붙이기에만 쓴다
 ('압록강', 124.35, 39.95), ('두만강', 130.68, 42.30), ('청천강', 125.45, 39.58), ('대동강', 125.25, 38.70),
 ('예성강', 126.45, 37.88), ('임진강', 126.68, 37.78), ('한강', 126.62, 37.70), ('금강', 126.72, 36.00),
 ('만경강', 126.70, 35.87), ('영산강', 126.42, 34.80), ('섬진강', 127.77, 34.97), ('낙동강', 128.95, 35.08), ('형산강', 129.38, 36.02),
 ('성천강', 127.60, 39.82), ('안성천', 126.95, 36.95),
]

def P(lon, lat):
    return ((lon - LON0) * math.cos(math.radians(lat)) * KM, (LAT0 - lat) * KM)
def proj(geom):
    def ring(r): return [P(x, y) for x, y in ((c[0], c[1]) for c in r.coords)]
    ps = geom.geoms if isinstance(geom, MultiPolygon) else [geom]
    return unary_union([Polygon(ring(p.exterior), [ring(i) for i in p.interiors]).buffer(0) for p in ps if not p.is_empty])

# ── 뭍과 지역 ──
adm = {f['properties']['iso_3166_2']: shape(f['geometry']) for f in json.load(open(f'{SRC}/adm1.json'))['features'] if f['properties'].get('adm0_a3') in ('KOR', 'PRK')}
regs = {}
for k, codes in REG.items():
    u = proj(unary_union([adm[c] for c in codes])).buffer(.4).buffer(-.4)
    regs[k] = unary_union([p for p in (u.geoms if isinstance(u, MultiPolygon) else [u]) if p.area >= MIN_ISLE])
korea = unary_union(list(regs.values())).buffer(.3).buffer(-.3)
view = box(118, 30, 137, 47)
main = []
for f in json.load(open(f'{SRC}/land.json'))['features']:
    g = shape(f['geometry']).buffer(0)
    for p in (g.geoms if isinstance(g, MultiPolygon) else [g]):
        if p.intersects(view) and p.contains(Point(126, 43.5)): main.append(p.intersection(view))
cont = proj(unary_union(main))
foreign = cont.difference(korea.buffer(.2))
foreign = unary_union([p for p in (foreign.geoms if isinstance(foreign, MultiPolygon) else [foreign]) if p.area > 500])
# 대륙은 한 덩어리로 (국경을 따라 가느다란 바다 틈이 생기면 강이 거기로 빠진다). 바닷가 쪽 어긋난 조각은 우리 지역으로 붙는다
land = unary_union([korea, cont])

def raster(geom, s, val=1, im=None):
    im = im or Image.new('L', (W * s, H * s), 0); d = ImageDraw.Draw(im)
    for p in (geom.geoms if isinstance(geom, MultiPolygon) else [geom]):
        d.polygon([((x - X0) * s - .5, (z - Z0) * s - .5) for x, z in p.exterior.coords], fill=val)
        for r in p.interiors: d.polygon([((x - X0) * s - .5, (z - Z0) * s - .5) for x, z in r.coords], fill=0)
    return im
S = 4
fine = np.array(raster(land, S)) > 0
sdf = (ndi.distance_transform_edt(fine) - ndi.distance_transform_edt(~fine)) / S
# 격자점 (i, j) = km 자리 X0+i, Z0+j → 고운 격자의 모서리
sdf = ndi.map_coordinates(sdf, np.meshgrid(np.arange(H) * S - .5, np.arange(W) * S - .5, indexing='ij'), order=1, mode='nearest')
im = raster(foreign, 1, FOREIGN)
for i, k in enumerate(IDS): raster(regs[k], 1, i + 1, im)
reg = np.array(im)
near = ndi.distance_transform_edt(reg == 0, return_distances=False, return_indices=True)
reg = np.where(sdf > 0, reg[near[0], near[1]], 0).astype(np.uint8)

# ── 높이: z9 조각을 km 격자로 (칸 안 표본 평균 + 낮은 쪽) ──
Z = 9; N = 2 ** Z; cache = {}
def tile(x, y):
    if (x, y) not in cache:
        a = np.array(Image.open(f'{SRC}/tiles/{Z}_{x}_{y}.png').convert('RGB')).astype(np.float32)
        cache[(x, y)] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    return cache[(x, y)]
subs = []
for oz in (-.375, -.125, .125, .375):
    for ox in (-.375, -.125, .125, .375):
        zz, xx = np.meshgrid(Z0 + np.arange(H) + oz, X0 + np.arange(W) + ox, indexing='ij')
        lat = LAT0 - zz / KM; lon = LON0 + xx / (np.cos(np.radians(lat)) * KM)
        px = (lon + 180) / 360 * N * 256; py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * N * 256
        tx, ty = (px // 256).astype(int), (py // 256).astype(int); a = np.zeros((H, W), np.float32)
        for t in {(int(u), int(v)) for u, v in zip(tx.ravel(), ty.ravel())}:
            m = (tx == t[0]) & (ty == t[1]); a[m] = tile(*t)[(py[m] % 256).astype(int), (px[m] % 256).astype(int)]
        subs.append(a)
subs = np.stack(subs); hgt = subs.mean(0); low = np.percentile(subs, 25, axis=0)

# ── 물길: 큰 강(Natural Earth)을 파 넣은 뒤 물 모이는 길 계산 ──
dem = np.where(sdf > 0, np.maximum(low, .5), -100.0).astype(np.float64)
burn = Image.new('L', (W, H), 0); bd = ImageDraw.Draw(burn); ne = {}
for f in json.load(open(f'{SRC}/rivers.json'))['features']:
    n = f['properties'].get('name')
    if n not in ('Yalu', 'Tumen', 'Han', 'Namhan', 'Nakdong') or not f['geometry']: continue
    g = f['geometry']
    for l in ([g['coordinates']] if g['type'] == 'LineString' else g['coordinates']):
        q = [P(c[0], c[1]) for c in l if 123 < c[0] < 132 and 32 < c[1] < 44]
        if len(q) > 1: bd.line([(x - X0, z - Z0) for x, z in q], fill=1); ne[n] = ne.get(n, 0) + len(q)
print('Natural Earth 강:', ne)
dem -= np.where((np.array(burn) > 0) & (sdf > 0), 250.0, 0)
sea = sdf <= 0
down = np.full((H, W), -1, np.int64); done = sea.copy(); order = []
D8 = [(-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,-1),(1,0),(1,1)]
pq = []
edge = ndi.binary_dilation(~sea) & sea
for j, i in zip(*np.nonzero(edge)): heapq.heappush(pq, (-1e3, j * W + i))
for j in range(H):
    for i in (range(W) if j in (0, H - 1) else (0, W - 1)):
        if not sea[j, i]: heapq.heappush(pq, (dem[j, i], j * W + i)); done[j, i] = True
while pq:
    h, c = heapq.heappop(pq); j, i = divmod(c, W); order.append(c)
    for dj, di in D8:
        a, b = j + dj, i + di
        if 0 <= a < H and 0 <= b < W and not done[a, b]:
            done[a, b] = True; down[a, b] = c
            heapq.heappush(pq, (max(h + 1e-4 * math.hypot(dj, di), dem[a, b]), a * W + b))
acc = np.where(sea, 0.0, 1.0).ravel(); dn = down.ravel()
for c in reversed(order):
    if dn[c] >= 0: acc[dn[c]] += acc[c]
A = acc.reshape(H, W)

# 줄기 뽑기: 바다로 나가는 칸부터 큰 쪽을 따라 거슬러 오르고, 갈래는 따로
ups = {}
for c in range(W * H):
    if dn[c] >= 0 and acc[c] >= STREAM_KM2: ups.setdefault(int(dn[c]), []).append(c)
seaf = sea.ravel(); rf = reg.ravel(); lines = []
starts = [c for c in range(W * H) if acc[c] >= STREAM_KM2 and not seaf[c] and dn[c] >= 0 and seaf[dn[c]]]
stack = [(int(dn[c]), c, -1) for c in starts]
while stack:
    root, c, par = stack.pop(); path = [root, c]; me = len(lines); lines.append(None)
    while True:
        u = sorted(ups.get(path[-1], []), key=lambda v: -acc[v])
        for v in u[1:]: stack.append((path[-1], v, me))
        if not u: break
        path.append(u[0])
    lines[me] = (path, par)
def smooth(p, k=2):
    p = np.array(p, float)
    for _ in range(k):
        q = p.copy(); q[1:-1] = (p[:-2] + 2 * p[1:-1] + p[2:]) / 4; p = q
    return p
rivers = []; keep = {}
for me, (path, par) in enumerate(lines):
    r = [rf[c] for c in path[1:]]
    home = sum(1 for v in r if 0 < v < FOREIGN); 
    big = acc[path[1]] >= 20000
    if len(path) < 6 or (home < len(r) * .5 and not big): continue
    if par >= 0 and par not in keep: continue
    pts = smooth([(X0 + c % W, Z0 + c // W) for c in path], 3); ar = [acc[max(path[k], path[k]) ] if k else acc[path[1]] for k in range(len(path))]
    # 큰 강이 국경 밖 갈래로 이어지면 (압록강·두만강 상류의 북쪽) 우리 쪽에서 끊지 않는다
    sel = [0]
    for k in range(1, len(path)):                      # 0.6km 넘게 꺾이거나 5km마다 한 점
        a = pts[sel[-1]]; b = pts[k]; seg = pts[sel[-1]:k + 1]; d = b - a; L = math.hypot(*d) or 1
        dev = np.abs((seg[:, 0] - a[0]) * d[1] - (seg[:, 1] - a[1]) * d[0]).max() / L
        if dev > .45 or L > 6 or k == len(path) - 1: sel.append(k - 1 if dev > .45 and k - 1 > sel[-1] else k)
    if sel[-1] != len(path) - 1: sel.append(len(path) - 1)
    keep[me] = len(rivers)
    rivers.append({'n': '', 'a': int(acc[path[1]]), 'p': [[round(float(pts[k][0]), 1), round(float(pts[k][1]), 1), int(ar[k])] for k in sel]})
for name, lon, lat in RIVER_NAMES:
    x, z = P(lon, lat); best = min((r for r in rivers if not r['n']), key=lambda r: math.hypot(r['p'][0][0] - x, r['p'][0][1] - z) - min(r['a'], 20000) / 1500)
    d = math.hypot(best['p'][0][0] - x, best['p'][0][1] - z)
    if d < 30: best['n'] = name
    print(f'  {name}: 하구 차이 {d:.0f}km, 물 모이는 넓이 {best["a"]}km2')

# ── 국경 줄기 ──
borders = []
def cut(g, a, b):
    g = g if g.geom_type in ('LineString', 'MultiLineString') else unary_union([q for q in getattr(g, 'geoms', []) if 'Line' in q.geom_type])
    if g.is_empty: return
    m = linemerge(g) if g.geom_type == 'MultiLineString' else g
    for l in (m.geoms if m.geom_type == 'MultiLineString' else [m]):
        if l.length < 6: continue
        s = l.simplify(.5); borders.append({'a': a, 'b': b, 'p': [[round(x, 1), round(z, 1)] for x, z in s.coords]})
for i in range(9):
    for j in range(i + 1, 9): cut(regs[IDS[i]].buffer(.6).intersection(regs[IDS[j]].boundary), i + 1, j + 1)
cut(korea.boundary.intersection(foreign.buffer(2)), 0, FOREIGN)

regions = {}
for i, k in enumerate(IDS):
    m = reg == i + 1; core = ndi.distance_transform_edt(m); j, x = np.unravel_index(core.argmax(), core.shape)
    regions[k] = {'km2': int(m.sum()), 'c': [int(X0 + x), int(Z0 + j)], 'top': int(np.percentile(hgt[m], 99.98))}
print(regions, '합', sum(r['km2'] for r in regions.values()))

# ── 쓰기: 높이는 2m 단위 차이값 (윗바이트·아랫바이트 따로), 거리는 제곱근 8비트 ──
q = np.round(np.clip(np.where(sdf > 0, np.maximum(hgt, 1), np.minimum(hgt, -1)), -400, 2800) / 2).astype(np.int16)
d = np.diff(q, axis=1, prepend=0).astype(np.int16).view(np.uint16)
sd = np.round(np.sign(sdf) * np.sqrt(np.clip(np.abs(sdf), 0, 30) / 30) * 127).astype(np.int8)
raw = (d & 255).astype(np.uint8).tobytes() + (d >> 8).astype(np.uint8).tobytes() + sd.tobytes() + reg.tobytes()
blob = gzip.compress(raw, 9, mtime=0); open(f'{OUT}/korea.bin', 'wb').write(blob)
js = json.dumps({'w': W, 'h': H, 'x0': X0, 'z0': Z0, 'ids': IDS, 'regions': regions, 'borders': borders, 'rivers': rivers}, ensure_ascii=False, separators=(',', ':'))
open(f'{OUT}/korea.json', 'w').write(js)
print(f'korea.bin {len(blob)/1e3:.0f}KB, korea.json {len(js)/1e3:.0f}KB (gzip {len(gzip.compress(js.encode()))/1e3:.0f}KB), 강 {len(rivers)}줄기, 국경 {len(borders)}줄')
if len(sys.argv) > 3:   # 눈으로 볼 미리보기
    pal = np.array([[150,180,200],[200,205,180],[220,197,154],[223,183,164],[227,207,156],[183,201,184],[214,191,150],[224,185,166],[185,203,189],[216,195,156],[120,120,120]], np.float32)
    g = np.gradient(hgt); sh = np.clip(1 + (g[1] + g[0]) * -.004, .4, 1.5)
    im = Image.fromarray(np.clip(pal[reg] * sh[..., None], 0, 255).astype(np.uint8)); dr = ImageDraw.Draw(im)
    for b in borders: dr.line([(x - X0, z - Z0) for x, z in b['p']], fill=(170, 40, 30), width=2)
    for r in rivers: dr.line([(x - X0, z - Z0) for x, z, _ in r['p']], fill=(40, 80, 170), width=3 if r['a'] > MAIN_KM2 else 1)
    im.save(sys.argv[3])
