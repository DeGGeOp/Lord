# 「상량(上樑)」 게임 설계 문서 (GAME_DESIGN)

> 게임 이름: **상량(上樑)** — 한옥에서 마지막 마룻대(종도리)를 올리는 의식. 건물이 지어지는 과정이 이 게임의 정체성이라는 뜻을 담았다. (2026-12-19 결정, 이전 가제 「분열된 조선」)

> 이 문서는 프로젝트의 단일 기준 문서다. 결정 사항이 생길 때마다 **§8 결정 기록**과 해당 절을 갱신한다.

---

## 1. 게임 컨셉
- **장르**: Manor Lords식 유기적 도시건설 + Settlers식 물류·일꾼 시각화 + Total War식 영지·군사 + Civilization식 국가 성장·고유 능력.
- **배경**: 조선이 여러 세력으로 분할된 가상의 조선 후기. 산업혁명 직전의 원산업화(proto-industrial) 단계 — 수공업 공방, 가마, 물레방아, 조총·화포 수준.
- **최종 목표**: 분열된 조선의 통일.
- 플레이어는 한 세력의 지도자로 마을을 세우고 경제를 키우고 군대를 길러 다른 세력과 경쟁한다.
- AI 세력도 같은 규칙으로 성장한다. **AI 구현은 MVP 범위 밖**이며 인터페이스(`FactionController`)만 둔다.

## 2. ★ 최우선 핵심: 건물이 지어지는 과정 ★
게임의 정체성은 **건물이 단계별로 실제로 올라가는 모습**이다. 다른 기능보다 이 부분의 완성도를 먼저 챙긴다.

### 2-1. 건설 단계 (한옥 공정 기준)
| # | id | 단계 | 연출 | 주 자재 |
|---|----|------|------|---------|
| 1 | `site` | 터 닦기(정지) | 부지 평탄화, 흙 색 변화, 말뚝·새끼줄 경계 | – |
| 2 | `foundation` | 기단 쌓기 | 돌/흙 기단이 한 켜씩 쌓임 | 석재 |
| 3 | `plinth` | 주춧돌 놓기 | 기둥 위치마다 주춧돌이 하나씩 | 석재 |
| 4 | `pillars` | 기둥 세우기 | 기둥이 기울어진 상태에서 일어섬 | 목재 |
| 5 | `frame` | 뼈대 짜기(가구) | 창방 → 보 → 도리 순 결구 | 목재 |
| 6 | `rafters` | 서까래 걸기 | 서까래가 한 개씩 경사를 따라 놓임 | 목재 |
| 7 | `walls` | 벽 올리기 | 외엮기 → 흙벽 바르기 → 창호 달기 | 흙, 볏짚 |
| 8 | `roof` | 지붕 덮기 | 개판·적심 → 초가/기와가 아래에서 위로 | 볏짚 또는 기와 |
| 9 | `complete` | 완공 | 비계 철거, 연기·깃발로 가동 표시 | – |

- 단계 구성과 비율(work, materials)은 건물 정의 데이터로 바꿀 수 있다. `complete`는 데이터에 적지 않아도 마지막에 자동으로 붙는다.

### 2-2. 요구사항
- 3D 모델은 **부재(part) 단위로 절차적 생성**(Three.js 기본 지오메트리). 모든 부재는 `stage`, `order`를 가진다.
- 진행도(0~1)에 따라 부재가 **하나씩** 나타나며, 등장 시 스케일·위치·투명도를 짧게 트윈한다.
- 진행도는 타이머가 아니라 **투입 노동량 + 투입 자재량**으로 결정된다.
- 단계마다 필요한 자재가 다르고, 자재가 없으면 그 단계에서 멈추며 "자재 부족"을 표시한다.
- **일꾼이 창고에서 자재를 들고 현장까지 걸어와** 내려놓고 작업한다. 작업 중 망치질 애니메이션.
- 건설 중 비계(대나무/나무 가설재) 표시.
- 건물 클릭 시 패널: 현재 단계, 진행률, 필요 자재, 투입 인원.
- 디버그: 건설 배속 1x/5x/20x, 특정 단계로 바로 건너뛰기.
- `ConstructionSystem`(로직)과 `BuildingVisual`(부재 생성·표시) 분리.
- 부재 생성기는 **파라메트릭**: 정면·측면 칸 수와 지붕 형식(초가/맞배/팔작)을 받아 기둥·보·서까래 배치를 자동 계산.

건물 정의 예시:
```js
{
  id: "choga_house",
  name: "초가집",
  footprint: [2, 3],          // 칸 수 (정면 x 측면)
  stages: [
    { id: "site",       work: 10, materials: {} },
    { id: "foundation", work: 20, materials: { stone: 4 } },
    { id: "plinth",     work: 8,  materials: { stone: 6 } },
    { id: "pillars",    work: 20, materials: { wood: 6 } },
    { id: "frame",      work: 25, materials: { wood: 8 } },
    { id: "rafters",    work: 15, materials: { wood: 5 } },
    { id: "walls",      work: 25, materials: { clay: 10, straw: 4 } },
    { id: "roof",       work: 20, materials: { straw: 12 } }
  ],
  role: { type: "housing", capacity: 5 }
}
```

