# 상량 (上樑)

조선이 여러 세력으로 갈라진 가상의 조선 후기를 배경으로 한 **도시건설 + 전략 게임**입니다.
Three.js로 절차적으로 생성한 지형과 한옥 위에서, 건물이 터 닦기부터 지붕까지 한 단계씩 올라가는 모습을 보는 것이 핵심입니다.
'상량'은 한옥의 마지막 마룻대(종도리)를 올리는 의식입니다.

> 현재 진행: **2단계(건설 시스템)** — 파라메트릭 한옥 생성기와 9단계 건설 과정. 설계와 진행 상황은 [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md)를 보세요.

## 로컬에서 실행

Node.js 20 이상이 필요합니다.

```bash
npm install
```

```bash
npm run dev
```

브라우저에서 터미널에 표시된 주소(기본 `http://localhost:5173/`)를 엽니다.

배포용 빌드와 미리보기:

```bash
npm run build
```

```bash
npm run preview
```

미리보기 주소는 `http://localhost:4173/Lord/`입니다.

주소 뒤에 `?seed=숫자`를 붙이면 다른 지형이 생성됩니다 (예: `?seed=42`).

## GitHub Pages 배포

1. 저장소 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 바꿉니다.
2. `main` 브랜치에 push하면 `.github/workflows/deploy.yml`이 빌드 후 자동 배포합니다. (Actions 탭에서 수동 실행도 가능)
3. 주소: `https://<사용자명>.github.io/<저장소명>/`

- 배포 경로(`base`)는 워크플로가 저장소 이름으로 자동 설정합니다. 직접 지정하려면 `VITE_BASE=/경로/ npm run build`.
- 비공개(private) 저장소에서 Pages를 쓰려면 GitHub 유료 요금제(Pro/Team 등)가 필요합니다.

## 조작법

| 입력 | 동작 |
|------|------|
| `W` `A` `S` `D` / 방향키 / 화면 가장자리 | 카메라 이동 |
| 마우스 휠 | 확대·축소 |
| `Q` `E` | 회전 |
| 가운데 버튼 끌기 | 회전·기울기 |
| `PageUp` `PageDown` | 기울기 |
| 오른쪽 버튼 끌기 | 지도 끌어 옮기기 |
| `Space` | 일시정지 / 재개 |
| `1` `2` `3` | 게임 속도 1×·2×·3× |
| 왼쪽 클릭 | 건물 선택 (정보 패널) |
| `Esc` | 선택 해제 |
| `H` | 조작법 보이기/숨기기 |
| `F3` | 디버그 정보 보이기/숨기기 |
| `F4` | 개발자 도구(건설 배속·단계 이동·건물 짓기·건물 갤러리) 보이기/숨기기 |

**건물 배치** (개발자 도구 → 건물 짓기)

| 입력 | 동작 |
|------|------|
| 왼쪽 클릭 | 짓기 (초록 = 몸채, 노랑 선 = 처마(겹쳐도 됨), 파랑 = 입구 통로, 빨강 = 막힘) |
| `Shift` + 클릭 | 짓고 계속 배치 (변형·시드 새로 뽑음) |
| `R` / `Shift`+`R` | 시계 / 반시계로 한 단위 회전 (단위는 HUD '설정': 90°·45°·15°·5°·자유) |
| `R` 누른 채 마우스 좌우 | 자유 회전 — 놓으면 단위에 맞춤, `Alt`를 누르고 놓으면 그대로 |
| (자동) | 부지 안이면 부지 정면, 길 가까이면 길을 보게 돈다 (설정 '길 정렬') |
| `Tab` / `Shift`+`Tab` | 변형 바꾸기 (예: 초가집 일자집 → ㄱ자집 → 트인 집) |
| `Esc` / 오른쪽 클릭 | 배치 취소 |

**길** (화면 아래 길 막대)

