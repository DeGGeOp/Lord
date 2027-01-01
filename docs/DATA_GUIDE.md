# 데이터 더하기 (DATA_GUIDE)

코드를 고치지 않고 내용을 늘리는 방법이다. 끝나면 `npm test`를 돌린다. 한자는 문서와 데이터 어디에도 쓰지 않는다 (빌드가 막는다).

## 1. 건물

`src/data/buildings/`에 파일 하나를 만든다. 목록에 저절로 들어간다. 형식은 같은 폴더 `types.ts`의 `BuildingDef`.

```ts
import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'my_house',
  name: '기와집',
  description: '기와를 얹은 집',
  footprint: [4, 2],                       // 정면 4칸, 측면 2칸
  stages: [
    { id: 'site', work: 10, materials: {} },
    { id: 'foundation', work: 20, materials: { stone: 8 } },
    { id: 'plinth', work: 8, materials: { stone: 4 } },
    { id: 'pillars', work: 20, materials: { wood: 8 } },
    { id: 'frame', work: 24, materials: { wood: 8 } },
    { id: 'rafters', work: 18, materials: { wood: 6 } },
    { id: 'walls', work: 24, materials: { clay: 8, straw: 2 } },
    { id: 'roof', work: 24, materials: { tile: 20, clay: 4 } },
  ],
  role: { type: 'housing', capacity: 8 },
  visual: { roof: 'paljak' },              // choga 초가 · matbae 맞배 · paljak 팔작
  allowedPlots: ['commoner'],
  buildable: true,                         // 건축 창과 사전에 저절로 나온다
};
export default def;
```

- `materials`에는 플레이어가 구할 수 있는 자원만 쓴다. 구할 길이 없으면 공사가 멈춘다.
- 마루가 있으면 모든 문 앞에 마루가 있어야 한다. 개발 도구(F4) → 건물 갤러리가 어긋난 곳을 콘솔에 적는다.
- 이웃 세력도 짓게 하려면 `data/ai/strategies.ts`의 `build`에 무게를 넣는다.
- 처음 넣은 건물은 기준 그림이 달라진다. `node scripts/visual.cjs --part buildings`로 맞물림을 확인한 뒤 기준 그림을 새로 만든다.

## 2. 건물 변형

같은 건물의 다른 생김새다. `variants`에 더하면 무게(`weight`) 비율로 고르고, 놓을 때 Tab으로 바꾼다.

```ts
  variants: [
    { id: 'ilja', name: '일자집', weight: 60, plan: { shape: 'rect', front: 3, side: 2 } },
    { id: 'giyeok', name: 'ㄱ자집', weight: 16,
      plan: { shape: 'L', main: [5, 1], wing: [2, 1], wingSide: 'right' },
      bay: [2.4, 3.0], bayWidths: { front: [2.6, 2.6, 3.0, 2.2], wing: [2.6, 2.6] } },
  ],
```

이미 있는 변형의 `id`는 바꾸지 않는다. 저장 파일에 적혀 있다.

## 3. 채집 건물

일꾼이 둘레에서 캐 오는 건물은 `role`만 다르다.

```ts
  role: { type: 'gather', node: 'rock', output: 'stone', maxWorkers: 4, workTime: 6, carry: 2,
          nodeLimit: 2, workArea: { defaultRadius: 25 }, buffer: { resource: 'stone', capacity: 12 } },
```

`node`가 새로운 종류면 캐는 동작이 필요하므로 `systems/GatherSystem`도 고쳐야 한다.

## 4. 자원

`src/data/resources.ts` 목록에 한 줄. 위쪽 자원 줄, 저장, 창고 더미에 저절로 나타난다.

```ts
  { id: 'hemp', name: '삼베', icon: '삼', carry: 3, carryMale: 'jige', carryFemale: 'head', stored: true,
    order: 9, source: '삼밭', use: '옷', category: 'material', packaging: 'bundle' },
```

- `category`가 `material`이면 자재 창고, `food`면 식량 창고가 받는다.
- 지게나 머리에 쌓는 모양은 `data/carry/jige.ts`, `head.ts`에 항목을 더한다.
- 먹는 자원이면 `data/food.ts`에, 이웃 세력이 만들게 하려면 `data/ai/abstract.ts`의 `jobs`에도 넣는다.

## 5. 세력

`src/data/factions/`에 파일을 만들고 `systems/FactionController.ts`의 `FACTIONS`와 `campaign/sim.ts`의 `FACTION_DEFS` 목록에 넣는다.

