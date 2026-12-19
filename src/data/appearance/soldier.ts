import type { AppearanceDef } from './types';

/**
 * 비율 비교용 병사 (이전 프로젝트 병사 모습: 둥근 철모·소매 없는 튜닉·바지·장화).
 * 같은 골격·동작을 쓰므로, 나중에 농민병 외형도 이렇게 데이터 한 덩이로 넣는다.
 */
const soldiers: AppearanceDef[] = [
  {
    id: 'soldier_ref', name: '병사 (비교)', ageGroup: 'adult', sex: 'm',
    top: 'tabard', bottom: 'trousers', shoes: 'boots', hair: 'helmet',
    palette: {
      skin: [0xf3f2ef],
      top: [0x3a6fc4],
      bottom: [0x8e8d88],
      shoes: [0x8a5634],
    },
  },
];

export default soldiers;
