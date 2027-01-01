# 구조 안내 (ARCHITECTURE)

코드를 처음 여는 사람이 "어디를 고쳐야 하나"를 찾기 위한 문서다. 무엇을 왜 정했는지는 `GAME_DESIGN.md` §9 결정 기록에, 데이터만 더하는 방법은 `DATA_GUIDE.md`에 있다.

## 1. 폴더

| 폴더 | 하는 일 | 지킬 것 |
|---|---|---|
| `src/data/` | 숫자와 정의 전부 (건물·자원·병종·지역·균형 값·단축키·길잡이 글) | 계산하지 않는다. 새 숫자는 여기에 |
| `src/entities/` | 게임 물건의 모양새(저장되는 형식)와 순수한 도형 계산 | Three.js 금지 |
| `src/systems/` | 마을 안 규칙. 한 틱(0.1초)마다 돈다 | Three.js·화면 코드 금지, `Math.random` 금지 |
| `src/campaign/` | 팔도 전략: 다른 고을의 간추린 셈, 외교, 출정, 포위, 자동 전투 | 위와 같다. 화면 없이 10년을 돌릴 수 있다 |
| `src/core/` | 게임 고리, 이벤트, 상태, 저장, 설정, 글쇠, 난수 | |
| `src/world/` | 마을 지형·자연물 만들기 | |
| `src/lobby/` | 수묵화 로비: 게임 본편 없이 따로 뜬다. 땅·구름 그리기, 단계 고르기, 지역 선택으로 이어지는 전환 | |
| `src/korea/` | 한반도 한 장의 땅(읽기·그리기), 이웃 고을 모습, 지도 보기 | |
| `src/render/` | Three.js 그리기. 상태를 읽기만 한다 | |
| `src/ui/` | 한지 화면, 도구(길·부지·배치·성벽) | 상태는 `FactionController`로만 바꾼다 |
| `src/audio/` | 소리 합성과 재생 | |
| `src/debug/` | 무결성 검사, 비교 그림, 성능 장면. 쓸 때만 읽는다 | |
| `src/main.ts` | 모두 만들어 서로 잇는 곳. 시험 장면도 여기 있다 | |
| `scripts/` | 브라우저로 돌리는 시험 | |
| `tests/` | 단위 시험과 기준 그림 | |

표의 금지 항목은 `tests/code.test.ts`가 검사한다.

## 2. 한 틱의 흐름

```
Game.loop (화면 한 장마다)
 ├─ 밀린 시간만큼 stepOnce(0.1초)를 되풀이 (배속 = 되풀이 수)
 │    └─ 등록한 차례대로 system.update(dt)
 │         숲·구덩이 → 충돌체 → 이동 → 건설 → 광산 → 노동 배정 → 건설 일꾼
 │         → 채집·운반·농사 → 가구·물·식량 → 생태 → 서당·연구 → 군사·전투
 │         → 성벽·공성 → 경보·도적·왜구 → 신분·땅 → 조언 → 과거·관직
 └─ frame(지난 시간, 보간값): 카메라, 사람 자세, 건물 등장, 패널
```

- 차례는 `main.ts`의 `game.addSystem` 순서다. 앞 시스템이 정한 값을 뒤가 읽는다.
- 한 시스템이 오류를 내도 나머지는 계속 돈다. 오류는 `game.onError`로 모인다.
- `game.advance(초)`는 화면 없이 셈만 앞으로 돌린다. 시험이 쓴다.

## 3. 자료의 흐름

```
플레이어 입력 ─┐
               ├→ FactionController ─→ systems ─→ GameState ─→ render / ui (읽기만)
AI 세력 ───────┘                          └─→ EventBus ─→ 소리 · 알림 · 화면 갱신
```

