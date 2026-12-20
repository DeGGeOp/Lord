import type { FactionDef } from './types';

/**
 * (시험용) 노동 정책 수정자 확인: 아이 노동 금지 + 부녀자 농사 효율 +10%.
 * 개발자 도구 '세력' 목록에서 고른다. 노동 자격 키는 data/labor 참고.
 */
const def: FactionDef = {
  id: 'labor_test',
  name: '시험: 아이 노동 금지·부녀자 농사 +10%',
  description: '노동 자격 수정자 확인용 (실제 세력 아님)',
  modifiers: [
    { key: 'labor.*.child.*', op: 'mul', value: 0 },
    { key: 'labor.farming.adult.f', op: 'mul', value: 1.1 },
  ],
};

export default def;
