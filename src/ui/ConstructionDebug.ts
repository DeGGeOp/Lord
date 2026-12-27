import { KOREA_SIZES } from '../data/worldSizes';
import { setSetting, settings as userSettings } from '../core/Settings';
import { VEIN } from '../data/ores';
import { Registry } from '../core/Registry';
import { BUILDING_TAGS, menuTag } from '../data/buildingTags';
import { STAGE_INFO } from '../data/stages';
import type { BuildingState } from '../entities/Building';
import type { ConstructionSystem } from '../systems/ConstructionSystem';
import type { DebugCrewSystem } from '../systems/DebugCrewSystem';
import { FACTIONS } from '../systems/FactionController';
import { gatherOf } from '../data/buildings/types';
import { MOTIONS } from '../render/people/PeopleView';
import { RESOURCES } from '../data/resources';
import { LABOR } from '../data/labor';
import { PIT } from '../data/quarryPit';

/** 개발자 도구: 건설 배속, 가상 인부, 자재 공급, 단계 건너뛰기, 건물 생성 */
export class ConstructionDebug {
  readonly el: HTMLDivElement;
  private stageBox: HTMLDivElement;
  private crewEl: HTMLElement;
  private selInfo: HTMLElement;
  onSpawn: (defId: string) => void = () => {};
  onReset: () => void = () => {};
  onGallery: () => void = () => {};
  onGalleryProgress: (p: number) => void = () => {};
  onStock: (f: number) => void = () => {};
  /** 임시 저장량(채석장 헛간 등) 0~1 */
  onBuffer: (f: number) => void = () => {};
  /** 세력 바꾸기 (수정자 확인용) */
  onFaction: (id: string | undefined) => void = () => {};
  /** 선택한 채집 건물의 채집 구역 반경 */
  onRadius: (uid: number, r: number) => void = () => {};
  /** 백성 갤러리 켜기/끄기 */
  onPeople: () => void = () => {};
  /** 서당·발전표·군사 디버그 단추 (main) */
  onExtra: (id: string, on: boolean) => void = () => {};
  onMotion: (m: string) => void = () => {};
  onAge: (years: number) => void = () => {};
  onCrowd: (n: number) => void = () => {};
  /** 길: 속도 비교 장면 / 연결 테스트 장면 / 와이어프레임 / 경로 보기 */
  onSpeedTest: () => void = () => {};
  onJoinTest: () => void = () => {};
  onWireframe: (on: boolean) => void = () => {};
  onShowPaths: (on: boolean) => void = () => {};
  /** 짐 보기: 자원·양(0~1 비율)·방향(라디안)·자동 회전 */
  onBirthSpeed: (x: number) => void = () => {};
  onWallsDone: () => void = () => {};
  onCouple: () => void = () => {};
  onSave: () => void = () => {};
  onLoad: () => void = () => {};
  onOccView: (on: boolean) => void = () => {};
  onGridView: (on: boolean) => void = () => {};
  onOccTest: () => void = () => {};
  onPerf: () => void = () => {};
  /** 건설 테스트 장면 (인원 n) · 선택 현장 인원 · 작업 지점 점 */
  onBuildTest: (n: number) => void = () => {};
  onCrew: (b: BuildingState, n: number) => void = () => {};
  onSpots: (on: boolean) => void = () => {};
  /** 일꾼 점프 검사 (한 프레임 5cm 넘게 높이가 바뀌면 콘솔 경고) */
  onJumpCheck: (on: boolean) => void = () => {};
  /** 충돌체 겹쳐 보기 (막힘 빨강 / 디딤 노랑 / 문 초록 / 쉬는 자리 파랑) */
  onColView: (on: boolean) => void = () => {};
  /** 충돌 테스트 장면 (초가 3 + 관아, 일꾼 10씩) · 주민 장면 · 시각 넘기기 · 하루 배속 */
  onColTest: () => void = () => {};
  /** 기와 결 화살표: 지붕 면마다 물매 방향(파랑)과 실제 기와 줄 방향(빨강, 어긋나면 진홍) */
  onGrainView: (on: boolean) => void = () => {};
  /** 기와 결 검사: 모든 기와 건물·변형의 어긋난 면 수 (콘솔 표) */
  onGrainCheck: () => void = () => {};
  onJointCheck: () => void = () => {};
  onIntegrity: () => void = () => {};
  /** 시점: 저장·불러오기 (불러오기는 목록 값) */
  onViewSave: () => void = () => {};
  onViewLoad: (id: string) => void = () => {};
  setViews(list: [string, string][], pick?: string) {
    const el = this.el.querySelector<HTMLSelectElement>('[data-view]')!;
    el.innerHTML = list.map(([id, n]) => `<option value="${id}">${n}</option>`).join('');
    if (pick) el.value = pick;
  }
  onResTest: () => void = () => {};
  /** 벌목·채석 장면 (1 = 한 쌍, 3 = 성능: 벌목장 3 + 채석장 3) */
  onForestTest: (n: number) => void = () => {};
  /** 구덩이 깊이 단계 미리보기 (-1 = 끔) */
  onPitBench: (k: number) => void = () => {};
  onPitDone: () => void = () => {};
  onTimeSkip: (to: 'night' | 'morning' | 'noon') => void = () => {};
  onDaySpeed: (x: number) => void = () => {};
  onCarryView: (o: { res: string; amt: number; yaw: number; spin: boolean }) => void = () => {};
  /** 물: 우물 장면(perf = 50가구·우물 5) · 물 쓰는 배속 · 물통 비우기 · 우물 반경 겹쳐 보기 */
  onWellTest: (perf: boolean) => void = () => {};
  /** 양반가 장면: 부지 둘 (ㄷ자 안채 + 누마루 사랑채 / 일자 안채 + 대문 겸 사랑채) */
  onGentryScene: () => void = () => {};
  /** 흙채취장 장면 / 자원 흐름 장면 (자동 공급 끔) / 자원 장부 검사 */
  onClayTest: () => void = () => {};
  onEconTest: () => void = () => {};
  onLedger: (on: boolean) => void = () => {};
  onWaterUse: (x: number) => void = () => {};
  /** 생태: 배속 · 장면 · 구역 멸종 · 재등장 건너뛰기 · 잡기(수용력의 25%) · 종별 개체 수 */
  onEcoSpeed: (x: number) => void = () => {};
  onEcoScene: () => void = () => {};
  onFishScene: () => void = () => {};
  onEcoExtinct: (zone: number) => void = () => {};
  onEcoRespawn: () => void = () => {};
  onEcoHunt: (zone: number) => void = () => {};
  /** 큰물 억지로 켜고 끄기 */
  onFlood: (v: 'date' | 'on' | 'off') => void = () => {};
  onEcoPop: (zone: number, sp: string, n: number) => void = () => {};
  /** 구역 목록 (main이 채운다) */
  ecoZones: () => { id: number; name: string; pop: { sp: string; name: string; n: number; cap: number }[] }[] = () => [];
  /** 고른 구역 */
  get ecoZone() { return Number(this.el.querySelector<HTMLSelectElement>('[data-ecoz]')?.value ?? -1); }
  /** 구역 고르기 목록·종 슬라이더 다시 */
  /** 광맥: 생성 검사 (시드 여러 개) · 광산 장면 · 매장량 바로 정하기 · 즉시 고갈 */
  onVeinCheck: () => string = () => '';
  onMineScene: () => void = () => {};
  /** 신분·땅: 땅 나누기 장면 · 판정 지금 · 대기 건너뛰기 · 고른 가구 신분 바꾸기 */
  onLandScene: () => void = () => {};
  /** 다리 테스트 장면 (next = 다음 다리로) */
  onBridgeScene: (next: boolean) => void = () => {};
  onClassCheck: () => void = () => {};
  onClassSkip: () => void = () => {};
  /** 서당·잡과·관직: 학업 올리기 · 지금 수료 · 지금 잡과 · 모두 합격 · 향리 가문 지금 */
  /** 전투 (systems/CombatSystem) */
  onWar: (act: string) => void = () => {};
  /** AI 칸: 지금 상태 글 (1초마다) · 위협 켜기/끄기 */
  aiInfo: () => string = () => '';
  /** 팔도 AI 세력 상태 (main) */
  campInfo: () => string = () => '';
  /** 관찰 표에서 고른 자리로 (고을 좌표) */
  onLook: (x: number, z: number) => void = () => {};
  threats: () => { bandits: boolean; waegu: boolean } = () => ({ bandits: true, waegu: true });
  onThreat: (k: 'bandits' | 'waegu', on: boolean) => void = () => {};
  onEdu: (act: 'study' | 'graduate' | 'exam' | 'pass' | 'hyangri', on?: boolean) => void = () => {};
  onClassForce: (to: 'cheonmin' | 'sangmin' | 'gentry') => void = () => {};
  onVeinSet: (id: number, left: number) => void = () => {};
  veinList: () => { id: number; name: string; left: number; max: number }[] = () => [];
  refreshVeins() {
    const sel = this.el.querySelector<HTMLSelectElement>('[data-vein]')!;
    const cur = sel.value;
    const vs = this.veinList();
    sel.innerHTML = vs.map((v) => `<option value="${v.id}">${v.name} ${Math.floor(v.left)}/${v.max}</option>`).join('');
    if (vs.some((v) => String(v.id) === cur)) sel.value = cur;
    const v = vs.find((q) => String(q.id) === sel.value);
    const inp = this.el.querySelector<HTMLInputElement>('[data-veinl]')!;
    if (v) { inp.max = String(v.max); inp.value = String(Math.floor(v.left)); this.el.querySelector<HTMLElement>('[data-veinlv]')!.textContent = `${Math.floor(v.left)}/${v.max}`; }
  }
  refreshEco() {
    const sel = this.el.querySelector<HTMLSelectElement>('[data-ecoz]')!;
    const cur = sel.value;
    const zs = this.ecoZones();
    sel.innerHTML = zs.map((z) => `<option value="${z.id}">${z.name}</option>`).join('');
    if (zs.some((z) => String(z.id) === cur)) sel.value = cur;
    const z = zs.find((q) => String(q.id) === sel.value);
    const box = this.el.querySelector<HTMLElement>('[data-ecopop]')!;
    box.innerHTML = z ? z.pop.map((p) => `<label class="dbg-slider"><span>${p.name}</span><input type="range" min="0" max="${p.cap}" step="1" value="${Math.floor(p.n)}" data-esp="${p.sp}"><b>${Math.floor(p.n)}/${p.cap}</b></label>`).join('') : '';
    box.querySelectorAll<HTMLInputElement>('[data-esp]').forEach((i) => i.addEventListener('input', () => {
      (i.nextElementSibling as HTMLElement).textContent = `${i.value}/${i.max}`;
      this.onEcoPop(this.ecoZone, i.dataset.esp!, Number(i.value));
    }));
  }
  onEmptyJars: () => void = () => {};
  onWellRadius: (on: boolean) => void = () => {};
  private radiusRow: HTMLElement;
  /** 판정 시간 표시 */
  setPerf(txt: string) { this.el.querySelector<HTMLElement>('[data-perfv]')!.innerHTML = txt; }
  private radiusIn: HTMLInputElement;
  private sel: BuildingState | undefined;