- **`GameState`** 는 순수한 값만 담는다. 그대로 저장할 수 있어야 한다. Three.js 물체나 함수를 넣지 않는다.
- **`FactionController`** 는 상태를 바꾸는 명령의 문이다. 짓기·길·부지·일꾼·땅·서당·관직은 `village`, 군사는 `military`, 성벽은 `fort`, 공성은 `siege`, 비탈은 `earth` 묶음으로 이어져 있다. 돌려주는 글은 "안 되는 까닭"이고 `null`이면 된 것이다. `apply(열쇠, 기본값)`은 세력·연구 수정자를 곱한다.
- **`EventBus`** 는 "일어난 일"을 알린다. 규칙을 이벤트에 숨기지 말고, 그리기·소리·알림에 쓴다. 이벤트 이름과 내용은 `core/EventBus.ts`의 `GameEvents`에 적혀 있다.
- **난수**: 규칙은 `core/simRng`의 `simRandom()`만 쓴다. 상태가 저장되므로 같은 시드와 같은 명령이면 같은 결과가 난다. 꾸밈(입자, 소리)은 `Math.random`을 써도 된다.

## 4. 달력과 시간

하루는 실제 720초(보통 속도), 한 철 30일, 한 해 120일이다. 한 해에 한 살을 먹는다. 날수는 `data/calendar.ts`, 하루 길이는 `data/daynight.ts`에 있다. `state.time`은 처음부터 흐른 날(소수)이다.

## 5. 자세한 셈과 간추린 셈

고을은 두 가지로 셈한다.

| | 자세한 셈 | 간추린 셈 |
|---|---|---|
| 대상 | 플레이어가 지금 있는 고을 하나 | 나머지 고을 전부 |
| 단위 | 사람 한 명, 0.1초 | 사람 수와 자원 양, 한 시간·하루 |
| 코드 | `systems/` | `campaign/sim.ts` (값: `data/ai/abstract.ts`) |
| 저장 | `GameState` 전체 | `CampaignState.regions[]`의 `RegionSim` |

- 고을을 옮기면 지금 고을을 저장하고(`region:` 칸) 화면을 다시 읽어 새 고을을 세운다. 간추린 고을에 처음 들어가면 사람 수·건물 목록·자원으로 마을을 만든다.
- 다른 고을 전투는 `campaign/battle.ts`의 자동 전투로 끝난다. 이웃 고을은 지도 위에 보이지만 사람 하나하나까지 셈하지는 않는다.
- 두 셈의 양이 벌어지지 않게 하는 비교 값은 `docs/BALANCE.md`에 있다.

## 6. 저장

```
serialize(state) → SaveData(JSON) → writeSlot → IndexedDB
                                      칸 하나 = 지금 고을 + 다른 고을들 + 요약(날짜·사람 수)
```

- 한 칸의 세 조각은 거래 하나로 바꾼다. 중간에 끊기면 예전 저장이 남는다.
- 자동 저장은 세 칸을 돌아가며 쓴다. 철이 바뀔 때, 그리고 실제 10분마다.
- 형식 번호는 `core/Save.ts`의 `SAVE_VERSION`이다. 형식을 바꾸면 번호를 올리고, `deserialize`에서 없는 값을 채운다. `npm run test:sim`이 왕복을 검사한다.
- 바뀌지 않은 땅은 저장하지 않는다. 지역·지도 크기·시드로 다시 만들고, 손댄 나무·바위와 깎은 땅만 저장한다.
- 내보낸 파일(`.sangryang`)은 같은 내용을 파일 하나로 묶은 것이다.

## 7. 그리기