## 3. MVP 범위
### 3-1. 맵과 카메라
- 절차적 지형(높이맵, 산, 평지, 강 하나). 저폴리 + 산수화풍 옅은 안개와 색감.
- RTS 카메라: WASD/가장자리 이동, 휠 줌, 회전, 기울기 제한.
- 나무·바위 자원 노드 배치.

### 3-2. 건물 배치
- 메뉴 선택 → 고스트 미리보기(설치 가능 초록/불가 빨강), R키 회전, 클릭 배치.
- 경사·물·건물 겹침 검사.
- MVP 건물(모두 §2의 건설 단계를 거침): **관아**(본부, 시작 시 1개), **초가집**(주거), **벌목장**(목재), **채석장**(석재), **논·밭**(쌀, 영역 지정, 계절별 성장 표시), **창고**(저장·물류 거점), **기와가마**(흙+목재 → 기와), **훈련장**(농민병 징집).

### 3-3. 경제
- 자원: 목재, 석재, 흙, 볏짚, 쌀, 기와, 엽전.
- 인구: 주민이 직업을 배정받아 일터와 집을 오간다(단순 길찾기).
- 식량 소비, 부족 시 만족도 하락.
- 시간·계절: 하루 주기, 사계절(농사 연동). 일시정지/1x/2x/3x.
- 상단 HUD: 자원, 인구, 날짜·계절.

### 3-4. 세력(팩션)
- 팩션은 데이터로 정의, 고유 능력은 **수정자(modifier) 시스템**으로 적용. 건물·유닛·자원 계산은 모두 수정자를 거친다.
- MVP에서는 플레이어 팩션 1개만 선택 가능, 나머지는 데이터만.
  - **호남**: 작물 수확량 +25%, 성장 속도 +20%
  - **영남**: 농민병 전투력 +30%, 훈련 시간 -25%
  - **경기**: 엽전 수입 +20%, 건물 비용 -10%
  - **관북**: 방어 건물 체력 +30%, 추위에 강함
  - **해서**: 석재·기와 생산 +25%

### 3-5. 군사(뼈대)
- 훈련장에서 주민 → 농민병. 스탯(공격·방어·사기·체력). 부대 선택·이동 명령. 전투 계산은 인터페이스만.

### 3-6. 확장용 뼈대(구조만)
- `FactionController`: 플레이어와 AI가 같은 인터페이스(`placeBuilding`, `assignWorker`, `recruit` …)로 게임 상태를 조작.
- `CampaignMap`: 조선 팔도를 영지(region)로 나누고 소유 세력 기록.
- `EventBus`: 시스템 간 결합도 감소.

### 3-7. 저장
- localStorage 저장/불러오기(건설 진행 상태 포함).

## 4. 기술 스택과 제약
- Vite + Three.js + TypeScript.
- 외부 3D 모델·텍스처 없음. 절차적 지오메트리와 머티리얼만.
- UI는 HTML/CSS 오버레이(프레임워크 없음), 모든 글자 한국어, 한지 느낌 패널.
- 반복 부재(기와, 서까래, 나무)는 InstancedMesh. 건물 50채+에서 60fps 목표.
- `systems/`, `entities/`, `data/`, `render/`, `ui/` 역할별 분리(ECS 불필요).

## 5. GitHub Pages 배포
- `vite.config.ts`의 `base`는 `/<repo-name>/`, 환경변수로 변경 가능.
- `.github/workflows/deploy.yml`: main push → 빌드 → Pages 배포(upload-pages-artifact, deploy-pages).
- README: 로컬 실행, 배포 설정(Settings → Pages → Source: GitHub Actions), 조작법.

## 6. 개발 단계
1. **기반**: 프로젝트 세팅, 배포 워크플로, 지형, 카메라, 빈 화면이 Pages에서 뜨는지 확인
2. **★ 건설 시스템 ★**: 파라메트릭 한옥 부재 생성기, 단계별 표시, 배속·디버그. 초가집 하나가 터 닦기부터 지붕까지. **퀄리티가 충분해질 때까지 다음 단계로 넘어가지 않는다.**
3. **배치와 자원**: 배치 UI, 자원·창고, 일꾼 운반, 노동량 기반 진행
4. **경제 루프**: 생산 건물, 인구, 식량, 시간·계절, 농사
5. **팩션과 군사 뼈대**: 수정자, 팩션 데이터, 훈련장, 농민병
6. **마무리**: 저장/불러오기, HUD 정리, README, 배포 확인

## 7. 완료 기준
- GitHub Pages 주소에서 바로 실행된다.
- 관아에서 시작해 집·벌목장·채석장·밭을 짓고, 일꾼이 자재를 날라 **각 건물이 9단계를 거쳐 눈에 보이게 완성되는** 루프가 동작한다.
- 팩션 수정자가 실제 수치에 반영된다(예: 호남 선택 시 수확량 증가).
- 새 건물·새 팩션을 데이터 파일 하나만 추가해서 넣을 수 있다.

---

## 8. 구현 계획 (확정 — 2026-12-19 승인)

