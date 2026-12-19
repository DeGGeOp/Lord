import type { FactionDef } from './types';

const def: FactionDef = {
  id: 'haeseo',
  name: '해서',
  description: '돌과 흙이 좋은 고장. 석재·기와 생산이 빠르다.',
  modifiers: [
    { key: 'yield.stone', op: 'mul', value: 1.25 },
    { key: 'yield.tile', op: 'mul', value: 1.25 },
  ],
};

export default def;