  constructor(root: HTMLElement, private construction: ConstructionSystem, crew: DebugCrewSystem) {
    this.el = document.createElement('div');
    this.el.className = 'dbg hanji';
    const defs = Registry.buildings();
    this.el.innerHTML = `
      <div class="dbg-title">개발자 도구 <span class="muted">F4</span></div>
      <div class="dbg-sec">기본 설정</div>
      <div class="dbg-row"><span>건설 배속</span>
        <span class="seg" data-g="speed">
          <button class="btn on" data-v="1">1×</button><button class="btn" data-v="5">5×</button><button class="btn" data-v="20">20×</button>
        </span></div>
      <label class="dbg-row chk"><span>자재 자동 공급</span><input type="checkbox" id="dbg-supply"></label>
      <label class="dbg-row chk"><span>자원 장부 검사 (콘솔 경고)</span><input type="checkbox" id="dbg-ledger"></label>
      <label class="dbg-row"><span>세력 (수정자)</span><select data-faction><option value="">없음</option>${FACTIONS.map((f) => `<option value="${f.id}">${f.name}</option>`).join('')}</select></label>
      <div class="dbg-sec">건물 짓기</div>
      ${BUILDING_TAGS.map((t) => {
        const ds = defs.filter((d) => !d.annexOf && menuTag(d).id === t.id);
        return ds.length ? `<div class="dbg-cat">${t.name}</div><div class="dbg-grid">${ds.map((d) => `<button class="btn" data-spawn="${d.id}">${d.name}</button>`).join('')}</div>` : '';
      }).join('')}
      <div class="dbg-hint">클릭 짓기 · R 회전 · Tab 변형 · Shift+클릭 계속 짓기 · Esc 취소</div>
      <div class="dbg-sec">한반도 지도 초안</div>
      <div class="dbg-hint">한반도 전체가 하나인 새 지도를 둘러봅니다. 지금 게임은 닫힙니다 (저장하지 않은 진행은 사라짐)</div>
      <div class="dbg-grid">${KOREA_SIZES.map((k) => `<button class="btn" data-korea="${k.id}">${k.name} (1/${k.id})</button>`).join('')}</div>
      <label class="dbg-row chk"><span>크기에 맞춘 전쟁 시기 보정 (다음 새 게임부터)</span><input type="checkbox" id="dbg-tune"${userSettings.worldTune ? ' checked' : ''}></label>
      <div class="dbg-sec">건물 갤러리</div>
      <div class="dbg-grid"><button class="btn" data-act="gallery">모든 건물·변형 펼치기</button></div>
      <div class="dbg-row"><button class="btn" data-act="jointcheck">벽 맞물림 검사 (모든 건물)</button></div>
      <div class="dbg-row"><button class="btn" data-act="integrity">모양 무결성 검사 (건물 · 지형)</button></div>
      <div class="dbg-row"><select data-view></select><button class="btn" data-act="viewload">시점 보기</button><button class="btn" data-act="viewsave">지금 시점 저장</button></div>
      <label class="dbg-slider"><span>진행도</span><input type="range" min="0" max="100" value="100" data-gp><b data-gpv>100%</b></label>
      <label class="dbg-slider"><span>소품 재고</span><input type="range" min="0" max="100" value="100" data-stock><b data-stv>100%</b></label>
      <label class="dbg-slider"><span>채석장 저장량</span><input type="range" min="0" max="100" value="50" data-buf><b data-bufv>50%</b></label>
      <div class="dbg-sec">백성 갤러리</div>
      <div class="dbg-grid"><button class="btn" data-act="people">남·여·아이·병사 세우기</button></div>
      <label class="dbg-row"><span>동작</span><select data-motion>${MOTIONS.map(([id, n]) => `<option value="${id}">${n}</option>`).join('')}</select></label>
      <div class="dbg-sec">서당 · 발전표</div>
      <div class="dbg-grid">
        <button class="btn" data-xd="know100">학식 +100</button><button class="btn" data-xd="know1000">학식 +1000</button>
        <button class="btn" data-xd="finishCur">연구 중 항목 마치기</button><button class="btn" data-xd="finishAll">모두 마치기</button>
        <button class="btn" data-xd="resetRes">발전표 초기화</button><button class="btn" data-xd="gentry">양반 가구 넣기</button>
      </div>
      <div class="dbg-sec">군사</div>
      <div class="dbg-grid">
        <button class="btn" data-xd="podol5">포졸 5명</button><button class="btn" data-xd="podol20">포졸 20명</button>
        <button class="btn" data-xd="trainDone">훈련 즉시 끝</button><button class="btn" data-xd="squadPaths">부대 이동 경로 보기</button>
        <button class="btn" data-xd="podolGallery">포졸 동작 갤러리</button><button class="btn" data-xd="weaponGallery">무기 자세 확인</button>
      </div>
      <div class="dbg-sec">짐 보기 <span class="muted">(동작: 나르기·싣기·내리기)</span></div>
      <label class="dbg-row"><span>자원</span><select data-cres>${RESOURCES.filter((r) => r.id !== 'coin').map((r) => `<option value="${r.id}"${r.id === 'stone' ? ' selected' : ''}>${r.name}</option>`).join('')}</select></label>
      <label class="dbg-slider"><span>나르는 양</span><input type="range" min="0" max="100" value="100" data-camt><b data-camtv>최대</b></label>
      <label class="dbg-slider"><span>방향</span><input type="range" min="0" max="360" value="0" data-cyaw><b data-cyawv>0°</b></label>
      <label class="dbg-row chk"><span>자동 회전</span><input type="checkbox" data-cspin></label>
      <div class="dbg-grid"><button class="btn" data-act="age">나이 +5년</button><button class="btn" data-act="crowd">주민 300명</button></div>
      <div class="dbg-sec">건설 노동 <span class="muted">(인원은 선택한 공사 현장에 적용)</span></div>
      <div class="dbg-grid"><button class="btn" data-act="buildtest">건설 테스트 장면</button></div>
      <label class="dbg-slider"><span>현장 인원</span><input type="range" min="1" max="${LABOR.build.maxCrew}" value="${LABOR.build.defaultCrew}" data-crew><b data-crewv>-</b></label>
      <label class="dbg-row chk"><span>작업 지점 점 (선택 현장)</span><input type="checkbox" data-spots></label>
      <label class="dbg-row chk"><span>점프 검사 (콘솔 경고)</span><input type="checkbox" data-jump></label>
      <label class="dbg-row chk"><span>충돌체 보기 (막힘·디딤·문·쉬는 자리)</span><input type="checkbox" data-colview></label>
      <label class="dbg-row chk"><span>기와 결 화살표 (파랑 물매 · 빨강 기와 줄)</span><input type="checkbox" data-grainview></label>
      <div class="dbg-row"><button data-act="graincheck">기와 결·마루 들뜸 검사 (모든 기와 건물)</button></div>
      <div class="dbg-grid"><button class="btn" data-act="coltest">충돌 테스트 장면</button><button class="btn" data-act="restest">주민 장면 (완공)</button></div>
      <div class="dbg-grid"><button class="btn" data-act="foresttest">벌목·채석 장면</button><button class="btn" data-act="forestperf">벌목·채석 3+3</button></div>
      <label class="dbg-slider"><span>구덩이 깊이 단계</span><input type="range" min="-1" max="${PIT.deepen.steps}" value="-1" data-pitd><b data-pitdv>끔</b></label>
      <div class="dbg-grid"><button class="btn" data-act="pitdone">구덩이 공정 끝내기</button></div>
      <div class="dbg-row"><span>시각</span><span class="seg"><button class="btn" data-skip="morning">아침</button><button class="btn" data-skip="noon">한낮</button><button class="btn" data-skip="night">밤</button></span></div>
      <div class="dbg-row"><span>하루 배속</span><span class="seg" data-g="day"><button class="btn on" data-v="1">×1</button><button class="btn" data-v="10">×10</button><button class="btn" data-v="40">×40</button></span></div>
      <div class="dbg-sec">물 <span class="muted">(우물·물통·물 긷기)</span></div>
      <div class="dbg-grid"><button class="btn" data-act="welltest">우물 장면</button><button class="btn" data-act="wellperf">성능: 50가구·우물 5</button></div>
      <div class="dbg-grid"><button class="btn" data-act="gentryscene">양반가 장면</button></div>
      <div class="dbg-grid"><button class="btn" data-act="claytest">흙채취장 장면</button><button class="btn" data-act="econtest">자원 흐름 (자동 공급 끔)</button></div>
      <div class="dbg-row"><span>물 쓰는 속도</span><span class="seg" data-g="wuse"><button class="btn on" data-v="1">×1</button><button class="btn" data-v="10">×10</button><button class="btn" data-v="50">×50</button></span></div>
      <div class="dbg-grid"><button class="btn" data-act="emptyjars">모든 물통 비우기</button></div>
      <label class="dbg-row chk"><span>우물 반경 보기</span><input type="checkbox" data-wellr></label>
      <div class="dbg-sec">신분·땅 <span class="muted">(천민 → 상민 · 자작지)</span></div>
      <div class="dbg-grid"><button class="btn" data-act="bridgescene">다리 테스트 (강마다 다리·나루)</button><button class="btn" data-act="bridgenext">다음 다리 보기</button></div>
      <div class="dbg-grid"><button class="btn" data-act="landscene">땅 나누기 장면 (3가구)</button><button class="btn" data-act="classcheck">신분 판정 지금</button></div>
      <div class="dbg-grid"><button class="btn" data-act="classskip">승급 대기·유예 건너뛰기</button></div>
      <div class="dbg-row"><span>고른 가구 신분</span><span class="seg"><button class="btn" data-cls="cheonmin">천민</button><button class="btn" data-cls="sangmin">상민</button><button class="btn" data-cls="jungin">중인</button><button class="btn" data-cls="gentry">양반</button></span></div>
      <div class="dbg-sec">서당·잡과·관직 <span class="muted">(중인 · 향리)</span></div>
      <div class="dbg-grid"><button class="btn" data-edu="study">학생 학업 +30</button><button class="btn" data-edu="graduate">학생 모두 지금 수료</button></div>
      <div class="dbg-grid"><button class="btn" data-edu="exam">잡과 지금 열기</button><button class="btn" data-edu="hyangri">향리 가문 지금 오기</button></div>
      <label class="dbg-row chk"><span>잡과 모두 합격</span><input type="checkbox" data-edupass></label>
      <div class="dbg-sec">전투 <span class="muted">(근접·사기·패주·건물 내구도)</span></div>
      <div class="dbg-grid"><button class="btn" data-war="scene">전투 장면 (포졸 10 대 적 10)</button><button class="btn" data-war="flank">측면 시험 (정면 + 옆 부대)</button></div>
      <div class="dbg-grid"><button class="btn" data-war="enemy">적 부대 10명 (화면 가운데)</button><button class="btn" data-war="raid">적 부대가 고른 건물 공격</button></div>
      <div class="dbg-grid"><button class="btn" data-war="plunder">마을 습격 (창고 약탈)</button><button class="btn" data-war="alarm">경보 울리기 / 풀기</button></div>
      <div class="dbg-grid"><button class="btn" data-war="bden">도적 산채 세우기</button><button class="btn" data-war="braid">도적 습격 (지금)</button></div>
      <div class="dbg-grid"><button class="btn" data-war="bgo">산채 보기</button><button class="btn" data-war="bhp0">산채 부수기</button></div>
      <div class="dbg-grid"><button class="btn" data-war="bstat">도적 상태</button><button class="btn" data-war="waegu">왜구 (칼·창 8 + 활 6) 대 포졸 10</button></div>
      <div class="dbg-grid"><button class="btn" data-war="hp30">고른 건물 내구도 30%</button><button class="btn" data-war="hp0">고른 건물 무너뜨리기</button></div>
      <div class="dbg-grid"><button class="btn" data-war="clear">적 모두 지우기</button><button class="btn" data-war="morale">적 사기 바닥 (패주)</button></div>
      <div class="dbg-sec">공성 테스트 <span class="muted">(목책 · 토성 · 석축 읍성)</span></div>
      <div class="dbg-grid"><button class="btn" data-war="sg:scene">세 마을 세우기</button><button class="btn" data-war="sg:next">다음 마을 보기</button></div>
      <div class="dbg-grid"><button class="btn" data-war="sg:bije+bije">비제로 치기</button><button class="btn" data-war="sg:unje">운제로 치기</button></div>
      <div class="dbg-grid"><button class="btn" data-war="sg:nucha">공성탑으로 치기</button><button class="btn" data-war="sg:dangcha">당차로 치기</button></div>
      <div class="dbg-grid"><button class="btn" data-war="sg:tuseokgi+tuseokgi">투석기로 치기</button><button class="btn" data-war="sg:fire">불화살 · 맨손</button></div>
      <div class="dbg-grid"><button class="btn" data-war="sg:make">현장 제작부터 (운제·당차)</button><button class="btn" data-war="sg:clip">뚫림 검사 결과</button></div>
      <div class="dbg-sec">AI <span class="muted">(지역 위협 — 도적·왜구 · 외교 대상 아님)</span></div>
      <div class="dbg-ai" data-aiinfo></div>
      <label class="dbg-row chk"><span>도적 켜기</span><input type="checkbox" data-threat="bandits"></label>
      <label class="dbg-row chk"><span>왜구 켜기 (바다가 닿는 지역만)</span><input type="checkbox" data-threat="waegu"></label>
      <div class="dbg-grid"><button class="btn" data-war="wraid">왜구 습격 (지금)</button><button class="btn" data-war="wgo">왜선 보기</button></div>
      <div class="dbg-grid"><button class="btn" data-war="wbye">왜구 돌려보내기</button><button class="btn" data-war="braid">도적 습격 (지금)</button></div>
      <div class="dbg-sec">팔도 AI 세력 <span class="muted">(전략·외교·부대)</span></div>
      <div class="dbg-ai" data-campinfo></div>
      <div class="dbg-grid"><button class="btn" data-war="cmap">팔도 지도 열기</button><button class="btn" data-war="cwar">이웃 AI가 선전포고</button></div>
      <div class="dbg-grid"><button class="btn" data-war="carmy">적 부대 12명이 이리로</button><button class="btn" data-war="cgate">길목 보기 (차례로)</button></div>
      <div class="dbg-grid"><button class="btn" data-war="ctest">AI만 10년 시험 (따로 셈)</button><button class="btn" data-war="ccal">보정: 간추린 셈 대 실제</button></div>
      <div class="dbg-sec">광맥·광산 <span class="muted">(구리·철·금)</span></div>
      <div class="dbg-grid"><button class="btn" data-act="veincheck">광맥 생성 검사 (${VEIN.checkRuns} 시드)</button><button class="btn" data-act="minescene">광산 장면 (3곳 × 5명)</button></div>
      <div class="dbg-row" data-veinres></div>
      <div class="dbg-row"><span>광맥</span><select data-vein></select></div>
      <label class="dbg-slider"><span>남은 매장량</span><input type="range" min="0" max="1000" step="1" value="0" data-veinl><b data-veinlv>-</b></label>
      <div class="dbg-grid"><button class="btn" data-act="veinout">이 광맥 즉시 고갈</button><button class="btn" data-act="veinfull">가득 채우기</button></div>
      <div class="dbg-sec">생태 <span class="muted">(서식 구역·개체 수)</span></div>
      <div class="dbg-grid"><button class="btn" data-act="ecoscene">사냥 장면</button><button class="btn" data-act="fishscene">낚시 장면</button></div>
      <div class="dbg-grid"><button class="btn" data-act="ecorespawn">재등장 시계 건너뛰기</button></div>
      <div class="dbg-row"><span>큰물</span><span class="seg" data-g="flood"><button class="btn on" data-v="date">날짜대로</button><button class="btn" data-v="on">켬</button><button class="btn" data-v="off">끔</button></span></div>
      <div class="dbg-row"><span>생태 배속</span><span class="seg" data-g="eco"><button class="btn on" data-v="1">×1</button><button class="btn" data-v="10">×10</button><button class="btn" data-v="100">×100</button></span></div>
      <div class="dbg-row"><span>구역</span><select data-ecoz></select></div>
      <div data-ecopop></div>
      <div class="dbg-grid"><button class="btn" data-act="ecohunt">잡기 (25%)</button><button class="btn" data-act="ecoext">구역 즉시 멸종</button></div>
      <div class="dbg-sec">길 <span class="muted">(배속은 위 건설 배속과 같다)</span></div>
      <div class="dbg-grid"><button class="btn" data-act="speedtest">속도 비교</button><button class="btn" data-act="jointest">길 연결 테스트</button></div>
      <label class="dbg-row chk"><span>길 와이어프레임</span><input type="checkbox" data-wire></label>
      <label class="dbg-row chk"><span>일꾼 경로 보기</span><input type="checkbox" data-paths></label>
      <div class="dbg-sec">부지·가구 <span class="muted">(담장 배속은 건설 배속과 같다)</span></div>
      <div class="dbg-row"><span>혼인·출산 배속</span>
        <span class="seg" data-g="birth">
          <button class="btn on" data-v="1">1×</button><button class="btn" data-v="10">10×</button><button class="btn" data-v="60">60×</button>
        </span></div>
      <div class="dbg-grid"><button class="btn" data-act="walls">모든 담장 완공</button><button class="btn" data-act="couple">선택 부지에 부부</button></div>
      <div class="dbg-grid"><button class="btn" data-act="save">저장</button><button class="btn" data-act="load">불러오기</button></div>
      <div class="dbg-sec">점유·길찾기</div>
      <label class="dbg-row chk"><span>점유 영역 (몸채 빨강·처마 노랑·출입 파랑)</span><input type="checkbox" data-occ></label>
      <label class="dbg-row chk"><span>길찾기 격자 (막힌 칸, 화면 가운데 60m)</span><input type="checkbox" data-pgrid></label>
      <div class="dbg-grid"><button class="btn" data-act="occtest">곡선 길 분할·15° 회전 장면</button><button class="btn" data-act="perf">배치 판정 시간</button></div>
      <div class="dbg-hint" data-perfv></div>
      <div class="dbg-sec">선택한 건물 <span class="muted" data-selinfo>— 없음</span></div>
      <div class="dbg-grid stages" data-stages></div>
      <label class="dbg-row hidden" data-radrow><span>채집 구역 반경 (m)</span><input type="number" min="2" max="80" step="1" data-radius style="width:4.5em"></label>
      <div class="dbg-grid"><button class="btn" data-act="restart">처음부터</button><button class="btn" data-act="delete">허물기</button></div>
      <div class="dbg-grid"><button class="btn" data-act="reset">전체 초기화</button></div>
    `;
    root.appendChild(this.el);
    this.collapse();
    this.stageBox = this.el.querySelector('[data-stages]')!;
    this.crewEl = this.el.querySelector('[data-crewv]')!;
    this.selInfo = this.el.querySelector('[data-selinfo]')!;
    this.radiusRow = this.el.querySelector('[data-radrow]')!;
    this.radiusIn = this.el.querySelector('[data-radius]')!;
    this.radiusIn.addEventListener('change', () => {
      const r = Number(this.radiusIn.value);
      if (this.sel && Number.isFinite(r)) this.onRadius(this.sel.uid, r);
      this.refresh();
    });
    this.el.querySelector<HTMLSelectElement>('[data-faction]')!.addEventListener('change', (e) => {
      this.onFaction((e.target as HTMLSelectElement).value || undefined);
    });

    this.el.querySelectorAll<HTMLButtonElement>('[data-g="speed"] button').forEach((b) =>
      b.addEventListener('click', () => {
        crew.speed = Number(b.dataset.v);
        this.el.querySelectorAll('[data-g="speed"] button').forEach((x) => x.classList.toggle('on', x === b));
      }));
    const crewIn = this.el.querySelector<HTMLInputElement>('[data-crew]')!;
    crewIn.addEventListener('input', () => {
      this.crewEl.textContent = crewIn.value;
      if (this.sel) this.onCrew(this.sel, Number(crewIn.value));
    });
    this.el.querySelector('[data-act="buildtest"]')!.addEventListener('click', () => this.onBuildTest(Number(crewIn.value)));
    this.el.querySelector<HTMLInputElement>('[data-spots]')!.addEventListener('change', (e) => this.onSpots((e.target as HTMLInputElement).checked));
    this.el.querySelector<HTMLInputElement>('[data-jump]')!.addEventListener('change', (e) => this.onJumpCheck((e.target as HTMLInputElement).checked));
    this.el.querySelector<HTMLInputElement>('[data-colview]')!.addEventListener('change', (e) => this.onColView((e.target as HTMLInputElement).checked));
    this.el.querySelector<HTMLInputElement>('[data-grainview]')!.addEventListener('change', (e) => this.onGrainView((e.target as HTMLInputElement).checked));
    this.el.querySelector('[data-act="integrity"]')!.addEventListener('click', () => this.onIntegrity());
    this.el.querySelector('[data-act="jointcheck"]')!.addEventListener('click', () => this.onJointCheck());
    this.el.querySelector('[data-act="viewsave"]')!.addEventListener('click', () => this.onViewSave());
    this.el.querySelector('[data-act="viewload"]')!.addEventListener('click', () => this.onViewLoad(this.el.querySelector<HTMLSelectElement>('[data-view]')!.value));
    this.el.querySelector('[data-act="graincheck"]')!.addEventListener('click', () => this.onGrainCheck());
    this.el.querySelector('[data-act="coltest"]')!.addEventListener('click', () => this.onColTest());
    this.el.querySelector('[data-act="restest"]')!.addEventListener('click', () => this.onResTest());
    this.el.querySelector('[data-act="foresttest"]')!.addEventListener('click', () => this.onForestTest(1));
    this.el.querySelector('[data-act="forestperf"]')!.addEventListener('click', () => this.onForestTest(3));
    this.el.querySelector('[data-act="pitdone"]')!.addEventListener('click', () => this.onPitDone());
    const pitIn = this.el.querySelector<HTMLInputElement>('[data-pitd]')!;
    pitIn.addEventListener('input', () => {
      const k = Number(pitIn.value);
      this.el.querySelector('[data-pitdv]')!.textContent = k < 0 ? '끔' : `${k}단`;
      this.onPitBench(k);
    });
    this.el.querySelector('[data-act="welltest"]')!.addEventListener('click', () => this.onWellTest(false));
    this.el.querySelector('[data-act="gentryscene"]')!.addEventListener('click', () => this.onGentryScene());
    this.el.querySelector('[data-act="wellperf"]')!.addEventListener('click', () => this.onWellTest(true));
    this.el.querySelector('[data-act="claytest"]')!.addEventListener('click', () => this.onClayTest());
    this.el.querySelector('[data-act="ecoscene"]')!.addEventListener('click', () => { this.onEcoScene(); this.refreshEco(); });
    this.el.querySelector('[data-act="fishscene"]')!.addEventListener('click', () => { this.onFishScene(); this.refreshEco(); });
    this.el.querySelector('[data-act="veincheck"]')!.addEventListener('click', () => {
      const box = this.el.querySelector<HTMLElement>('[data-veinres]')!;
      box.textContent = '검사 중…';
      setTimeout(() => { box.innerHTML = this.onVeinCheck(); }, 30);
    });
    this.el.querySelector('[data-act="minescene"]')!.addEventListener('click', () => { this.onMineScene(); this.refreshVeins(); });
    this.el.querySelector('[data-act="bridgescene"]')!.addEventListener('click', () => this.onBridgeScene(false));
    this.el.querySelector('[data-act="bridgenext"]')!.addEventListener('click', () => this.onBridgeScene(true));
    this.el.querySelector('[data-act="landscene"]')!.addEventListener('click', () => this.onLandScene());
    this.el.querySelector('[data-act="classcheck"]')!.addEventListener('click', () => this.onClassCheck());
    this.el.querySelector('[data-act="classskip"]')!.addEventListener('click', () => this.onClassSkip());
    this.el.querySelectorAll<HTMLElement>('[data-war]').forEach((b) => b.addEventListener('click', () => this.onWar(b.dataset.war!)));
    this.el.querySelectorAll<HTMLInputElement>('[data-threat]').forEach((c) => c.addEventListener('change', () => this.onThreat(c.dataset.threat as 'bandits' | 'waegu', c.checked)));
    const campBox = this.el.querySelector<HTMLElement>('[data-campinfo]');
    campBox?.addEventListener('click', (e) => { const at = (e.target as HTMLElement).closest<HTMLElement>('[data-look]')?.dataset.look?.split(',').map(Number); if (at) this.onLook(at[0], at[1]); });
    const aiBox = this.el.querySelector<HTMLElement>('[data-aiinfo]');
    setInterval(() => {
      if (!aiBox || !aiBox.offsetParent) return;
      aiBox.innerHTML = this.aiInfo();
      if (campBox) campBox.innerHTML = this.campInfo();
      const t = this.threats();
      this.el.querySelectorAll<HTMLInputElement>('[data-threat]').forEach((c) => { c.checked = t[c.dataset.threat as 'bandits' | 'waegu']; });
    }, 1000);
    this.el.querySelectorAll<HTMLElement>('[data-edu]').forEach((b) => b.addEventListener('click', () => this.onEdu(b.dataset.edu as 'study')));
    this.el.querySelector<HTMLInputElement>('[data-edupass]')!.addEventListener('change', (e) => this.onEdu('pass', (e.target as HTMLInputElement).checked));
    this.el.querySelectorAll<HTMLButtonElement>('[data-cls]').forEach((b) => b.addEventListener('click', () => this.onClassForce(b.dataset.cls as 'cheonmin' | 'sangmin' | 'gentry')));
    const vsel = this.el.querySelector<HTMLSelectElement>('[data-vein]')!;
    vsel.addEventListener('focus', () => this.refreshVeins());
    vsel.addEventListener('change', () => this.refreshVeins());
    const vin = this.el.querySelector<HTMLInputElement>('[data-veinl]')!;
    vin.addEventListener('input', () => { this.onVeinSet(Number(vsel.value), Number(vin.value)); this.el.querySelector<HTMLElement>('[data-veinlv]')!.textContent = `${vin.value}/${vin.max}`; });
    this.el.querySelector('[data-act="veinout"]')!.addEventListener('click', () => { this.onVeinSet(Number(vsel.value), 0); this.refreshVeins(); });
    this.el.querySelector('[data-act="veinfull"]')!.addEventListener('click', () => { this.onVeinSet(Number(vsel.value), Infinity); this.refreshVeins(); });
    this.el.querySelector('[data-act="ecorespawn"]')!.addEventListener('click', () => { this.onEcoRespawn(); this.refreshEco(); });
    this.el.querySelector('[data-act="ecohunt"]')!.addEventListener('click', () => { this.onEcoHunt(this.ecoZone); this.refreshEco(); });
    this.el.querySelector('[data-act="ecoext"]')!.addEventListener('click', () => { this.onEcoExtinct(this.ecoZone); this.refreshEco(); });
    const ecoSel = this.el.querySelector<HTMLSelectElement>('[data-ecoz]')!;
    ecoSel.addEventListener('change', () => this.refreshEco());
    ecoSel.addEventListener('pointerdown', () => { if (!ecoSel.options.length) this.refreshEco(); });
    this.el.querySelectorAll<HTMLButtonElement>('[data-g="flood"] button').forEach((b) => b.addEventListener('click', () => {
      this.el.querySelectorAll('[data-g="flood"] button').forEach((x) => x.classList.toggle('on', x === b));
      this.onFlood(b.dataset.v as 'date' | 'on' | 'off');
    }));
    this.el.querySelectorAll<HTMLButtonElement>('[data-g="eco"] button').forEach((b) => b.addEventListener('click', () => {
      this.el.querySelectorAll('[data-g="eco"] button').forEach((x) => x.classList.toggle('on', x === b));
      this.onEcoSpeed(Number(b.dataset.v));
    }));
    this.el.querySelector('[data-act="econtest"]')!.addEventListener('click', () => this.onEconTest());
    this.el.querySelector<HTMLInputElement>('#dbg-tune')!.addEventListener('change', (e) => setSetting('worldTune', (e.target as HTMLInputElement).checked));
    this.el.querySelector<HTMLInputElement>('#dbg-ledger')!.addEventListener('change', (e) => this.onLedger((e.target as HTMLInputElement).checked));
    this.el.querySelector('[data-act="emptyjars"]')!.addEventListener('click', () => this.onEmptyJars());
    this.el.querySelector<HTMLInputElement>('[data-wellr]')!.addEventListener('change', (e) => this.onWellRadius((e.target as HTMLInputElement).checked));
    this.el.querySelectorAll<HTMLButtonElement>('[data-g="wuse"] button').forEach((b) =>
      b.addEventListener('click', () => {
        this.onWaterUse(Number(b.dataset.v));
        this.el.querySelectorAll('[data-g="wuse"] button').forEach((x) => x.classList.toggle('on', x === b));
      }));
    this.el.querySelectorAll<HTMLButtonElement>('[data-skip]').forEach((b) => b.addEventListener('click', () => this.onTimeSkip(b.dataset.skip as 'night' | 'morning' | 'noon')));
    this.el.querySelectorAll<HTMLButtonElement>('[data-g="day"] button').forEach((b) =>
      b.addEventListener('click', () => {
        this.onDaySpeed(Number(b.dataset.v));
        this.el.querySelectorAll('[data-g="day"] button').forEach((x) => x.classList.toggle('on', x === b));
      }));
    this.el.querySelector<HTMLInputElement>('#dbg-supply')!.addEventListener('change', (e) => {
      crew.autoSupply = (e.target as HTMLInputElement).checked;
    });
    this.el.querySelectorAll<HTMLButtonElement>('[data-xd]').forEach((b) =>
      b.addEventListener('click', () => { b.classList.toggle('on'); this.onExtra(b.dataset.xd!, b.classList.contains('on')); }));
    this.el.querySelectorAll<HTMLButtonElement>('[data-spawn]').forEach((b) =>
      b.addEventListener('click', () => this.onSpawn(b.dataset.spawn!)));
    this.el.querySelector('[data-act="restart"]')!.addEventListener('click', () => {
      if (this.sel) construction.skipTo(this.sel, 0);
    });
    this.el.querySelector('[data-act="delete"]')!.addEventListener('click', () => {
      if (this.sel) construction.remove(this.sel.uid);
    });
    this.el.querySelectorAll<HTMLButtonElement>('[data-g="birth"] button').forEach((b) =>
      b.addEventListener('click', () => {
        this.onBirthSpeed(Number(b.dataset.v));
        this.el.querySelectorAll('[data-g="birth"] button').forEach((x) => x.classList.toggle('on', x === b));
      }));
    this.el.querySelector('[data-act="walls"]')!.addEventListener('click', () => this.onWallsDone());
    this.el.querySelector('[data-act="couple"]')!.addEventListener('click', () => this.onCouple());
    this.el.querySelector('[data-act="save"]')!.addEventListener('click', () => this.onSave());
    this.el.querySelector<HTMLInputElement>('[data-occ]')!.addEventListener('change', (e) => this.onOccView((e.target as HTMLInputElement).checked));
    this.el.querySelector<HTMLInputElement>('[data-pgrid]')!.addEventListener('change', (e) => this.onGridView((e.target as HTMLInputElement).checked));
    this.el.querySelector('[data-act="occtest"]')!.addEventListener('click', () => this.onOccTest());
    this.el.querySelector('[data-act="perf"]')!.addEventListener('click', () => this.onPerf());
    this.el.querySelector('[data-act="load"]')!.addEventListener('click', () => this.onLoad());
    this.el.querySelector('[data-act="reset"]')!.addEventListener('click', () => this.onReset());
    this.el.querySelectorAll<HTMLElement>('[data-korea]').forEach((b) => b.addEventListener('click', () => { location.search = `?korea=${b.dataset.korea}`; }));
    this.el.querySelector('[data-act="gallery"]')!.addEventListener('click', () => this.onGallery());
    this.el.querySelector('[data-act="people"]')!.addEventListener('click', () => this.onPeople());
    this.el.querySelector('[data-act="age"]')!.addEventListener('click', () => this.onAge(5));
    this.el.querySelector('[data-act="crowd"]')!.addEventListener('click', () => this.onCrowd(300));
    this.el.querySelector('[data-act="speedtest"]')!.addEventListener('click', () => this.onSpeedTest());
    this.el.querySelector('[data-act="jointest"]')!.addEventListener('click', () => this.onJoinTest());
    this.el.querySelector<HTMLInputElement>('[data-wire]')!.addEventListener('change', (e) => this.onWireframe((e.target as HTMLInputElement).checked));
    this.el.querySelector<HTMLInputElement>('[data-paths]')!.addEventListener('change', (e) => this.onShowPaths((e.target as HTMLInputElement).checked));
    this.el.querySelector<HTMLSelectElement>('[data-motion]')!.addEventListener('change', (e) => this.onMotion((e.target as HTMLSelectElement).value));
    const cres = this.el.querySelector<HTMLSelectElement>('[data-cres]')!, camt = this.el.querySelector<HTMLInputElement>('[data-camt]')!;
    const cyaw = this.el.querySelector<HTMLInputElement>('[data-cyaw]')!, cspin = this.el.querySelector<HTMLInputElement>('[data-cspin]')!;
    const sendCarry = () => {
      this.el.querySelector('[data-camtv]')!.textContent = camt.value === '100' ? '최대' : `${camt.value}%`;
      this.el.querySelector('[data-cyawv]')!.textContent = `${cyaw.value}°`;
      this.onCarryView({ res: cres.value, amt: Number(camt.value) / 100, yaw: (Number(cyaw.value) * Math.PI) / 180, spin: cspin.checked });
    };
    for (const el of [cres, camt, cyaw, cspin]) el.addEventListener('input', sendCarry);
    cres.addEventListener('change', sendCarry);
    const gp = this.el.querySelector<HTMLInputElement>('[data-gp]')!, gpv = this.el.querySelector('[data-gpv]')!;
    gp.addEventListener('input', () => { gpv.textContent = `${gp.value}%`; this.onGalleryProgress(Number(gp.value) / 100); });
    const st = this.el.querySelector<HTMLInputElement>('[data-stock]')!, stv = this.el.querySelector('[data-stv]')!;
    st.addEventListener('input', () => { stv.textContent = `${st.value}%`; this.onStock(Number(st.value) / 100); });
    const bf = this.el.querySelector<HTMLInputElement>('[data-buf]')!, bfv = this.el.querySelector('[data-bufv]')!;
    bf.addEventListener('input', () => { bfv.textContent = `${bf.value}%`; this.onBuffer(Number(bf.value) / 100); });
    this.refresh();
  }