### 8-1. 폴더 구조
```
/
├─ index.html
├─ vite.config.ts            # base = process.env.VITE_BASE ?? '/Lord/'
├─ tsconfig.json, package.json
├─ .github/workflows/deploy.yml
├─ docs/GAME_DESIGN.md
└─ src/
   ├─ main.ts                # 부트스트랩
   ├─ core/                  # 엔진 비의존 핵심
   │  ├─ Game.ts             # 고정 틱(10Hz) 시뮬 루프 + 렌더 루프
   │  ├─ EventBus.ts         # 타입 안전 pub/sub
   │  ├─ GameState.ts        # 직렬화 가능한 순수 데이터 상태
   │  ├─ Registry.ts         # data/ 자동 수집(import.meta.glob)
   │  └─ rng.ts              # 시드 난수
   ├─ data/                  # ★ 데이터 주도: 파일 하나 = 정의 하나
   │  ├─ resources.ts
   │  ├─ buildings/*.ts      # gwana.ts, choga_house.ts, lumber_camp.ts …
   │  ├─ factions/*.ts       # honam.ts, yeongnam.ts …
   │  ├─ units/*.ts          # peasant_militia.ts
   │  ├─ seasons.ts
   │  └─ campaign.ts         # 팔도 영지 데이터
   ├─ world/
   │  ├─ Terrain.ts          # 높이맵(노이즈), 강, 경사 샘플링
   │  ├─ Grid.ts             # 점유·통행·설치 가능 판정
   │  └─ Pathfinder.ts       # 그리드 A* + 경로 캐시
   ├─ entities/              # 상태 타입 + 팩토리 (Three 객체 없음)
   │  ├─ Building.ts, Villager.ts, Squad.ts, ResourceNode.ts
   ├─ systems/               # 로직 (모두 GameState + EventBus만 의존)
   │  ├─ ConstructionSystem.ts
   │  ├─ LogisticsSystem.ts  # 운반 작업 큐(창고 → 현장/생산지 → 창고)
   │  ├─ JobSystem.ts        # 직업 배정, 일꾼 상태 머신
   │  ├─ ProductionSystem.ts, FarmingSystem.ts
   │  ├─ PopulationSystem.ts # 식량·만족도·인구 증가
   │  ├─ TimeSystem.ts       # 날짜·하루·계절·배속
   │  ├─ ModifierSystem.ts
   │  ├─ MilitarySystem.ts   # 징집·이동 / CombatResolver 인터페이스
   │  └─ SaveSystem.ts
   ├─ controllers/
   │  ├─ FactionController.ts   # 인터페이스
   │  ├─ PlayerController.ts    # UI 입력 → 명령
   │  └─ AIController.ts        # 빈 스텁
   ├─ render/                # Three.js 전용 (상태를 읽기만 함)
   │  ├─ Renderer.ts, SceneSetup.ts (안개·조명·산수화 팔레트)
   │  ├─ CameraController.ts, TerrainMesh.ts, NatureMesh.ts (Instanced 나무·바위)
   │  ├─ hanok/
   │  │  ├─ HanokGenerator.ts   # 파라메트릭: 칸수·지붕형식 → PartSpec[]
   │  │  ├─ parts/*.ts          # 기단, 주춧돌, 기둥, 창방·보·도리, 서까래, 벽, 창호
   │  │  └─ roofs/*.ts          # choga, matbae, paljak
   │  ├─ BuildingVisual.ts      # PartSpec → 메시, 진행도에 따라 공개·트윈
   │  ├─ Scaffolding.ts, Tween.ts, Ghost.ts
   │  └─ VillagerVisual.ts      # 걷기·운반·망치질 애니메이션
   └─ ui/
      ├─ hanji.css, HUD.ts, BuildMenu.ts, BuildingPanel.ts, DebugPanel.ts
```

### 8-2. 핵심 데이터 구조
```ts
type ResourceId = 'wood'|'stone'|'clay'|'straw'|'rice'|'tile'|'coin';

interface StageDef { id: StageId; work: number; materials: Partial<Record<ResourceId, number>>; }
interface BuildingDef {
  id: string; name: string;
  footprint: [number, number];                 // 칸 (정면 x 측면)
  bayWidth?: number;                           // 칸 너비(m)
  roof: 'choga'|'matbae'|'paljak';
  stages: StageDef[];
  role: { type: 'hq'|'housing'|'production'|'storage'|'farm'|'military'; [k: string]: unknown };
  visual?: { extras?: string[] };              // 굴뚝, 가마, 깃발 등 추가 부재
}

// 렌더 쪽: 생성기가 뽑는 부재 명세 (로직과 무관, 결정론적)
interface PartSpec {
  stage: StageId; order: number;               // 단계 내 등장 순서
  kind: string;                                // 'pillar' | 'rafter' | 'tile' …
  geom: GeomKey; material: MatKey;
  matrix: Matrix4;                              // 최종 위치
  appear: 'rise'|'drop'|'tiltUp'|'grow'|'fade'; // 등장 트윈 종류
}

// 로직 쪽: 저장 대상 (순수 JSON)
interface BuildingState {
  uid: number; defId: string; owner: FactionId;
  x: number; z: number; rot: 0|1|2|3;
  stageIndex: number;
  stageWork: number;                           // 현 단계 누적 노동
  delivered: Partial<Record<ResourceId, number>>; // 현 단계에 반입된 자재
  workers: number[]; complete: boolean;
}

interface Modifier { key: string; op: 'add'|'mul'; value: number; source: string; }
// 예: { key: 'yield.rice', op: 'mul', value: 1.25, source: 'faction:honam' }
// 사용: mods.apply('yield.rice', base, ctx)

interface FactionController {
  placeBuilding(defId, x, z, rot): Result;
  cancelBuilding(uid): Result;
  assignWorker(villagerId, buildingUid): Result;
  recruit(trainingGroundUid, count): Result;
  moveSquad(squadId, x, z): Result;
}
```

