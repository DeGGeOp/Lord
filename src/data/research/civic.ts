import type { ResearchItem } from './types';

/** 제도 나무: 마을 · 다스림 · 배움 */
const CIVIC: ResearchItem[] = [
  // ── 마을 ──
  { id: 'pumasi', name: '품앗이', category: 'village', era: 'early', cost: 40, desc: '이웃끼리 일손을 주고받는다',
    effects: [{ kind: 'modifier', key: 'build.speed', op: 'mul', value: 1.1, text: '건설 속도 +10%' }] },
  { id: 'dure', name: '두레', category: 'village', era: 'early', cost: 50, requires: ['pumasi'], desc: '마을이 함께 논일을 한다',
    effects: [{ kind: 'modifier', key: 'farm.speed', op: 'mul', value: 1.1, text: '농사일 +10%' }] },
  { id: 'gye', name: '계', category: 'village', era: 'early', cost: 45, desc: '돈과 곡식을 모아 돌려 쓴다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'guild', text: '계 모임' }] },
  { id: 'hyangyak', name: '향약', category: 'village', era: 'mid', cost: 140, requires: ['dure'], desc: '마을 사람이 지킬 규약을 세운다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'community', text: '마을 규약' }] },
  { id: 'ogajaktong', name: '오가작통', category: 'village', era: 'mid', cost: 150, desc: '다섯 집을 한 통으로 묶는다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'fiveHouse', text: '다섯 집 묶음' }] },

  // ── 다스림 ──
  { id: 'hopae', name: '호패법', category: 'gov', era: 'early', cost: 50, desc: '사람마다 신분패를 찬다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'census', text: '호패' }] },
  { id: 'hwangok', name: '환곡', category: 'gov', era: 'mid', cost: 160, desc: '봄에 곡식을 꾸어 주고 가을에 받는다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'grainLoan', text: '곡식 꾸어 주기' }] },
  { id: 'sachang', name: '사창', category: 'gov', era: 'mid', cost: 150, desc: '마을이 함께 곡식을 쌓아 둔다',
    effects: [{ kind: 'modifier', key: 'storage.capacity.food', op: 'mul', value: 1.25, text: '식량 창고 용량 +25%' }] },
  { id: 'market_permit', name: '장시 허가', category: 'gov', era: 'mid', cost: 150, desc: '관아가 장을 열도록 허락한다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'marketPermit', text: '장 서는 날' }] },
  { id: 'hyangri', name: '향리 등용', category: 'gov', era: 'mid', cost: 170, requires: ['hopae'], desc: '고을 일을 맡을 아전을 더 둔다',
    effects: [
      { kind: 'modifier', key: 'office.hyangri.slots', op: 'add', value: 1, text: '향리 자리 +1' },
      { kind: 'modifier', key: 'office.hyangri.power', op: 'mul', value: 1.1, text: '향리 효과 +10%' },
    ] },
  { id: 'napsok', name: '납속책', category: 'gov', era: 'mid', cost: 180, requires: ['hwangok'], desc: '곡식을 바치면 공명첩을 내려 신분을 올려 준다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'napsok', text: '곡식 바치고 신분 올리기' }] },
  { id: 'fort_guard', name: '성곽 수비 규정', category: 'gov', era: 'mid', cost: 150, requires: ['hopae'], desc: '성벽 구간마다 지킬 군사를 정해 둔다',
    effects: [{ kind: 'modifier', key: 'fort.morale', op: 'mul', value: 1.25, text: '성벽에 선 부대 사기 +25%' }] },
  { id: 'fort_corvee', name: '읍성민 동원', category: 'gov', era: 'mid', cost: 140, requires: ['hopae'], desc: '고을 백성을 성 쌓는 일에 부른다',
    effects: [{ kind: 'modifier', key: 'fort.crew', op: 'mul', value: 1.4, text: '성벽 공사 인부 +40%' }, { kind: 'modifier', key: 'fort.corveeSat', op: 'add', value: -0.04, text: '공사하는 동안 만족도 −4%' }] },
  { id: 'daedong', name: '대동법', category: 'gov', era: 'late', cost: 380, requires: ['hwangok'], desc: '공물을 쌀로 고르게 낸다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'taxRice', text: '쌀로 내는 세금' }] },
  { id: 'gyunyeok', name: '균역법', category: 'gov', era: 'late', cost: 360, requires: ['hopae'], desc: '군포를 줄여 백성 짐을 던다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'militaryCloth', text: '군포 줄이기' }] },
  { id: 'mobility', name: '신분 이동', category: 'gov', era: 'late', cost: 400, requires: ['hyangri'], desc: '공을 세우면 신분이 오른다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'mobility', text: '신분 바뀜' }] },

  // ── 배움 ──
  { id: 'cheonjamun', name: '천자문', category: 'learn', era: 'early', cost: 40, desc: '첫 글 공부 책을 고루 나눠 준다',
    effects: [
      { kind: 'modifier', key: 'school.knowledge', op: 'mul', value: 1.15, text: '서당 학식 +15%' },
      { kind: 'modifier', key: 'exam.pass', op: 'mul', value: 1.1, text: '잡과 합격 +10%' },
    ] },
  // 예전 '서당 개방'(평민 사내아이 입학)은 이제 기본 — 그 자리를 '서당 확충'으로 (예전 세이브의 open_seodang → seodang_expand)
  { id: 'seodang_expand', name: '서당 확충', category: 'learn', era: 'mid', cost: 150, requires: ['cheonjamun'], desc: '서당 방을 넓히고 책을 더 들인다',
    effects: [
      { kind: 'modifier', key: 'school.capacity', op: 'add', value: 4, text: '서당 정원 +4' },
      { kind: 'modifier', key: 'school.study', op: 'mul', value: 1.15, text: '학업 속도 +15%' },
    ] },
  { id: 'japhak', name: '잡학 교육', category: 'learn', era: 'mid', cost: 200, requires: ['seodang_expand'], desc: '의학·역학·산학을 가르치는 곳을 세운다',
    effects: [{ kind: 'unlockBuilding', building: 'japhak_school', text: '잡학 교육 건물' }] },
  { id: 'hyanggyo', name: '향교', category: 'learn', era: 'mid', cost: 180, requires: ['cheonjamun'], desc: '고을에 나라 학교를 세운다',
    effects: [{ kind: 'unlockBuilding', building: 'hyanggyo', text: '향교' }] },
  { id: 'seowon', name: '서원', category: 'learn', era: 'late', cost: 340, requires: ['hyanggyo'], desc: '선비가 모여 학문을 닦는다',
    effects: [{ kind: 'unlockBuilding', building: 'seowon', text: '서원' }] },
  { id: 'gwageo', name: '과거 준비', category: 'learn', era: 'late', cost: 360, requires: ['hyanggyo'], desc: '학업을 쌓아 과거를 본다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'exam', text: '과거' }] },
  { id: 'silhak', name: '실학', category: 'learn', era: 'late', cost: 400, requires: ['seodang_expand'], desc: '쓸모 있는 학문을 한다',
    effects: [
      { kind: 'modifier', key: 'research.cost.tech', op: 'mul', value: 0.85, text: '기술 연구 비용 −15%' },
      { kind: 'modifier', key: 'exam.pass', op: 'mul', value: 1.15, text: '잡과 합격 +15%' },
    ] },
  { id: 'encyclopedia', name: '백과사전', category: 'learn', era: 'late', cost: 480, requires: ['silhak'], desc: '온갖 지식을 한 책에 모은다',
    effects: [{ kind: 'modifier', key: 'research.cost', op: 'mul', value: 0.9, text: '모든 연구 비용 −10%' }] },
];

export default CIVIC;
