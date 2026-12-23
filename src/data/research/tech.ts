import type { ResearchItem } from './types';

/** 기술 나무: 농업 · 건축 · 수공업 · 상업 · 의술 · 군사 */
const TECH: ResearchItem[] = [
  // ── 농업 ──
  { id: 'compost', name: '거름 만들기', category: 'agri', era: 'early', cost: 40, desc: '두엄을 띄워 밭에 낸다',
    effects: [{ kind: 'modifier', key: 'farm.speed', op: 'mul', value: 1.1, text: '농사일 +10%' }] },
  { id: 'farm_tools', name: '농기구 개량', category: 'agri', era: 'early', cost: 55, requires: ['compost'], desc: '쟁기·호미를 손본다',
    effects: [{ kind: 'modifier', key: 'farm.speed', op: 'mul', value: 1.15, text: '농사일 +15%' }] },
  { id: 'transplant', name: '이앙법', category: 'agri', era: 'mid', cost: 150, requires: ['farm_tools'], desc: '못자리에서 키운 모를 옮겨 심는다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'transplant', text: '모내기' }] },
  { id: 'furrow', name: '견종법', category: 'agri', era: 'mid', cost: 140, requires: ['farm_tools'], desc: '밭 고랑에 씨를 뿌린다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'furrow', text: '고랑 파종' }] },
  { id: 'irrigation', name: '수리 시설', category: 'agri', era: 'mid', cost: 170, requires: ['compost'], desc: '보와 저수지로 물을 댄다',
    effects: [{ kind: 'unlockBuilding', building: 'reservoir', text: '저수지' }] },
  { id: 'double_crop', name: '이모작', category: 'agri', era: 'late', cost: 340, requires: ['transplant'], desc: '한 해에 두 번 거둔다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'doubleCrop', text: '두 번 짓기' }] },
  { id: 'cash_crop', name: '상품 작물', category: 'agri', era: 'late', cost: 360, requires: ['furrow'], desc: '담배·인삼을 길러 판다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'cashCrop', text: '상품 작물' }] },

  // ── 건축 ──
  { id: 'tools', name: '연장 개량', category: 'build', era: 'early', cost: 45, desc: '자귀·끌·톱을 벼린다',
    effects: [{ kind: 'modifier', key: 'build.speed', op: 'mul', value: 1.1, text: '건설 속도 +10%' }] },
  { id: 'tile_kiln', name: '기와 굽기', category: 'build', era: 'early', cost: 55, requires: ['tools'], desc: '마을에서 기와를 굽는다',
    effects: [{ kind: 'unlockBuilding', building: 'tile_kiln', text: '기와 가마' }] },
  { id: 'ondol', name: '온돌', category: 'build', era: 'early', cost: 50, desc: '구들을 잘 놓아 방이 따뜻하다',
    effects: [{ kind: 'modifier', key: 'birth.chance', op: 'mul', value: 1.05, text: '출산 +5%' }] },
  { id: 'masonry', name: '석조', category: 'build', era: 'mid', cost: 150, requires: ['tools'], desc: '장대석을 반듯이 다듬는다',
    effects: [{ kind: 'modifier', key: 'build.speed.foundation', op: 'mul', value: 1.2, text: '기단 쌓기 +20%' }, { kind: 'modifier', key: 'build.speed.plinth', op: 'mul', value: 1.2, text: '주춧돌 +20%' }] },
  { id: 'pulley', name: '도르래', category: 'build', era: 'mid', cost: 160, requires: ['tools'], desc: '무거운 부재를 끌어 올린다',
    effects: [{ kind: 'modifier', key: 'build.speed.frame', op: 'mul', value: 1.2, text: '가구 짜기 +20%' }, { kind: 'modifier', key: 'build.speed.roof', op: 'mul', value: 1.2, text: '지붕 +20%' }] },
  { id: 'crane', name: '거중기', category: 'build', era: 'late', cost: 380, requires: ['pulley', 'masonry'], desc: '도르래를 엮어 큰 돌을 든다',
    effects: [{ kind: 'modifier', key: 'build.speed', op: 'mul', value: 1.2, text: '건설 속도 +20%' }] },
  { id: 'fortress', name: '성곽', category: 'build', era: 'late', cost: 420, requires: ['crane'], desc: '돌로 성을 두른다',
    effects: [{ kind: 'unlockBuilding', building: 'fortress_wall', text: '성곽' }] },

  // ── 수공업 ──
  { id: 'loom', name: '베틀', category: 'craft', era: 'early', cost: 45, desc: '삼베·무명을 짠다',
    effects: [{ kind: 'unlockBuilding', building: 'loom', text: '베 짜는 집' }] },
  { id: 'straw_craft', name: '짚 공예', category: 'craft', era: 'early', cost: 40, desc: '멱서리·삼태기를 엮는다',
    effects: [{ kind: 'modifier', key: 'carry.*', op: 'add', value: 1, text: '한 번에 나르는 양 +1' }] },
  { id: 'smithy', name: '대장간', category: 'craft', era: 'mid', cost: 150, desc: '쇠를 달궈 연장을 만든다',
    effects: [{ kind: 'unlockBuilding', building: 'smithy', text: '대장간' }] },
  { id: 'brassware', name: '놋그릇', category: 'craft', era: 'mid', cost: 170, desc: '놋쇠 그릇으로 밥상이 풍성하다',
    effects: [{ kind: 'modifier', key: 'satisfaction.variety', op: 'add', value: 0.05, text: '식단 만족 +5%' }] },
  { id: 'watermill', name: '물레방아', category: 'craft', era: 'mid', cost: 180, requires: ['smithy'], desc: '물의 힘으로 방아를 찧는다',
    effects: [{ kind: 'unlockBuilding', building: 'watermill', text: '물레방앗간' }] },
  { id: 'hanji', name: '한지', category: 'craft', era: 'mid', cost: 130, desc: '닥나무로 질긴 종이를 뜬다',
    effects: [{ kind: 'modifier', key: 'school.knowledge', op: 'mul', value: 1.1, text: '서당 학식 +10%' }] },
  { id: 'smelter', name: '제련로', category: 'craft', era: 'late', cost: 380, requires: ['smithy'], desc: '광석에서 쇠를 뽑는다',
    effects: [{ kind: 'unlockBuilding', building: 'smelter', text: '제련로' }] },

  // ── 상업 ──
  { id: 'cart', name: '수레 개량', category: 'trade', era: 'early', cost: 50, desc: '바퀴와 굴대를 고친다',
    effects: [{ kind: 'modifier', key: 'cart.capacity', op: 'mul', value: 1.25, text: '수레 짐 +25%' }] },
  { id: 'market', name: '장시', category: 'trade', era: 'mid', cost: 150, requires: ['cart'], desc: '닷새마다 장이 선다',
    effects: [{ kind: 'unlockBuilding', building: 'market', text: '장터' }] },
  { id: 'coin', name: '엽전 주조', category: 'trade', era: 'mid', cost: 200, requires: ['market'], desc: '구리로 돈을 찍는다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'coin', text: '엽전' }] },
  { id: 'ferry', name: '나루', category: 'trade', era: 'mid', cost: 160, desc: '강을 건너는 배를 띄운다',
    effects: [{ kind: 'unlockBuilding', building: 'ferry', text: '나루터' }] },
  { id: 'inn', name: '객주', category: 'trade', era: 'late', cost: 340, requires: ['market'], desc: '장사꾼이 묵고 물건을 맡긴다',
    effects: [{ kind: 'unlockBuilding', building: 'inn', text: '객주' }] },
  { id: 'shipping', name: '조운', category: 'trade', era: 'late', cost: 400, requires: ['ferry'], desc: '세곡을 배로 나른다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'shipping', text: '뱃길 세곡 운송' }] },

  // ── 의술 ──
  { id: 'herbs', name: '약초', category: 'med', era: 'early', cost: 45, desc: '산에서 약초를 캔다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'herbs', text: '약초 캐기' }] },
  { id: 'clinic', name: '의원', category: 'med', era: 'mid', cost: 170, requires: ['herbs'], desc: '마을에 의원이 앉는다',
    effects: [{ kind: 'unlockBuilding', building: 'clinic', text: '의원' }] },
  { id: 'postnatal', name: '산후 돌봄', category: 'med', era: 'mid', cost: 140, desc: '산모와 갓난아이를 보살핀다',
    effects: [{ kind: 'modifier', key: 'birth.chance', op: 'mul', value: 1.15, text: '출산 +15%' }] },
  { id: 'vaccine', name: '종두법', category: 'med', era: 'late', cost: 420, requires: ['clinic'], desc: '마마를 미리 막는다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'vaccine', text: '마마 예방' }] },

  // ── 군사 ──
  { id: 'militia_drill', name: '향약 민병 훈련', category: 'mil', era: 'early', cost: 50, desc: '마을 장정이 함께 창을 익힌다',
    effects: [{ kind: 'modifier', key: 'military.trainTime', op: 'mul', value: 0.85, text: '훈련 시간 −15%' }] },
  { id: 'bow_shop', name: '활 공방', category: 'mil', era: 'mid', cost: 150, desc: '각궁과 화살을 만든다',
    effects: [{ kind: 'unlockBuilding', building: 'bow_shop', text: '활 공방' }] },
  { id: 'beacon', name: '봉수', category: 'mil', era: 'mid', cost: 160, desc: '산마루 봉화로 소식을 잇는다',
    effects: [{ kind: 'unlockBuilding', building: 'beacon', text: '봉수대' }] },
  { id: 'gunpowder', name: '화약', category: 'mil', era: 'mid', cost: 200, desc: '염초를 구워 화약을 만든다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'gunpowder', text: '화약 만들기' }] },
  { id: 'musket', name: '조총', category: 'mil', era: 'late', cost: 420, requires: ['gunpowder'], desc: '불을 붙여 쏘는 총',
    effects: [{ kind: 'unlockBuilding', building: 'musket_shop', text: '조총 공방' }] },
  { id: 'cannon', name: '화포', category: 'mil', era: 'late', cost: 480, requires: ['gunpowder'], desc: '큰 포를 쏜다',
    effects: [{ kind: 'unlockBuilding', building: 'cannon_shop', text: '화포 공방' }] },
];

export default TECH;
