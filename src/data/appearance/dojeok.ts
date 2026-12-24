import { CLOTH, type AppearanceDef } from './types';

/**
 * 도적: 해지고 물든 짧은 저고리 · 거무죽죽한 배자 · 무릎에 감은 행전 · 짚신 · 상투에 질끈 맨 머리띠.
 * 세력 문양(emblem)이 없어 세력 색으로 다시 칠하지 않는다 (systems/People factionLook) — 사람마다 아래 후보에서 고른다.
 * 무기는 몽둥이·낫 (data/units dojeok weapons, 정의는 data/weapons.ts).
 */
const dojeok: AppearanceDef[] = [
  {
    id: 'dojeok', name: '도적', ageGroup: 'adult', sex: 'm',
    top: 'jeogoriShort', outer: 'baeja', bottom: 'baji', shoes: 'jipsin', hair: 'sangtu',
    extras: ['sash', 'haengjeon'],
    palette: {
      skin: [0xd9c2a5, 0xcfb594, 0xe0caae],
      top: [CLOTH.hempDark, 0x9c8a6a, 0x8a7d66, CLOTH.undyed],
      outer: [0x4a3f33, 0x3b3a34, 0x5a4a38, 0x463d30],
      bottom: [CLOTH.hemp, 0xa89a7c, 0x8f8470],
      band: [0x5b2a22, 0x3a3a3a, 0x6b5a3a],
      sash: [0x5b2a22, 0x4a4036, 0x2e2b28],
      wrap: [0x8f8470, 0x6f675a],
      shoes: [0x9c8558, 0x8a744c],
    },
  },
];

export default dojeok;