### 8-3. 건설 진행 규칙
- 단계 진행률 = `min(stageWork / work, 반입자재비율)` — 자재가 30%만 들어왔으면 노동을 넣어도 30%에서 멈춘다(= "자재 부족").
- 전체 진행도 0~1 = 단계별 work 가중 합.
- `BuildingVisual`은 단계별 부재 목록을 `order`로 정렬하고 `floor(단계진행률 × 부재 수)`개를 공개, 새로 공개된 부재만 0.3~0.6초 트윈.
- 로직은 렌더를 모른다 → 저장/불러오기 시 상태만 복원하면 부재는 진행도로 즉시 재구성.
- 일꾼 상태 머신: `Idle → GoToStore → PickUp → Carry → DropOff → Work(망치질) → …`

### 8-4. 성능 방침
- 서까래·기와·볏짚 켜·나무는 InstancedMesh. 공개 개수는 `mesh.count` 조절, 트윈 중인 인스턴스만 행렬 갱신.
- 완공된 건물의 정적 부재는 지오메트리 병합으로 드로우콜 감소.
- 시뮬레이션은 고정 틱, 렌더는 보간.

---

## 9. 결정 기록
| 날짜 | 결정 | 이유 |
|------|------|------|
| 2026-12-19 | TypeScript 사용 | 데이터 정의(건물·팩션·수정자) 스키마를 타입으로 강제해 "파일 하나 추가" 확장 시 실수를 컴파일 단계에서 잡기 위함 |
| 2026-12-19 | Pages base 기본값 `/Lord/` (`VITE_BASE`로 변경) | 저장소 이름이 `Lord` |
| 2026-12-19 | 9단계 중 `complete`는 자동 단계 | 데이터 예시가 8단계이고 완공은 자재·노동이 없는 전환 연출이므로 |
| 2026-12-19 | (제안) 볏짚 = 논 수확 부산물, 흙 = 채석장 부산물 + 시작 비축량 | MVP 건물 목록에 흙·볏짚 생산처가 없음 — 확인 대기 |
| 2026-12-19 | (제안) 엽전 = 관아가 인구 기반으로 세금 징수 | 엽전 생산처가 없음 — 확인 대기 |
| 2026-12-19 | 맵 480m × 480m, 높이맵 격자 2m, 물 높이 0 | 건물 50채 + 자연물 수천 개가 들어가면서 저폴리 지형이 60fps를 유지할 크기 |
| 2026-12-19 | 지형: 가장자리 산맥(북쪽이 더 높음) + 중앙 평지 + 남북으로 흐르는 강 | 배산임수 지형. 시작 지점(맵 중앙) 반경 38m는 자연물을 비워 둠 |
| 2026-12-19 | 지형 높이 보간은 렌더 메시와 같은 삼각형 분할을 사용, 지면 피킹은 높이맵 광선 행진 | 건물·유닛이 지면에 정확히 붙고, 메시 레이캐스트보다 훨씬 쌈 |
| 2026-12-19 | 같은 시드 → 같은 맵 (`?seed=` 쿼리로 변경) | 저장 파일에 지형 대신 시드만 저장 |
| 2026-12-19 | 톤매핑 없음(NoToneMapping), 팔레트는 `render/palette.ts`에 집중 | 산수화풍 저채도 색을 그대로 유지 |
| 2026-12-19 | 안개·그림자 범위는 카메라 줌 거리에 따라 자동 조절 | 가까이선 선명, 멀리선 아련한 원근 표현 + 그림자 해상도 확보 |
| 2026-12-19 | 시뮬레이션 10Hz 고정 틱, 렌더는 매 프레임 | 배속·저장 재현성, 렌더와 로직 분리 |
| 2026-12-19 | 게임 이름을 「상량(上樑)」으로 변경 | 사용자 결정. 종도리를 올리는 순간 '上樑' 연출을 넣어 이름과 핵심 경험을 연결 |
| 2026-12-19 | 초가집 footprint를 [3, 2](정면 3칸 × 측면 2칸)로 | 예시의 [2, 3]은 측면이 더 깊은 집이 되어 '초가삼간'과 맞지 않음 |
| 2026-12-19 | 부재 등장 순서 = 단계 진행률 × 그 단계 부재 수 (`floor`) | 노동·자재가 진행률을 정하고, 화면은 그 진행률만 따라간다 → 로직과 렌더 완전 분리 |
| 2026-12-19 | 지붕은 평면 기준면 + '높이의 함수'인 곡선(초가 볼록·기와 오목) + '위치의 함수'인 추녀 들림 | 모든 지붕면이 추녀선에서 틈 없이 맞물리고, 맞배·팔작·우진각을 한 체계(rx, zg)로 표현 |
| 2026-12-19 | 지붕 켜(개판·적심·볏짚·암키와)는 높이 띠로 잘라 한 켜씩 덮음 | '아래에서 위로 덮여 올라감'을 모든 지붕 형식에 공통으로 구현 |
| 2026-12-19 | 투명도 트윈은 반투명 대신 디더링(점묘) 페이드 | 불투명 재질 그대로라 정렬 문제·그림자 문제가 없고 먹이 번지는 느낌 |
| 2026-12-19 | 비계·깃발은 진행률이 아니라 시간 기반으로 차례로 등장/철거 (`timed`) | 비계는 노동량과 무관한 가설재 |
| 2026-12-19 | 완공 후 0.8초 뒤 건물 전체를 정점색으로 구워 메시 1개로 병합 | 50채 완공 기준 드로우콜 1,586 → 120 |
| 2026-12-19 | 2단계는 '가상 인부'(DebugCrewSystem)가 자재·노동을 투입 | 실제 일꾼 운반(3단계)이 같은 `deliver`/`applyWork` 인터페이스로 대체 |
| 2026-12-19 | 짧은 자재 대기(1.2초 미만)는 '자재 부족'으로 표시하지 않음 | 단계 시작 직후 깜빡임 방지 |
| 2026-12-19 | 한지 UI 폰트는 시스템 명조체(Noto Serif KR → 나눔명조 → 바탕) 순서로 사용, 외부 폰트 로드 안 함 | 외부 의존 없이 Pages에서 바로 동작 |
| 2026-12-19 | (패치) 평면은 `entities/BuildingLayout.ts`가 계산하는 순수 데이터(칸 → 외곽선 → 기둥·벽면·마루 구역·소품·점유 칸) | 생성기·점유·고스트가 한 계산을 공유. 변형마다 좌표를 하드코딩하지 않고 `shape:'L'`·`openBay`를 일반 규칙으로 처리 |
| 2026-12-19 | (패치) ㄱ자 지붕은 '덩어리마다 지붕 1개 + RoofSet 골 자르기' (다른 지붕이 더 높은 영역을 면에서 빼냄) | 두 지붕이 서로 뚫지 않고 골에서 매끈하게 만남. 서까래·새끼줄·추녀도 같은 판정으로 잘라냄 |
| 2026-12-19 | (패치) 마루 `maru:{type:toet\|daecheong\|jjok\|none}`. 동바리·초석은 기둥 단계(기둥 뒤), 귀틀·마루널은 벽 단계(흙벽 뒤·창호 앞) | 실제 공정 순서. 기본값: 초가 → 툇마루, 기와 → 대청+툇마루. 제외 건물은 데이터에 `none`만 적음 |
| 2026-12-19 | (패치) 마루 목재 기본량 툇 {기둥 1, 벽 3}, 대청 {2, 6}, 쪽 {1, 1} — `maru.wood`로 덮어쓰기 | 마루가 있는 만큼 자재가 더 듦 |
| 2026-12-19 | (패치) 변형 `variants[{id,name,weight,plan,walls,maru}]` + 건물마다 `variantId`·`seed` 저장 | 같은 건물도 마을에서 다양하게. 시드로 볏짚 두께·새끼줄 간격·흙색·마루 길이가 달라짐 |
| 2026-12-19 | (패치) 초가집 3종: 일자집 60 / ㄱ자집 32(좌우 각 16) / 트인 집 8. 초가집 footprint [3,1], 칸 폭 [2.4, 2.6] | 초가삼간 일자집이 가장 흔하고 가운데 트인 집은 드묾 |
| 2026-12-19 | (패치) 소품 `props[{kind,x,z,from,stage,order,stock}]` — 파라메트릭 생성기, 기본은 완공 때 하나씩 등장 | 벌목장·채석장의 실루엣을 데이터로 구분. `stock`이 붙은 장작더미·돌무더기는 재고 비율로 개수가 바뀜(병합 제외) |
| 2026-12-19 | (패치) `bayWidths`(칸별 폭)·`openBays`(정면 개방, open / liftedDoors) | 관아 어칸을 넓히고 들어열개로 대청을 보이게. 다른 건물에도 재사용 |
| 2026-12-19 | (패치) 3단계의 '고스트 배치'를 앞당김: 2m 점유 칸 + 입구 앞 통로 예약, 경사·물·겹침 검사, R 회전 / Tab 변형 | ㄱ자 점유·회전 확인에 필요 (사용자 승인) |
| 2026-12-19 | (패치) 세이브 호환은 `migrateBuilding()` — `variantId` 없으면 첫 변형(일자집), `seed` 없으면 uid | 저장 시스템(6단계)이 생겨도 같은 함수로 불러옴 |
| 2026-12-19 | (패치) 개발자 도구에 '건물 갤러리'(모든 건물·변형 한 줄 + 진행도·재고 슬라이더) | 단계·변형·소품을 한눈에 검수 |
| 2026-12-19 | (패치2) 문 규칙을 한 곳(`resolveDoors`/`doorBays`)에 모으고, 마루는 그 결과로 계산: 툇마루 칸에 문 칸을 항상 포함, 그래도 빈 문 앞엔 쪽마루 | 문과 마루를 따로 하드코딩하지 않는다. "마루가 켜진 건물의 모든 문 앞에는 마루" |
| 2026-12-19 | (패치2) `validateDoorMaru()` — 모든 건물·변형 × 시드 10개 검사, 갤러리 열 때 자동 실행 (콘솔 경고) | 규칙 위반을 개발 중 바로 발견 |
| 2026-12-19 | (패치2) 가운데 트인 집의 트인 칸 = 앞뒤로 트인 마루(대청식). 툇마루가 트인 칸 앞도 지나가 끊기지 않음 | 흙바닥 대신 양쪽 방채를 마루로 잇는다 (지난 패치 결정 변경) |
| 2026-12-19 | (패치2) ㄱ자/ㄴ자 = wingSide 좌/우. 몸채 5칸(가운데 칸 3.0m에 문, 마당 쪽) + 날개 2칸 → 긴 쪽 ≈ 짧은 쪽의 1.6배. 변형별 `bay`·`bayWidths.wing` | 긴 쪽 가운데 칸이 정확히 중심에 오도록 [2.6, 2.6 \| 3.0 \| 2.2, 3.0(모서리)] |
| 2026-12-19 | (패치2) 변형 id 변경은 `aliases`로 호환 (giyeok_l → nieun) | 예전 세이브의 ㄱ자(왼쪽) 집이 그대로 ㄴ자집으로 |
| 2026-12-19 | (패치2) 초가 비율 상수 `CHOGA_STYLE` (types.ts): 칸 [2.4, 2.3], 기둥 2.8, 물매 0.6, 처마 1.0 + 마루 밖 0.5, 볏짚 두께 ×1.3. 초가집 측면 2칸으로 복귀 (footprint [3,2]) | 지난 패치에서 측면을 1칸(2.6m)으로 줄인 것이 '쪼그라든' 원인. 정면 지붕:몸채 ≈ 1.1 : 1 (일자) / 0.9 : 1 (ㄱ자) |
| 2026-12-19 | (패치2) 기와집 `sizeScale: 1.1` (관아·창고) — `resolveSpec`에서 칸 폭·기둥·기단·처마·마루·소품 위치에 곱함, 부재 굵기는 그대로 | 메쉬 확대가 아니라 데이터 확대라 서까래 간격·점유 격자가 어긋나지 않는다 |
| 2026-12-19 | (패치2) 돌계단이 있는 면에는 댓돌(발판)을 두지 않는다 | 관아 계단 앞 발판 제거 |
| 2026-12-19 | (패치2) 채석장 시안 3개를 갤러리에 띄움 → **채석장 재설계로 폐기** (변형별 `props` 기능은 유지) | 사용자가 '석재 헛간 + 채석 터'로 다시 정의 |
| 2026-12-19 | ~~(채석장) 채석장 = 석재 헛간(본체, 9단계) + 채석 터(소품).~~ → 아래 '채집 거점'으로 대체 (헛간 본체는 유지) 헛간: 정면 3칸·측면 1칸, 굵고 짧은 기둥(1.75m), 낮은 처마, 정면 트임, `maru: none` | 벌목장(길고 가벼운 목재 헛간)과 실루엣 구분. 출입문이 없어 문 앞 마루 규칙 대상 아님 |
| 2026-12-19 | (채석장) `visual.wallBase {height, course}` — 벽 아래쪽 막돌 쌓기. 벽 단계에서 하방 다음, 외엮기·흙벽 전에 모든 면을 한 켜씩 돌아가며 쌓고(order 5000 + 켜×800), 흙벽은 그 위만 | 다른 초가와 구분되는 특징. 범용 필드라 다른 건물에도 쓸 수 있다 |
| 2026-12-19 | (채석장) 임시 저장은 역할 데이터 `role.buffer {resource, capacity}` + 건물 상태 `buffer` | 채석장 전용 코드 없음. 벌목장도 같은 방식으로 목재 임시 보관 가능 |
| 2026-12-19 | (채석장) `stock` 소품은 건물에 buffer가 있으면 그 건물 저장량을 따른다 (비면 받침목만). 가득 차면 '저장 공간 가득 참' 라벨 | 헛간 안 석재 더미 = 실제 저장량 |
| 2026-12-19 | (채석장) HUD 총량은 창고 몫만, 임시 저장량은 괄호로 따로 ("석재 0 (+채석장 6)") | 창고 재고와 섞지 않는다 |
| 2026-12-19 | ~~(채석장) 배치 조건 `placement {near:{kind:'rock', radius:10}, orSlope:0.32, yardSlope:0.95, faceNearest, message}` | 바위 노드나 산비탈 근처에만. 작업 터(yard 소품) 칸은 경사 한도 완화, 터 높이는 본체 칸으로. 고스트 기본 회전은 작업 터가 가장 가까운 바위를 향함 (R로 바꾸면 수동)~~ → 폐기: 채집 거점은 어디든 지을 수 있다 |
| 2026-12-19 | (채석장) 소품 `onFloor`(기단 위에 놓기), 새 소품 sleepers·toolStone·stretcher | 헛간 안 받침목·석재, 연장 (rubble·cliff·wedgedBoulder는 채석 터와 함께 삭제) |
| 2026-12-19 | ~~(채석장) 일꾼(채석·운반)·창고 재고·`allowDirectPickup`은 3단계로 미룸~~ → 아래 '채집 거점'에서 구현 | 사용자 결정: 이번에는 건물만 구현. 패널의 채석 인원·운반은 '일꾼이 아직 없음'으로 표시 |
| 2026-12-19 | (채석장) 예전 채석장(variantId cliff/pit/outcrop/없음) → 새 모델(base)로 다시 생성, 진행 단계 유지, 저장량은 용량으로 자름 | `resolveVariant` 폴백 + `migrateBuilding` |
| 2026-12-19 | **(채석장 재설계) 석재 저장 헛간 + 채집 거점.** 채석 구덩이·절벽·작업 터 소품과 배치 조건(`placement`, yard, faceNearest)을 모두 삭제. 헛간 앞·옆에 연장 소품: 받침돌(정·쐐기·쇠메), 지게 3, 들것, 삼각 지주(돌 없이 서 있음, `load` 파라미터), 반쯤 깬 돌 2 — 완공 때 하나씩 | 돌은 근처 바위(자원 노드)에서 일꾼이 캐 온다. 채석장은 어디든 지을 수 있다 |
| 2026-12-19 | 역할 `gather {node, output, maxWorkers, workTime, carry, nodeLimit, workArea:{defaultRadius}, buffer}` — 채석장은 `node:'rock', output:'stone', maxWorkers 4, workTime 6, carry 2, nodeLimit 2, defaultRadius 25, buffer 12` | 채석장 전용 코드 없음. 벌목장도 `node:'tree'`로 같은 시스템을 쓸 수 있다 |
| 2026-12-19 | 건물 상태 `assigned`(배정 인원), `workArea {center, radius}`(없으면 건물 위치 + 기본 반경, 예전 세이브도 이 기본값), `store`(창고 재고). `GameState.nodes`(남은 양 `amount` 저장), `units`, `faction` | 모두 순수 JSON — 저장 대상 |
| 2026-12-19 | `GatherSystem`: 배정 인원만큼 일꾼 생성(인구 연결은 4단계). idle → 구역 안 가장 가까운 남은 노드(노드당 `nodeLimit`명) → 걷기 → 망치질 `workTime` → 노드 −carry → 지게에 지고 귀환 → buffer → 반복. 구역에 노드 없음 → 건물 앞 대기('바위 없음'), 가득 참(들고 오는 몫까지 예약) → 대기('가득 참'). 구역이 줄면 밖 노드에서 일하던 일꾼도 손을 놓는다 | 걷기는 지형 위 직선 (길찾기는 나중) |
| 2026-12-19 | 노드는 `max` 대비 남은 양으로 4단계(`ECONOMY.nodeShrinkSteps`) 작아지고 0이면 사라진다 (`node:changed` → NatureMesh.setAmount) | 캔 흔적이 보인다 |
| 2026-12-19 | `HaulSystem`: 창고 역할 `haulers 2, haulCarry 4`. 운반 일꾼이 가장 많이 쌓인(이미 가는 몫 제외) 임시 저장 건물에서 창고 `store`로 나른다. 할 일이 없으면 창고 앞 대기 | 채석장이 가득 차 멈췄다가 운반 후 다시 나간다 |
| 2026-12-19 | `data/economy.ts` `allowDirectPickup = false` — 건설은 창고에서만 자재를 꺼낸다 ('자재 자동 공급'을 끄면 가상 인부가 창고 재고를 쓴다) | 임시 저장 건물은 창고가 아니다 |
| 2026-12-19 | HUD 총량 = 완공된 창고 `store` 합. 임시 저장은 괄호로 ("석재 12 (+채석장 4)"), 0이면 숨김 | |
| 2026-12-19 | 세력 수정자 최소 구현: `data/factions/*` `{key, op:'mul'|'add', value}`, `FactionController.apply(key, base)`. 키 `yield.<자원>`(작업 시간을 나눔 = 속도), `carry.<자원>`(한 번에 지는 양). 해서: `yield.stone ×1.25`, `yield.tile ×1.25` | 수치는 모두 수정자를 거친다. 개발자 도구에서 세력 선택 |
| 2026-12-19 | `FactionController.setWorkArea(buildingId, center, radius)` + 이벤트 `workArea:changed`. 개발자 도구에 선택 건물 반경 입력 (구역 중심을 옮기는 UI는 나중) | 플레이어 지시는 상태 변경 + 이벤트로 |
| 2026-12-19 | 고스트: 채집 건물이면 기본 반경 원을 지형 위에 옅게 그리고 구역 안 바위 위에 작은 표식. 선택한 채집 건물도 실제 구역을 같은 방식으로 표시 (`render/AreaRing`) | |
| 2026-12-19 | 일꾼 렌더: 부위별 InstancedMesh 8개(몸·머리·패랭이·다리·팔·쇠메·지게·짐). 시뮬레이션 위치를 매 프레임 부드럽게 따라가고 걷기·망치질·지고 가기 자세. 일할 때는 지게를 옆에 세워 둔다 | 일꾼 수와 무관하게 드로우콜 8 |
| 2026-12-19 | 건물 패널은 내용이 바뀔 때만 다시 그린다 (+/− 버튼이 0.12초마다 갈아 끼워지지 않게), 버튼은 위임 이벤트 | |
| 2026-12-19 | 건물 갤러리를 여는 동안은 운반을 멈춘다 (저장량 슬라이더가 그대로 보이게) | 디버그 전용 |