  /** 임시 저장량 슬라이더 현재 값 (0~1) */
  get bufferFraction() {
    return Number(this.el.querySelector<HTMLInputElement>('[data-buf]')!.value) / 100;
  }

  /** 갤러리 슬라이더 현재 값 (0~1) */
  get galleryProgress() {
    return Number(this.el.querySelector<HTMLInputElement>('[data-gp]')!.value) / 100;
  }

  /**
   * 구역 접기: 구역 제목(.dbg-sec)을 버튼 줄로 모으고, 누른 구역 하나만 아래에 펼친다 (다시 누르면 닫힘).
   * 마지막으로 연 구역은 기억한다.
   */
  private collapse() {
    const KEY = 'sangryang.dbg.open';
    const tabs = document.createElement('div');
    tabs.className = 'dbg-tabs';
    const body = document.createElement('div');
    body.className = 'dbg-body';
    const groups: { btn: HTMLButtonElement; box: HTMLDivElement; name: string }[] = [];
    let box: HTMLDivElement | null = null;
    for (const el of [...this.el.children]) {
      if (el.classList.contains('dbg-title')) continue;
      if (el.classList.contains('dbg-sec')) {
        const name = (el.firstChild?.textContent ?? '').trim();
        const hint = el.querySelector('.muted:not([data-selinfo])');
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.textContent = name;
        box = document.createElement('div');
        box.className = 'dbg-group hidden';
        if (hint) { const h = document.createElement('div'); h.className = 'dbg-hint'; h.append(...hint.childNodes); box.appendChild(h); hint.remove(); }
        // '선택한 건물' 옆 정보 표시는 펼친 구역 위에 그대로 둔다
        const info = el.querySelector('[data-selinfo]');
        if (info) box.prepend(info);
        el.remove();
        tabs.appendChild(btn);
        body.appendChild(box);
        groups.push({ btn, box, name });
        continue;
      }
      if (box) box.appendChild(el);
    }
    const open = (name: string | null) => {
      for (const g of groups) {
        const on = g.name === name;
        g.box.classList.toggle('hidden', !on);
        g.btn.classList.toggle('on', on);
      }
      try { localStorage.setItem(KEY, name ?? ''); } catch { /* 없음 */ }
    };
    for (const g of groups) g.btn.addEventListener('click', () => open(g.btn.classList.contains('on') ? null : g.name));
    this.el.append(tabs, body);
    let saved: string | null = null;
    try { saved = localStorage.getItem(KEY); } catch { /* 없음 */ }
    open(saved && groups.some((g) => g.name === saved) ? saved : null);
  }

