# 소리·그림 자산 기록

## 소리

이 게임의 소리는 **모두 코드로 합성한다** (src/audio/synth.ts). 파일을 싣지 않으므로 재배포 문제가 없다.
소리 크기·동시 재생 상한·거리 감쇠 같은 숫자는 src/data/sound.ts, 재생(3D 위치·카메라가 듣는 자리·압축기)은 src/audio/Sound.ts,
전투 사건과 소리를 잇는 곳은 src/audio/CombatSounds.ts.

| 소리 | 만든 방법 | 변형 | 라이선스 |
|---|---|---|---|
| 찌르기 (바람 가르는 소리) | 대역 통과 필터를 빠르게 훑은 잡음 | 6 | 직접 합성 (이 저장소와 같은 조건) |
| 맞음 (천·몸) | 낮은 사인 쿵 + 저역 잡음 | 6 | 직접 합성 |
| 맞음 (나무) | 짧은 공명 두 개 + 딸깍 잡음 | 4 | 직접 합성 |
| 쇠와 쇠 부딪힘 | 서로 어긋난 배음 여러 개가 빨리 줄어든다 | 6 | 직접 합성 |
| 쇠와 나무 / 걸어 막기 | 쇠 배음 + 나무 쿵 + 긁는 잡음 | 6 | 직접 합성 |
| 쓰러짐 | 저역 쿵 + 흙 잡음 | 4 | 직접 합성 |
| 함성·기합 | 포먼트 필터를 지난 톱니파 성대음, 사람마다 음높이 다름 | 8 | 직접 합성 |
| 발소리 (행진) | 짧은 저역 잡음 펄스 | 6 | 직접 합성 |
| 북 | 음높이가 내려가는 사인 + 가죽 잡음 | 4 | 직접 합성 |
| 활 쏘기 / 화살 날아감 | 튕기는 줄 소리(감쇠 사인) / 높은 대역 잡음 쉭 | 4 / 4 | 직접 합성 |
| 전투 소음 배경 | 위 소리들을 무작위로 겹친 6초 반복 | 1 | 직접 합성 |

## 이전 프로젝트(DeGGeOp) 소리를 가져오지 않은 이유

[DeGGeOp/DeGGeOp](https://github.com/DeGGeOp/DeGGeOp)의 `public/sounds`와 `CREDITS.md`를 검토했다. 재배포가 허용된다고 **확인된** 파일이 하나도 없어서 가져오지 않았다.

| 파일 | 기록된 출처 | 가져오지 않은 이유 |
|---|---|---|
| sword_clash_1~3, shield_block_1, death_cry_1~5, charge_shout, step_* | Freesound (#180828, #326868, #364530, #812518, #695384~8, #563011, #194979, #813621, #548384, #329607, #611278) | Freesound는 소리마다 CC0 / CC BY / CC BY-NC가 다르다. CREDITS에 라이선스가 적혀 있지 않고, 이 작업 환경에서 freesound.org에 접속할 수 없어 확인하지 못했다 |
| arrow_single, arrow_volley, shield_block_2 | Pixabay (306040, 306037, 382409) | Pixabay 라이선스는 원본 파일만 따로 재배포하는 것을 제한한다. 원본 페이지도 확인하지 못했다 |
| horse_* | 출처 미상 (16진수 파일 이름) | 출처를 알 수 없다 |
| battle_ambience | 위 파일들을 섞어 만듦 | 원재료의 라이선스가 확인되지 않았다 |

라이선스를 확인하고(예: Freesound 페이지에서 CC0인지 확인) 파일을 `public/sounds`에 넣으면, `src/data/sound.ts`의 `SAMPLES` 표에 이름을 더해 합성음 대신 쓸 수 있다.

## 지리 자료 (한반도 지도)

원본은 저장소에 넣지 않는다. `tools/korea/fetch.py <폴더>`가 내려받고 `tools/korea/build.py <폴더> src/korea/data`가 작은 결과물로 바꾼다.

| 자료 | 쓰는 곳 | 출처 | 라이선스 (2026-12-26 확인) |
|---|---|---|---|
| Natural Earth 1:10m 땅·행정 경계(admin 1)·강 | 해안선, 아홉 지역 국경, 압록강·두만강·한강·낙동강 자리 | https://www.naturalearthdata.com/about/terms-of-use/ (받은 곳: github.com/nvkelso/natural-earth-vector) | 퍼블릭 도메인. 허락·표기 없이 쓸 수 있다고 밝힘 |
| SRTM (NASA·USGS) | 높이, 물이 모이는 길에서 뽑은 강·개울 | AWS Terrain Tiles 9단계 (https://registry.opendata.aws/terrain-tiles/) | 미국 정부 자료, 퍼블릭 도메인 |
| GMTED2010 (USGS·NGA), ETOPO1 (NOAA) | SRTM이 빈 곳과 바다 (같은 타일 안에 섞여 있음) | 위와 같음 | 미국 정부 자료, 퍼블릭 도메인 |

- 타일 묶음에는 다른 나라 자료(라이선스가 다른 것)도 섞일 수 있어서, 타일마다 머리글의 출처를 읽어 SRTM·GMTED2010·ETOPO1이 아니면 내려받기를 멈춘다. 한반도 범위에서는 이 셋만 나왔다.
- 표기(예의): SRTM and GMTED2010 data courtesy of the U.S. Geological Survey. ETOPO1: NOAA National Centers for Environmental Information. Made with Natural Earth.
- 결과물 크기: `korea.bin` 767KB (1km 격자 860×1230: 높이·해안 거리·지역, 압축), `korea.json` 49KB (압축하면 18KB: 국경 14줄, 강 179줄기).
- 로비 지형 `src/lobby/data/lobby.bin` 378KB: 위 결과물을 1.2km 칸으로 줄인 것 (`node tools/korea/lobby.mjs`). 새로 받은 자료는 없다.
- 로비 정지 그림 `src/lobby/stills/*.webp`: 우리 로비 장면을 구운 것 (`npm run lobby:still`). 밖에서 가져온 그림이 아니다.
- 화면 그림 `src/ui/icons.ts`: 모두 이 저장소에서 직접 그린 SVG. 한 장에 모아 보기는 `node scripts/icon-sheet.mjs 나올파일.png`.
- 건물 카드 `src/ui/cards/*.webp`: 우리 건물 모델을 찍은 것 (`npm run cards`). 밖에서 가져온 그림이 아니다.
- 고개·나루·산·산줄기의 자리는 글로 적은 대략의 동경·북위다 (`src/data/koreaWorld.ts`). 설한령·아호비령·자비령은 추정이다.