## 10. 진행 현황
| 단계 | 상태 | 비고 |
|------|------|------|
| 1. 기반 | 완료 | 지형·강·자연물, RTS 카메라, HUD 틀, 배포 워크플로 |
| 2. 건설 시스템 | 완료 (+ 패치: 마루·변형·소품·관아 정면·고스트 배치) | 파라메트릭 한옥 생성기(초가·맞배·팔작), 9단계 부재 등장, 비계, 상량·완공 연출, 연기, 자재 더미, 건물 패널, 개발자 도구(1×/5×/20×, 단계 이동) |
| 3. 배치와 자원 | 대기 | |
| 4. 경제 루프 | 대기 | |
| 5. 팩션과 군사 뼈대 | 대기 | |
| 6. 마무리 | 대기 | |

## 11. 건설 시스템 구조 (2단계)

```
data/stages.ts              9단계 정의 (이름·한자·설명)
data/buildings/*.ts         건물 정의 (파일 하나 = 건물 하나, Registry가 자동 수집)
systems/ConstructionSystem  규칙: deliver(자재) / applyWork(노동) / skipTo / progress
systems/DebugCrewSystem     2단계 임시: 가상 인부가 자재·노동 투입
entities/BuildingLayout.ts  평면 계산 (변형 → 외곽선·기둥·벽면·마루·소품·점유)
systems/Occupancy           2m 점유 칸, 배치 검사
render/hanok/roof.ts        지붕 골격 (면, 추녀, 박공, 곡선, 높이 띠, RoofSet 골 자르기)
render/hanok/maru.ts        마루 (동바리·귀틀·우물마루)
render/hanok/props.ts       소품 생성기
render/Ghost.ts             배치 고스트 + 점유 칸 표시
ui/PlacementTool            배치 입력 (R 회전, Tab 변형)
render/hanok/HanokGenerator 칸 수 + 지붕 형식 → PartSpec[] (stage, order, 등장 연출)
render/BuildingVisual       PartSpec → InstancedMesh, 진행률에 맞춰 공개·트윈, 완공 후 병합
render/BuildingRenderer     게임 상태 ↔ 장면 동기화, 선택, 라벨, 연기
ui/BuildingPanel            단계 목록·진행률·필요 자재·투입 인원
ui/ConstructionDebug        배속·인부·자재 공급·단계 이동·건물 생성
```

