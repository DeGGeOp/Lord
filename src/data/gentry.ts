/**
 * 양반 가구 (양반가 부지 — 안채 + 사랑채).
 * 한 양반가 부지 = 한 가구. 최대 인원 = 안채 수용 + 사랑채 수용 (변형 데이터 capacity).
 * 안채가 완공되고 돌담(부지 최소 담장)이 다 지어지면 양반 가구가 이주해 온다 — 아래 간격·조건.
 * 이미 사는 평민 가구가 양반이 되지는 않는다. 출산은 평민 규칙 그대로 (data/households).
 */
export const GENTRY = {
  /** 이 건물이 완공돼야 가구가 든다 */
  mainHouse: 'anchae',
  /** 더하면 정원·만족도가 오르는 채 */
  extraHouses: ['sarangchae'],
  /** 사랑채가 있으면 만족도에 더하는 값 (0~1) */
  sarangSatisfaction: 0.08,
  /** 이주 확인 간격 (년) */
  immigrationInterval: 1,
  /** 처음 이주까지 기다리는 햇수 (조건이 갖춰진 뒤) */
  immigrationWait: 0.15,
  /** 마을 만족도가 이 값 이상일 때만 */
  immigrationSatisfaction: 0.4,
  /** 길에 이어진 부지에만 */
  immigrationNeedsRoad: true,
  /** 양반 가구 성씨 (본관 있는 성 위주) */
  surnames: ['김', '이', '이', '박', '권', '정', '윤', '류', '송', '홍', '심', '민', '남', '조'],
  /** 가구 이름 꼴: 성씨 + 이 말 */
  nameSuffix: '진사댁',
  /** 패널에 보이는 신분 이름 */
  className: { commoner: '평민', gentry: '양반' } as const,
};