| 입력 | 동작 |
|------|------|
| 소로 / 중로 / 대로 | 등급을 고르고 점을 찍으면 곡선으로 이어진다 (초록 = 가능, 빨강 = 물·급경사·건물·너무 비스듬한 교차). 확정하면 바로 완성된다 |
| 더블클릭 / `Enter` | 길 확정 (끝점은 기존 길 끝·중간에 붙고, 지나가는 길과는 교차점이 생긴다) |
| `Backspace` | 마지막 점 되돌리기 |
| `Esc` / 오른쪽 클릭 | 찍던 점 지우기 → 한 번 더 누르면 도구 끝내기 |
| 올리기 | 길을 클릭해 한 등급 올리기(소로 → 중로 → 대로) |
| 철거 (버튼으로 켜고 끄기) | 클릭: 그 자리 2m를 잘라 길을 둘로 나눔 (빨간 부분이 잘림) |
| 철거 + 끌기 | 지나간 곳을 계속 자름 |
| 철거 + `Shift`+클릭 | 교차점(또는 끝)에서 교차점까지 한 번에 허물기 |
| 철거 중 `Esc` | 철거 끝내기 |

**부지** (화면 아래 부지 막대)

| 입력 | 동작 |
|------|------|
| 민가 / 양반가 / 생산 / 밭 / 논 | 종류를 고른다 |
| **자유 그리기**(기본): 좌클릭 | 꼭짓점 하나씩 — 시작점을 다시 누르면 닫혀서 확정 (개수 제한 없음, ㄴ·ㄷ자 가능, 한 변은 길에 닿아야 함) |
| `Backspace` / 우클릭 | 마지막 점 취소 |
| `Enter` / 더블클릭 | 시작점으로 닫기 |
| `Esc` | 그리기 취소 (한 번 더 = 도구 끝) |
| `Shift` 누른 채 클릭 | 직전 변 기준 45° 단위로 반듯하게 |
| (자동) 스냅 / `Alt` | 시작점 → 이웃 부지 꼭짓점 → 이웃 부지 변 → 길 가장자리에 붙음 / `Alt` = 끔 |
| 곡선 길 맞춤 (`C`) | 같은 길 가장자리에 연달아 찍은 두 점 사이 변이 길 곡선을 따라감 |
| **빠른 그리기**: 길 가장자리를 눌러 길을 따라 끌기 | 앞 폭 (곡선을 따름) |
| 놓고 안쪽으로 움직이기 → 클릭 | 깊이 정하고 확정 (초록 = 가능, 빨강 = 까닭 표시) |
| 자동 분할 + 휠 / 막대 | 같은 폭으로 나눠 여러 부지 (분할선은 길과 직각) |
| 고른 부지의 흰 점 끌기 | 꼭짓점 옮기기 (스냅, 길 쪽 두 점은 길을 따라 미끄러짐) |
| 고른 부지의 파란 점 누르기 / 끌기 | 그 자리에 꼭짓점 추가 / 추가하고 바로 옮기기 |
| `Ctrl` + 파란 점 끌기 | 변을 곡선으로 휘기 |
| 고른 부지의 흰 점 우클릭 | 꼭짓점 지우기 (3개 이상 남아야 함) |
| 오버레이 | 종류별 색으로 부지 보기 |
| `Esc` / 오른쪽 클릭 | 한 단계 뒤로 → 도구 끝내기 |
| 부지 클릭 | 부지 패널: 종류 바꾸기, 담장(없음·나무 울타리·돌담), 문 옮기기(켜고 담장 가까이를 끌기), 건물·가구 보기, 허물기 |

## 기술 스택

- Vite + TypeScript + Three.js
- 외부 3D 모델·텍스처 없음 — 모든 지형·건물·나무는 코드로 생성
- UI는 프레임워크 없는 HTML/CSS 오버레이

## 폴더 구조

```
src/
├─ core/      게임 루프, 이벤트 버스, 시드 난수·노이즈
├─ data/      자원·건물·팩션 정의 (데이터 주도)
├─ world/     지형 높이맵, 자연물 배치
├─ entities/  게임 객체 상태 (순수 데이터)
├─ systems/   게임 규칙 (건설 등)
├─ render/    Three.js 렌더링 (지형, 하늘, 나무, 카메라, 한옥 생성기)
└─ ui/        HUD, 도움말, 디버그 패널, 한지 스타일
```

## 새 건물 추가하기

`src/data/buildings/`에 파일 하나를 추가하면 개발자 도구의 '건물 짓기' 목록에 자동으로 나타납니다.

