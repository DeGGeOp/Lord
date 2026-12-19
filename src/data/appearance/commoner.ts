import { CLOTH, type AppearanceDef } from './types';

/**
 * 조선 백성 (무명·삼베 옷). 성인 남/여, 어린이 남/여.
 * 어린이 → 성인 외형 전환 나이는 data/population.ts의 adultAge.
 */
const commoners: AppearanceDef[] = [
  {
    id: 'commoner_m', name: '백성 (남)', ageGroup: 'adult', sex: 'm',
    top: 'jeogori', outer: 'baeja', bottom: 'baji', shoes: 'jipsin', hair: 'sangtu',
    extras: ['collar'],
    palette: {
      top: [CLOTH.white, CLOTH.ivory, CLOTH.white],
      outer: [CLOTH.hemp, CLOTH.hempDark, CLOTH.brown, CLOTH.indigo, CLOTH.undyed],
      bottom: [CLOTH.white, CLOTH.ivory, CLOTH.undyed],
      band: [CLOTH.white, CLOTH.ivory],
    },
  },
  {
    id: 'commoner_f', name: '백성 (여)', ageGroup: 'adult', sex: 'f',
    top: 'jeogoriShort', bottom: 'chima', shoes: 'jipsin', hair: 'jjok',
    extras: ['goreum', 'collar'],
    palette: {
      top: [CLOTH.ivory, CLOTH.white, CLOTH.undyed],
      bottom: [CLOTH.ivory, CLOTH.white, CLOTH.indigo, CLOTH.hemp, CLOTH.ash],
      ribbon: [CLOTH.indigoDeep, CLOTH.brown, CLOTH.hempDark],
    },
  },
  {
    id: 'commoner_m_child', name: '아이 (남)', ageGroup: 'child', sex: 'm', scale: 0.64, headScale: 1.2,
    top: 'jeogori', bottom: 'baji', shoes: 'jipsin', hair: 'braid',
    palette: {
      top: [CLOTH.white, CLOTH.ivory, CLOTH.indigo],
      bottom: [CLOTH.white, CLOTH.ivory, CLOTH.undyed],
      ribbon: [0x3d3833, 0x4a4038],
    },
  },
  {
    id: 'commoner_f_child', name: '아이 (여)', ageGroup: 'child', sex: 'f', scale: 0.64, headScale: 1.2,
    top: 'jeogoriShort', bottom: 'chimaShort', shoes: 'jipsin', hair: 'braidPart',
    extras: ['goreum'],
    palette: {
      top: [CLOTH.ivory, CLOTH.white],
      bottom: [CLOTH.indigo, CLOTH.ivory, CLOTH.hemp],
      ribbon: [0xa8463b, 0xb4534a],
    },
  },
];

export default commoners;
