# 이전 프로젝트 이식 메모

이전 프로젝트(전투 게임, 동글동글한 병정 수백 명)에서 **무엇을 가져왔고 무엇을 가져올 수 있는지** 정리한다.
원본 저장소는 이 저장소에 넣지 않았다(서브모듈·복사 없음). 이식할 때는 코드를 붙여 넣지 말고, 아래 메모를 보고
우리 구조(`systems / entities / data / render / ui`, 순수 JSON 상태, 데이터 주도)에 맞게 새로 쓴다.

## 1. 이미 이식한 것 (백성 캐릭터 패치)

| 원본 | 우리 쪽 | 바꾼 점 |
|------|---------|---------|
| `units/Stickman.ts` 관절 계층·비율 | `render/people/Rig.ts` | 치수를 `BODY` 상수로 정리. 옷 부위는 골격에서 분리(`garments.ts`). 어린이는 `scale`·`headScale` |
| `units/Pose.ts` 자세 채널·`applyPose` | `render/people/Pose.ts`, `Rig.applyPose` | 채널 이름·회전 순서 규약은 그대로, 무기·말 관련 채널 제거 |
| `animations/Clip.ts` 키프레임·이징, `locomotion.ts`·`idle.ts` | `render/people/anim.ts` | 반복 클립(`sampleLoop`)만. 일하는 동작(망치·괭이·도끼·돌 캐기), 뛰기, 나르기 덧씌우기는 새로 작성 |
| `units/Materials.ts` 흰 재질 + 인스턴스 색 | `render/people/fabric.ts` | 직물(캔버스 평직 텍스처)·매끈 재질 2개만 |
| `render/SoldierRenderer.ts` 견본 골격 → InstancedMesh, 거리별 장식 생략·자세 간격, 화면 밖 제외 | `render/people/PeopleRenderer.ts`, `PeopleView.ts` | 견본 키 = 외형×연장×지게×짐×나르는 방식. 시뮬레이션(10Hz) ↔ 프레임 보간은 `PeopleView` |

## 2. 가져올 수 있는 시스템

난이도: 하(그대로 옮겨 쓰기 쉬움) · 중(구조를 바꿔야 함) · 상(설계부터 다시)

