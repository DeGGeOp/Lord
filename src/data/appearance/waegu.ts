import { CLOTH, type AppearanceDef } from './types';

/**
 * 왜구: 짧은 겉옷(무릎 위 · 소매 없는 홑옷 느낌 tabard) · 통 넓은 바지 · 허리띠 · 짚신 · 상투에 질끈 맨 머리띠.
 * 쪽빛·검정·흙빛 거친 천. 세력 문양(emblem)이 없어 세력 색으로 칠하지 않는다.
 * 무기는 data/units waegu(왜검·창) · waeguGung(활) — 사람마다 시드로 고른다.
 */
const waegu: AppearanceDef[] = [
  {
    id: 'waegu', name: '왜구', ageGroup: 'adult', sex: 'm',
    top: 'tabard', bottom: 'trousers', shoes: 'jipsin', hair: 'sangtu',
    extras: ['sash'],
    palette: {
      skin: [0xd6bc9c, 0xcdb08e, 0xdcc3a3],
      top: [0x3d4a5e, 0x2f3540, 0x5a4b3a, 0x46505a],
      bottom: [0x2b2c30, 0x4a4238, CLOTH.hempDark],
      band: [0xe6e0d0, 0x8a2a24, 0x2a2a2a],
      sash: [0x6b5a3a, 0x2e2b28, 0x7a2e26],
      shoes: [0x9c8558, 0x8a744c],
    },
  },
];

export default waegu;