```ts
import type { FactionDef } from './types';

const def: FactionDef = {
  id: 'honam',
  name: '호남',
  description: '강과 갯벌이 가까운 고장',
  modifiers: [{ key: 'yield.fish', op: 'mul', value: 1.2 }],   // 생선 20% 더
};
export default def;
```

- 자주 쓰는 열쇠: `yield.<자원>`, `carry.<자원>`, `build.speed`, `farm.speed`, `storage.capacity.food`, `unit.<병종>.<능력치>`, `research.cost`. 마디에 `*`을 쓰면 아무 값과 맞는다.
- 자라는 방식은 `data/ai/strategies.ts`에 같은 지역 id로 적는다 (짓기·일꾼·연구 차례·군사 태세·외교 성향).
- 어느 지역의 주인인지는 `data/regions.ts`의 `faction`.

## 6. 병종

`src/data/units.ts`에 한 덩이, `src/data/appearance/`에 외형 파일 하나.

```ts
  changsu: { id: 'changsu', name: '창수', look: 'changsu', icon: '창', attack: 7, defense: 3, morale: 60,
             hp: 100, speed: 1, reach: 3.4, squadMax: 20, weapons: ['chang'] },
```

- 외형은 `podol.ts`를 본떠 옷 종류와 색만 바꾼다.
- 새 무기는 `data/weapons.ts`(능력)와 `data/weaponPoses.ts`(쥐는 법). `npm run test:visual`이 손과 자루가 맞는지 본다.
- 연무장에서 길러 내게 하려면 `data/military.ts`와 연무장 건물의 `training`을 함께 본다.

## 7. 연구 항목

`src/data/research/tech.ts`(기술) 또는 `civic.ts`(제도)에 객체 하나.

```ts
  { id: 'dure', name: '두레', category: 'village', era: 'early', cost: 50, requires: ['pumasi'],
    desc: '마을이 함께 논일을 한다',
    effects: [{ kind: 'modifier', key: 'farm.speed', op: 'mul', value: 1.1, text: '농사일 +10%' }] },
```

효과가 `modifier`면 바로 동작한다. 게임에 아직 없는 건물이나 규칙만 여는 항목은 '준비 중'으로 보이고 연구할 수 없다.

## 8. 사건과 알림

**막힘 조언**: `data/advice.ts`의 `list`에 글을 넣고, `systems/AdviceSystem.ts`에 언제 뜨는지 조건을 더한다.

```ts
  { id: 'stone', title: '돌이 바닥났습니다', text: '채석장을 지으면 돌이 꾸준히 나옵니다.' },
```

**습격 같은 큰 사건**: 언제·몇 명·얼마나 가져가는지는 `data/ai/bandits.ts`, `data/ai/waegu.ts`에 있다. 새로운 갈래는 시스템 하나가 필요하다. 순서는 이렇다.

1. 값을 `data/`에 적는다.
2. `systems/`에 `update(dt)`를 가진 클래스를 만들고 난수는 `simRandom()`만 쓴다.
3. `core/EventBus.ts`의 `GameEvents`에 이름과 내용을 적고 `bus.emit`으로 알린다.
4. `main.ts`에서 `game.addSystem`으로 넣고, 소식은 `bus.on(...)`에서 `toast`로 띄운다. 조사는 `이(가)`처럼 적으면 저절로 맞춰진다.
5. 다음 사건까지 남은 날 같은 상태는 `GameState`에 두고 `core/Save.ts`에 더한다.

**길잡이 걸음**: `data/tutorial.ts`의 `steps`에 하나. `want`의 이름은 `main.ts`의 `tutorialFacts`가 아는 것(`building:<id>`, `worker:<id>`, `plot:<종류>`, `road`, `field`)을 쓴다.

## 9. 균형 값이 있는 곳

| 무엇 | 파일 |
|---|---|
| 한 철·한 해의 날수 | `calendar.ts` |
| 시작 가구와 자원 | `startConditions.ts`, `economy.ts` |
| 먹는 양, 굶주림 | `food.ts` |
| 출산, 노환, 이주 | `population.ts`, `households.ts` |
| 계절 수확 | `land.ts` |
| 도적, 왜구 | `ai/bandits.ts`, `ai/waegu.ts` |
| 전쟁과 화친 | `diplomacy.ts`, `campaign.ts` |
| 성벽과 공성 | `walls.ts`, `siege.ts`, `siegeWar.ts` |

바꾼 뒤에는 `node scripts/flow.cjs`와 `npm run test:sim`으로 재고, 결과를 `docs/BALANCE.md`에 적는다.
