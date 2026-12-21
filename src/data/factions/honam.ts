import type { FactionDef } from './types';

/** 식량 수정자 예시: 생선 +20% */
const def: FactionDef = {
  id: 'honam',
  name: '호남',
  description: '강과 갯벌이 가까운 고장. 낚시로 얻는 생선이 많다.',
  modifiers: [
    { key: 'yield.fish', op: 'mul', value: 1.2 },
  ],
};

export default def;