```ts
import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'my_house',
  name: '기와집',
  description: '기와를 얹은 집',
  footprint: [4, 2],                 // 정면 4칸 × 측면 2칸
  stages: [
    { id: 'site', work: 10, materials: {} },
    { id: 'foundation', work: 20, materials: { stone: 8 } },
    // ... plinth, pillars, frame, rafters, walls, roof
  ],
  role: { type: 'housing', capacity: 8 },
  visual: { roof: 'paljak' },        // 'choga' | 'matbae' | 'paljak'
};
export default def;
```

선택 항목:

```ts
  maru: { type: 'toet', bays: [1, 2] },       // 'toet' | 'daecheong' | 'jjok' | 'none'
  variants: [                                  // 무게(weight) 비율로 무작위 선택, Tab으로 바꿈
    { id: 'ilja', name: '일자집', weight: 60, plan: { shape: 'rect', front: 3, side: 2 } },
    { id: 'giyeok', name: 'ㄱ자집', weight: 16,                  // wingSide 'left' = ㄴ자집
      plan: { shape: 'L', main: [5, 1], wing: [2, 1], wingSide: 'right' },
      bay: [2.4, 3.0], bayWidths: { front: [2.6, 2.6, 3.0, 2.2], wing: [2.6, 2.6] } },
    { id: 'tong', name: '트인 집', weight: 8, plan: { shape: 'rect', front: 4, side: 2, openBay: 1 } },
  ],
  sizeScale: 1.1,                              // 크기 배율 (칸 폭·기둥·기단·처마에 곱함)
  props: [                                     // 소품 (기본: 완공 때 하나씩 등장, 변형마다 따로 줄 수도 있다)
    { kind: 'woodpile', from: 'back', x: 0, z: 0.6, stock: 'wood' },
    { kind: 'logPile', from: 'left', x: 1, z: 0, stage: 'site' },
  ],
  visual: {
    roof: 'paljak',
    bayWidths: { front: [2.7, 3.6, 2.7] },     // 칸별 폭
    openBays: { front: [1], style: 'liftedDoors', signboard: true },
  },
```

마루가 있는 건물은 **모든 문 앞에 마루**가 있어야 합니다. 툇마루 칸에는 문 칸이 자동으로 포함되고, 그래도 빈 문 앞에는 쪽마루가 붙습니다. 개발자 도구에서 '건물 갤러리'를 열면 모든 건물·변형을 검사해 위반이 있으면 콘솔에 경고합니다.
초가 비율(기둥 높이·물매·처마·볏짚 두께)은 `src/data/buildings/types.ts`의 `CHOGA_STYLE`에서 조정합니다.

채집 거점(일꾼이 근처 자원 노드에서 캐 와 잠깐 쌓아 두는 건물)은 역할 데이터로 표현합니다:
`role: { type: 'gather', node: 'rock', output: 'stone', maxWorkers: 4, workTime: 6, carry: 2, nodeLimit: 2, workArea: { defaultRadius: 25 }, buffer: { resource: 'stone', capacity: 12 } }`.
일꾼은 건물의 `workArea`(기본: 건물 위치 + `defaultRadius`) 안 노드만 고르고, 창고(`role.storage`의 `haulers`)의 운반 일꾼이 buffer를 창고로 나릅니다.
작업 시간·운반량은 세력 수정자(`data/factions`, 키 `yield.<자원>`·`carry.<자원>`)를 거칩니다. 벽 아래 막돌은 `visual.wallBase: { height: 1.05 }` 입니다.

백성(사람) 외형은 `src/data/appearance/*.ts`에 데이터로 있습니다 (`{ageGroup, sex, top, outer?, bottom, shoes, hair, palette}`). 새 복식은 파일 하나를 추가하면 됩니다.
나이·성장 수치는 `src/data/population.ts`. 개발자 도구 '백성 갤러리'에서 네 유형과 병사를 나란히 세우고 동작을 바꿔 볼 수 있습니다.
이전 프로젝트에서 가져올 만한 시스템 목록은 `docs/PORTING_NOTES.md`에 있습니다.
짐을 지게·머리에 쌓는 모양은 `src/data/carry/jige.ts`·`head.ts`의 슬롯 데이터입니다. 새 자원은 레이아웃 항목 하나를 추가하면 됩니다 (갤러리 '짐 보기'에서 확인).