  setSelected(b: BuildingState | undefined) {
    this.sel = b;
    this.refresh();
  }

  private refresh() {
    const b = this.sel;
    this.crewEl.textContent = b ? String(b.crew) : '-';
    if (b) this.el.querySelector<HTMLInputElement>('[data-crew]')!.value = String(b.crew);
    if (!b) {
      this.radiusRow.classList.add('hidden');
      this.selInfo.textContent = '— 건물을 클릭하세요';
      this.stageBox.innerHTML = '';
      return;
    }
    const def = Registry.building(b.defId);
    this.selInfo.textContent = `— ${def.name}`;
    const g = gatherOf(def);
    this.radiusRow.classList.toggle('hidden', !g);
    if (g) this.radiusIn.value = String(Math.round(b.workArea?.radius ?? g.workArea?.defaultRadius ?? 25));
    const ids = [...this.construction.stages(b).map((s) => s.id), 'complete' as const];
    this.stageBox.innerHTML = ids.map((id, i) =>
      `<button class="btn" data-skip="${i}" title="${STAGE_INFO[id].desc}">${i + 1}. ${STAGE_INFO[id].name}</button>`).join('');
    this.stageBox.querySelectorAll<HTMLButtonElement>('[data-skip]').forEach((btn) =>
      btn.addEventListener('click', () => { if (this.sel) this.construction.skipTo(this.sel, Number(btn.dataset.skip)); }));
  }
}
