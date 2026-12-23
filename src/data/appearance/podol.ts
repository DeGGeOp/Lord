import { CLOTH, type AppearanceDef } from './types';

/**
 * 포졸 (연무장에서 훈련을 마친 장정). 백성과 같은 골격·동작 — 외형 파일 하나로 병종 외형이 된다.
 * 검은 전립(넓은 둥근 챙 · 챙 밑 쪽빛 띠 · 꼭대기 붉은 상모), 흰 저고리 위 소매 없는 검은 쾌자(무릎 아래까지),
 * 넓은 붉은 허리띠, 흰 바지 · 흰 행전 · 짚신. 가슴에는 글자 대신 둥근 세력 문양 (extras 'emblem' — 빼면 꺼진다).
 * 무기 당파는 render/people/garments addTool('dangpa' …) — systems/MilitarySystem이 동작에 맞춰 고른다.
 */
const podol: AppearanceDef[] = [
  {
    id: 'podol', name: '포졸', ageGroup: 'adult', sex: 'm',
    top: 'jeogori', outer: 'kwaeja', bottom: 'baji', shoes: 'jipsin', hair: 'jeollip',
    extras: ['sash', 'haengjeon', 'emblem', 'collar'],
    palette: {
      top: [CLOTH.white],
      outer: [0x222124, 0x1c1b1e],
      bottom: [CLOTH.white],
      band: [0x3b4f7a],
      ribbon: [0xc23a2c],
      hat: [0x1d1c1c],
      sash: [0xb1332a],
      wrap: [0xf4f1ea],
      emblem: [0xb8322a],
    },
  },
];

export default podol;
