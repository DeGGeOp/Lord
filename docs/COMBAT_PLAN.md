# 전투 계획 (군사 2단계 이후)

군사 1단계(연무장·포졸·부대 이동)에서는 **전투 판정이 없다.** 자리만 만들어 두었다.

- 시스템 자리: `src/systems/CombatSystem.ts` — `findEnemy · engage · strike · morale · end`가 빈 함수. `enabled = false`.
- 사건 자리: `EventBus`의 `combat:started · combat:damage · combat:morale · combat:routed · combat:ended`.
- 능력치: `src/data/units.ts` (공격·방어·사기·체력·속도·닿는 거리·부대 최대 인원). 값은 늘 수정자를 거친다:
  `unit.<능력치>` → `unit.<병종>.<능력치>` (`MilitarySystem.stat`). 영남 `unit.podol.attack` ×1.3이 이미 들어가 있다.
- 사람 상태: `u.soldier = { squad, morale, hp }` (저장됨). 부대: `state.squads` (저장됨).

## 이전 프로젝트에서 옮길 것 (docs/PORTING_NOTES.md 다시 읽고 정한 것)

| 원본 | 1단계에서 | 2단계 이후 |
|------|-----------|------------|
| 대형 (`units/Formation.ts`) | **옮김**: `MilitarySystem.slots` — 앞줄 중앙·방향·폭으로 가로 대열/사각 대열 자리. 코드를 붙이지 않고 우리 상태(순수 JSON 부대)에 맞춰 새로 씀 | 장애물 피해 빈자리 찾기(점유·충돌체), 지형 높이 반영 |
| 선택·드래그 지시 (`core/PointerInput.ts`, `Picking.ts`) | **옮김**: `ui/SquadInput.ts` — 왼쪽 끌기 상자 고르기(Shift 더하기), Ctrl+A, 오른쪽 클릭 이동, 오른쪽 끌기로 앞줄 폭·방향. 도구(배치·길·부지)가 켜져 있으면 끼어들지 않고, 카메라 오른쪽 끌기는 부대를 골랐을 때만 막는다 (`CameraController.rightHook`) | 지시 표식·경로 선(`OrderFx`·`Markers`) — 지금은 디버그 '부대 이동 경로 보기'가 대신 |
| 깃발·문장 (`ui/Flags.ts`, `units/Heraldry.ts`) | **옮김(단순)**: 부대 위 HTML 깃발 — 병종 아이콘·인원·사기 막대·체력 막대, 누르면 고르기. 포졸 가슴의 둥근 세력 문양은 외형 데이터(extras `emblem`) | 세력 색 캔버스 깃발, 관아 깃대와 같은 문양 |
| 전투 (`combat/*`) | 자리만 | 근접(당파 찌르기 = 훈련 동작 `thrustPose` 재사용) 판정을 우리 10Hz 틱으로. 앞줄끼리 짝짓기 → 찌르기 주기마다 `strike` |
| 피격·사망 동작 (`animations/attacks·death·reactions`) | 없음 | 같은 골격(Rig)이라 클립을 옮기기 쉬움 — `render/people/dutyPoses.ts` 옆에 |
| 적 AI (`ai/EnemyAI.ts`) | 없음 | 도적·왜구 같은 마을 밖 무리부터. 명령은 플레이어와 같이 `FactionController`를 거친다 |

## 2단계 순서 (안)
1. 적 무리 데이터(`data/raiders.ts`)와 등장 규칙 — 마을 밖에서 나타나 창고 쪽으로
2. `findEnemy`: 부대 중심 거리 + 닿는 거리, `engage`: 앞줄끼리 짝
3. `strike`: 공격 − 방어(최소 1) × 무작위 폭, 체력 0이면 쓰러짐(사람 제거는 하지 않고 '다침' → 집에서 회복)
4. `morale`: 피해·옆 부대 패주·교관(지휘관) 근처 보너스, 0이면 패주(연무장으로 도망)
5. 깃발 막대·패널에 반영, 저장 필드 추가(교전 상태는 저장하지 않고 불러오면 풀린다)
