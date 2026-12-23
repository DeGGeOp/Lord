/**
 * 사람 외형 데이터. 모든 사람(백성·병사)은 같은 골격(render/people/Rig)과 같은 동작을 쓰고,
 * 외형은 옷·머리 조각의 조합으로만 다르다 → 백성을 농민병으로 징집하면 외형 id만 바꾸면 된다.
 * 새 복장은 이 폴더에 파일 하나(AppearanceDef[] default export)만 추가하면 된다.
 * 조각 종류(top·bottom 등)를 새로 만들 때만 render/people/garments.ts에 생성기를 더한다.
 */
export type AgeGroup = 'adult' | 'child';
export type Sex = 'm' | 'f';

/** 웃옷: 저고리(긴 것/짧은 것), 타바드(병사 비교용) */
export type TopKind = 'jeogori' | 'jeogoriShort' | 'tabard';
/** 덧옷: 배자(조끼) */
export type OuterKind = 'baeja' | 'kwaeja';
/** 아래옷: 대님 맨 바지, 긴 치마, 짧은 치마(어린이), 바지(병사) */
export type BottomKind = 'baji' | 'chima' | 'chimaShort' | 'trousers';
export type ShoesKind = 'jipsin' | 'boots';
/** 머리: 상투+머리띠, 쪽머리+비녀, 댕기머리(남/녀), 투구 */
export type HairKind = 'sangtu' | 'jjok' | 'braid' | 'braidPart' | 'helmet' | 'jeollip';
/** 작은 장식 (멀리서 생략) */
export type ExtraKind = 'goreum' | 'collar' | 'sash' | 'haengjeon' | 'emblem';

/**
 * 색 슬롯. 슬롯마다 후보 색을 두고 사람마다 시드로 고른다.
 * skin·hair·top·outer·bottom·shoes·band(머리띠·대님)·ribbon(고름·댕기)·pin(비녀)·metal(투구)
 */
export type ColorSlot = 'skin' | 'hair' | 'top' | 'outer' | 'bottom' | 'shoes' | 'band' | 'ribbon' | 'pin' | 'metal' | 'hat' | 'sash' | 'wrap' | 'emblem';

export interface AppearanceDef {
  id: string;
  name: string;
  ageGroup: AgeGroup;
  sex: Sex;
  top: TopKind;
  outer?: OuterKind;
  bottom: BottomKind;
  shoes: ShoesKind;
  hair: HairKind;
  extras?: ExtraKind[];
  /** 전체 크기 (어린이 ≈ 0.64 → 키가 성인의 약 2/3) */
  scale?: number;
  /** 머리 크기 배율 (어린이는 머리가 몸에 비해 더 크다) */
  headScale?: number;
  /** 슬롯별 후보 색 (빠진 슬롯은 COMMON_COLORS) */
  palette: Partial<Record<ColorSlot, number[]>>;
}

/** 조선 백성 옷 색: 흰색·미색·누런 베·옅은 쪽빛·옅은 갈색 (원색 없음) */
export const CLOTH = {
  white: 0xf2efe6,
  ivory: 0xe9e1cc,
  undyed: 0xdcd2b8,   // 생베
  hemp: 0xc9b98f,     // 누런 베
  hempDark: 0xb3a27a,
  indigo: 0xaebccb,   // 옅은 쪽빛
  indigoDeep: 0x8fa2b6,
  brown: 0xb59c80,    // 옅은 갈색
  ash: 0xc4c1b8,
};

export const COMMON_COLORS: Record<ColorSlot, number[]> = {
  skin: [0xf2e6d6, 0xeedfcb, 0xf0e2d0],
  hair: [0x2b2723, 0x332c26],
  top: [CLOTH.white, CLOTH.ivory],
  outer: [CLOTH.hemp, CLOTH.brown],
  bottom: [CLOTH.white, CLOTH.ivory],
  shoes: [0xbfa36e, 0xb09460],
  band: [CLOTH.white],
  ribbon: [CLOTH.indigoDeep],
  pin: [0xb8975a],
  metal: [0x9a9ea4],
  hat: [0x1f1d1c],
  sash: [0xa8322a],
  wrap: [CLOTH.white],
  emblem: [0xb8322a],
};