### 단계별 부재
| 단계 | 부재 (등장 순서) | 연출 |
|------|------------------|------|
| 터 닦기 | 흙 고르기(가운데→바깥 3×3) → 말뚝 8개와 새끼줄 | 흙이 솟아오름, 말뚝이 박힘 |
| 기단 | 켜마다 네 변을 따라 돌 한 개씩 → 속채움 흙 → 계단/댓돌 | 돌이 내려앉음 |
| 주춧돌 | 기둥 자리마다 덤벙주초 | 내려앉음 |
| 기둥 | 둘레를 따라 하나씩 → 마루 동바리 초석·동바리 | 바깥으로 누운 채 주춧돌을 축으로 일어섬 (이때 비계 설치) |
| 뼈대 | 창방 → 대들보 → (충량) → 동자주·종보 → 대공 → 주심도리 → 중도리 → **종도리(上樑)** | 위에서 내려앉음 |
| 서까래 | 추녀 → 서까래(가운데에서 바깥으로, 앞뒤 번갈아) | 경사를 따라 미끄러져 들어옴 |
| 벽 | 하방 → 외엮기(세로·가로 욋가지) → 흙벽 바르기 → 마루 귀틀(장귀틀·동귀틀) → 마루널(한쪽 끝부터 한 장씩) → 댓돌(돌계단 있는 면은 생략) → 창호(문얼굴·창호지·띠살, 들어열개) → 굴뚝 | 벽이 아래에서 위로 발라짐 |
| 지붕 | 개판 → 적심·보토 → 볏짚 켜/암키와 켜+수키와 → 용마름/마루·박공 | 아래 켜부터 위로 |
| 완공 | 비계 철거, 굴뚝 연기, 현판, 소품(장작더미·덕·모탕·돌무더기·작업대·지게·깃대·박석) 하나씩 | 시간 기반 |

소품 중 `stage`를 지정한 것(벌목장 통나무 더미, 채석장 원석, 채석장 차양의 기둥·지붕)은 그 단계에서 등장한다.
