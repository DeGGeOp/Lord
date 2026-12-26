#!/usr/bin/env python3
"""원본 받기: python3 tools/korea/fetch.py <원본 폴더>. 받은 고도 조각의 출처가 퍼블릭 도메인 목록 밖이면 멈춘다."""
import math, os, sys, urllib.request, concurrent.futures as cf
SRC = sys.argv[1]; os.makedirs(f'{SRC}/tiles', exist_ok=True)
NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/'
for out, name in (('land', 'ne_10m_land'), ('adm1', 'ne_10m_admin_1_states_provinces'), ('rivers', 'ne_10m_rivers_lake_centerlines')):
    if not os.path.exists(f'{SRC}/{out}.json'): urllib.request.urlretrieve(f'{NE}{name}.geojson', f'{SRC}/{out}.json')
PUBLIC = {'srtm', 'gmted', 'etopo1'}
Z = 9; N = 2 ** Z
tx = lambda lon: int((lon + 180) / 360 * N)
ty = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * N)
def get(j):
    f = f'{SRC}/tiles/{Z}_{j[0]}_{j[1]}.png'
    if os.path.exists(f): return
    r = urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{j[0]}/{j[1]}.png', timeout=60); d = r.read()
    s = {p.strip().split('/')[0] for p in (r.headers.get('x-amz-meta-x-imagery-sources') or '').split(',') if p.strip()}
    if not s or s - PUBLIC: raise SystemExit(f'{j}: 확인되지 않은 고도 출처 {s}')
    open(f, 'wb').write(d); return s
S = set()
with cf.ThreadPoolExecutor(12) as e:
    for s in e.map(get, [(x, y) for x in range(tx(122.0), tx(133.0) + 1) for y in range(ty(44.4), ty(31.6) + 1)]):
        if s: S |= s
print('고도 출처:', S or '이미 받음')