| 시스템 | 원본 | 하는 일 | 우리 게임에서 쓸모 | 난이도 | 바꿀 점 |
|--------|------|---------|--------------------|--------|---------|
| 공간 해시 | `core/SpatialHash.ts` (75줄) | 균일 격자, 매 프레임 clear→insert, 반경 질의. 키를 숫자 하나로 합쳐 할당을 줄임 | **높음.** 사람 수백 명의 근처 찾기(비켜 걷기, 가까운 일꾼 고르기), 노드 검색 | 하 | `position {x,z}` 대신 우리 `UnitStateData {x,z}`를 받게. 시스템 틱(10Hz)마다 갱신 |
| 길찾기 | `core/Pathfind.ts` (231줄) | 지형 칸 격자 A*, 경사·지형 비용, 장애물 칸 제외, 직선이면 생략, 시야 기준 웨이포인트 단순화 | **높음.** 지금 일꾼은 직선으로 걷는다(물·건물 관통). 길·다리가 생기면 필요 | 중 | 우리 `Terrain`(cell 2m, `isWater`, `slopeAt`)과 `Occupancy`(건물 칸)를 비용표로. 길 칸은 비용을 낮게. 결과를 유닛 상태에 웨이포인트로 저장(순수 JSON) |
| 장애물 | `core/Obstacles.ts` | 바위·나무 원형 충돌체, 작은 바위는 밟고 넘음 | 중간. 길찾기와 함께 | 중 | 우리 `state.nodes`(남은 양 0이면 제외)에서 만든다 |
| 능력치 보정 | `tech/StatModifier.ts` | 기본값 × (1 + 가산 비율 합), 출처별 보정 | 중간. 우리 `FactionController.apply`가 이미 같은 역할 | 하 | 출처(세력·기술·장수) 목록을 합치는 방식만 참고. 키는 `yield.<자원>` 같은 문자열 그대로 |
| 대형 | `units/Formation.ts` (140줄) | 직사각형 대형 슬롯, 앞줄 중앙·방향·열 수, 장애물 피해 빈자리 | 5단계(군사 뼈대)에서. 징집병 정렬, 행렬 | 하 | 높이는 우리 `terrain.heightAt`, 빈자리는 `Occupancy` |
| 선택·드래그 지시 | `core/PointerInput.ts`, `Picking.ts` | 드래그 박스 선택, 우클릭 드래그로 대형 폭·방향 지정 | 5단계. 지금은 건물 선택만 | 중 | 우리 `PlacementTool`·`CameraController` 입력과 충돌하지 않게 모드 분리 |
| 지시 표시 | `render/OrderFx.ts`, `Markers.ts` | 이동 지점 표식, 경로 선, 선택 원 | 낮음~중간. 채집 구역 중심 옮기기 UI에 표식 재사용 | 하 | 우리 `AreaRing`과 합치기 |
| 깃발·문장 | `ui/Flags.ts`, `units/Heraldry.ts` | 부대 깃발 캔버스 생성 | 5단계. 세력 깃발(관아 깃대 소품) | 하 | 세력 데이터(`data/factions`)의 색을 쓴다 |
| 지형 툴팁 | `ui/TerrainTip.ts`, `TerrainText.ts` | 마우스 아래 지형 종류·효과 표시 | 낮음. 디버그 '지면' 표시가 대신함 | 하 | 지형 효과가 생기면 |
| 배치 구역 | `battle/deploy.ts`, `render/DeployZone.ts` | 전투 전 배치 가능 영역 | 거의 없음 (전투 전용) | — | — |
| 전투 | `combat/*` (근접·원거리·돌격·창벽), `animations/attacks·death·reactions` | 부대 간 교전, 피격·사망 동작 | 5단계 이후. 지금 범위 밖 | 상 | 같은 골격이라 동작 클립은 옮기기 쉬움. 판정은 우리 틱 구조로 다시 |
| 적 AI | `ai/EnemyAI.ts` | 부대 단위 목표 선택·이동 | 5단계 이후 | 상 | 도시 건설 AI와는 성격이 다름 |
| 화질 설정 | `core/Settings.ts` (128줄) | 저·중·고 프리셋: 그림자, 픽셀 비율, 장식 거리, 자세 간격 | **높음.** 사람·건물이 늘면 필요 | 하 | 프리셋이 `PeopleRenderer.detailDist`, 자세 간격 거리, 그림자 맵 크기, `BuildingVisual` 병합을 조정하게 |
| 진행 저장 | `campaign/Campaign.ts` | localStorage에 로스터·진행 저장 | 중간. 우리 3-7 저장(상태가 순수 JSON) | 하 | 우리는 `GameState` 통째로 직렬화 + 버전·마이그레이션(`migrateBuilding` 같은 방식) |
| 효과음 | `audio/Sound.ts` | Web Audio, 그룹별 동시 재생 상한·간격, 거리·화면 중심 우선순위, 줌 아웃 시 배경 소음 | 6단계(마무리). 망치·돌 깨는 소리, 마을 소음 | 중 | 전투 소음 대신 마을 소음 루프. 소리 파일은 새로 |

## 3. 지금 상태 (2026-12-26)

2장 표는 처음 살핀 때의 메모다. 그 뒤 이렇게 됐다.

| 시스템 | 지금 | 우리 쪽 |
|---|---|---|
| 공간 해시 | 새로 씀 | `core/PagedGrid.ts`, `systems/Occupancy` |
| 길찾기 | 새로 씀 (0.5m 칸, 길 등급별 빠르기, 큰 칸 우회) | `systems/Pathfinder.ts`, `systems/Movement.ts` |
| 장애물 | 새로 씀 (건물 부재에서 충돌체를 얻음) | `systems/ColliderSystem.ts` |
| 대형 · 선택 · 끌기 지시 | 새로 씀 | `systems/MilitarySystem.ts`, `ui/SquadInput.ts` |
| 전투 | 새로 씀 (판정·사기·패주·부상) | `systems/CombatSystem.ts` |
| 적 AI | 새로 씀 (고을 경영과 출정까지) | `campaign/`, `data/ai/` |
| 화질 설정 | 새로 씀 (낮음·보통·높음) | `data/display.ts`, `core/Settings.ts` |
| 저장 | 새로 씀 (IndexedDB, 번호별 이전) | `core/Save.ts`, `core/SaveSlots.ts` |
| 효과음 | 새로 씀 (코드로 합성) | `audio/` |
| 깃발·문장 | 일부 (부대 깃발, 옷의 문양) | `ui/SquadInput.ts`, `data/appearance` |
| 지형 설명 | 안 가져옴 | 오버레이가 대신한다 |
| 배치 구역 | 안 가져옴 | |

더 가져올 것은 없다. 활과 화포를 만들 때 원본의 원거리 판정(`combat/`)을 참고할 만하다.