- 같은 모양은 `InstancedMesh` 하나로 그린다. 사람은 `render/people`, 건물은 `render/BuildingRenderer`(멀면 겉모양별 묶음), 자연물은 `render/NatureMesh`.
- 건물 모양은 `render/hanok/HanokGenerator`가 부재 목록(`PartSpec[]`)으로 만든다. 부재마다 공정 단계와 차례가 있어서 진행률대로 하나씩 나타난다.
- 건물 모양은 세 가지다. 95m까지는 부재를 합친 것, 200m까지는 밖에서 보이는 면만 남긴 것, 그 너머는 지붕·벽·기단만(`render/hanok/farShape`). 뒤의 둘은 `render/FarBuildings`가 `BatchedMesh` 두 묶음으로 그린다. 먼 모양은 `BuildingRenderer.makeFar`가 한 장에 2ms씩 나눠 만들고, 될 때까지는 가까운 모양을 쓴다.
- 그림자는 `render/ShadowPass`가 두 장에 한 번 그린다. 그리는 동안만 먼 건물·사람을 더 간단한 모양으로 바꾼다. 같은 일을 할 것은 `casters`에 넣는다.
- 공성 장비처럼 조각이 많은 것은 `render/SceneBatch`로 한 번에 그린다. 새 재질·묶음 짝이 생기면 `render/ShaderWarm`에도 더한다.
- 자동 화질은 `core/AutoQuality`가 단계만 정하고(그리기를 모름, 시계는 밖에서 받음), `main.ts applyDisplay`가 값을 입힌다. 단계 값과 판정 기준은 `data/display.ts AUTO_QUALITY`. 화면 시험은 `openGame`이 화질 '높음'으로 고정한다.
- 거리와 화질 값은 `data/renderLod.ts`, `data/display.ts`.

## 8. 입력

- 화면의 창과 단추는 `ui/frame.ts`의 가운데 16:9 틀 안에 둔다. 크기는 1920×1080 기준으로 `data/layout.ts`에 적고, 틀이 배율을 css 변수(`--s` 아래쪽, `--st` 위쪽 상자, `--ui` 글 창)로 준다. 글자는 `max(Npx, calc(12px / var(--배율)))`로 12px 아래로 내려가지 않게 한다.
- 자리: 위 왼쪽 자원 막대, 위 오른쪽 날짜와 배속, 그 아래 오른쪽 줄(`UiFrame.right`: 길잡이·지난 소식·공성 창), 가운데 위 줄(`UiFrame.mid`: 경보·색 풀이·알림), 왼쪽 건물·부지·성벽·다리 창, 아래 둥근 단추와 선택 창, 오른쪽 아래 작은 지도.
- 둥근 단추의 창은 `main.ts openMenu()`가 한 번에 하나만 연다. 선택 창의 항목은 `data/pickMenu.ts`와 건물 정의에서, 사전의 글은 `data/book.ts`가 데이터 정의에서 만든다.
- 글쇠는 `data/keys.ts` 표 하나에만 있다. 코드에서는 `isKey(e, 'rotate')`처럼 이름으로 묻는다.
- 도구는 한 번에 하나만 켜진다. `main.ts`의 `TOOLS` 목록과 `dropTools()`가 맡는다.
- Esc는 도구 → 창 → 고른 것 → 멈춤 메뉴 차례로 하나씩 닫는다.

## 9. 시험

| 명령 | 내용 | 걸리는 때 |
|---|---|---|
| `npm test` | 린트, 빌드, 단위, 통합, 건물·사람 모양 | 고칠 때마다 |
| `npm run test:e2e` | 화면 조작, 로비, 한반도, 지도 크기, 길잡이, 화면 배치(`--part look`), 마우스로 짓기(`--part hands`) | 화면을 고쳤을 때 |
| `npm run test:visual` | 모양 검사 전부와 기준 그림 비교 | 모양을 고쳤을 때 |
| `npm run test:budget` | 횟수 예산: 그리기 호출, 삼각형, 한 틱 길찾기 칸, 다시 만든 부지, 시작한 뒤 새 셰이더 (`data/perfBudget.ts`) | 그리기·길찾기·부지를 고쳤을 때. 배포 전에는 늘 |
| `npm run test:perf` | 성능 장면 (시간·메모리는 막지 않고 표로만) | 패치마다 표를 보고서에 붙인다 |
| `npm run test:soak` | 오래 돌리기 (장부, 멈춤, 메모리) | 규칙을 고쳤을 때 |

모양을 일부러 바꿨다면 `node scripts/visual.cjs --part sheets --update`로 기준 그림을 새로 만든다. 로비 배경을 바꿨다면 `npm run lobby:still` 뒤 `--part lobby --update`.
