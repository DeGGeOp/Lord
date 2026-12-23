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
  { id: 'hyangri', name: '향리 등용', category: 'gov', era: 'mid', cost: 170, requires: ['hopae'], desc: '고을 일을 맡을 아전을 둔다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'clerks', text: '향리' }] },
  { id: 'daedong', name: '대동법', category: 'gov', era: 'late', cost: 380, requires: ['hwangok'], desc: '공물을 쌀로 고르게 낸다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'taxRice', text: '쌀로 내는 세금' }] },
  { id: 'gyunyeok', name: '균역법', category: 'gov', era: 'late', cost: 360, requires: ['hopae'], desc: '군포를 줄여 백성 짐을 던다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'militaryCloth', text: '군포 줄이기' }] },
  { id: 'mobility', name: '신분 이동', category: 'gov', era: 'late', cost: 400, requires: ['hyangri'], desc: '공을 세우면 신분이 오른다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'mobility', text: '신분 바뀜' }] },

  // ── 배움 ──
  { id: 'cheonjamun', name: '천자문', category: 'learn', era: 'early', cost: 40, desc: '첫 글 공부 책을 갖춘다',
    effects: [{ kind: 'modifier', key: 'school.knowledge', op: 'mul', value: 1.15, text: '서당 학식 +15%' }] },
  { id: 'open_seodang', name: '서당 개방', category: 'learn', era: 'mid', cost: 150, requires: ['cheonjamun'], desc: '평민 사내아이도 서당에 다닌다',
    effects: [
      { kind: 'modifier', key: 'school.attend.unassigned.child.m', op: 'add', value: 1, text: '평민 사내아이 입학' },
      { kind: 'modifier', key: 'school.attend.sangmin.child.m', op: 'add', value: 1, text: '상민 사내아이 입학' },
      { kind: 'modifier', key: 'school.attend.jungin.child.m', op: 'add', value: 1, text: '중인 사내아이 입학' },
    ] },
  { id: 'hyanggyo', name: '향교', category: 'learn', era: 'mid', cost: 180, requires: ['cheonjamun'], desc: '고을에 나라 학교를 세운다',
    effects: [{ kind: 'unlockBuilding', building: 'hyanggyo', text: '향교' }] },
  { id: 'seowon', name: '서원', category: 'learn', era: 'late', cost: 340, requires: ['hyanggyo'], desc: '선비가 모여 학문을 닦는다',
    effects: [{ kind: 'unlockBuilding', building: 'seowon', text: '서원' }] },
  { id: 'gwageo', name: '과거 준비', category: 'learn', era: 'late', cost: 360, requires: ['hyanggyo'], desc: '학업을 쌓아 과거를 본다',
    effects: [{ kind: 'unlockMechanic', mechanic: 'exam', text: '과거' }] },
  { id: 'silhak', name: '실학', category: 'learn', era: 'late', cost: 400, requires: ['open_seodang'], desc: '쓸모 있는 학문을 한다',
    effects: [{ kind: 'modifier', key: 'research.cost.tech', op: 'mul', value: 0.85, text: '기술 연구 비용 −15%' }] },
  { id: 'encyclopedia', name: '백과사전', category: 'learn', era: 'late', cost: 480, requires: ['silhak'], desc: '온갖 지식을 한 책에 모은다',
    effects: [{ kind: 'modifier', key: 'research.cost', op: 'mul', value: 0.9, text: '모든 연구 비용 −10%' }] },
];

export default CIVIC;
