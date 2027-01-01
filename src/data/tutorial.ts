/**
 * 길잡이 (튜토리얼): 순서대로 하나씩. 플레이어가 그 일을 하면 다음으로 넘어간다.
 * - want: [사실 이름, 수] — main의 tutorialFacts가 세는 값. more면 이 걸음이 시작된 뒤 늘어난 수로 본다
 * - point: 깜빡일 단추 (CSS 선택자). 앞쪽부터 보아 화면에 보이는 첫 단추만 깜빡인다
 * - {글쇠:id} 는 data/keys의 글쇠 이름으로 바뀐다
 */
export interface TutorialStep { id: string; title: string; text: string; want: [string, number][]; more?: boolean; point?: string[] }

export const TUTORIAL = {
  /** 살피는 간격 (초) · 다 했을 때 '잘했습니다'를 보이는 시간 (초) */
  check: 0.3,
  cheer: 1.4,
  steps: [
    { id: 'camera', title: '둘러보기', text: '{글쇠:forward}{글쇠:left}{글쇠:back}{글쇠:right}로 움직이고 {글쇠:turnLeft}·{글쇠:turnRight}로 돌려 보세요. 휠을 굴리면 가까워지고 멀어집니다.', want: [['camMove', 12], ['camTurn', 0.3]], more: true },
    { id: 'road', title: '길 내기', text: '아래 둥근 단추에서 길을 열어 소로를 고르고, 관아 앞길에 이어지게 두 점 이상 찍은 뒤 두 번 누르거나 {글쇠:confirm}를 누르세요. 부지와 건물은 길에 닿아야 합니다.', want: [['road', 1]], more: true, point: ['[data-pick="road:small"]', '[data-tab="roads"]', '[data-dock="road"]'] },
    { id: 'plot', title: '집터 잡기', text: '건축의 거주 갈래에서 민가 부지를 고르고 길가에 꼭짓점 네 개를 찍으세요. 첫 변이 길에 닿게 합니다. 잘못 찍으면 {글쇠:undo}로 되돌립니다.', want: [['plot:commoner', 1]], more: true, point: ['[data-pick="plot:commoner"]', '[data-tab="housing"]', '[data-dock="build"]'] },
    { id: 'house', title: '초가집 짓기', text: '같은 갈래에서 초가집을 골라 집터 안에 놓으세요. {글쇠:rotate}로 돌립니다. 터 닦기부터 지붕 덮기까지 아홉 단계를 마을 사람이 자재를 날라 짓습니다.', want: [['building:choga_house', 1]], point: ['[data-pick="building:choga_house"]', '[data-tab="housing"]', '[data-dock="build"]'] },
    { id: 'lumber', title: '벌목장', text: '나무가 가장 빨리 떨어집니다. 숲 가까이에 벌목장을 놓으세요.', want: [['building:lumber_camp', 1]], point: ['[data-pick="building:lumber_camp"]', '[data-tab="production"]', '[data-dock="build"]'] },
    { id: 'worker', title: '일꾼 보내기', text: '벌목장이 다 되면 눌러서 패널을 열고, 머리 아이콘 옆 더하기를 눌러 일꾼을 보내세요. 기다리는 동안 {글쇠:speed3}으로 시간을 빠르게 할 수 있습니다.', want: [['worker:lumber_camp', 1]], point: ['.bpanel:not(.hidden) [data-wrole="gather"] [data-wdelta="1"]', '.hd-speed [data-s="8"]'] },
    { id: 'store', title: '자재 창고', text: '관아의 임시 창고는 금방 찹니다. 자재 창고를 지으면 목재와 돌을 넉넉히 쌓아 둡니다.', want: [['building:storehouse', 1]], point: ['[data-pick="building:storehouse"]', '[data-tab="storage"]', '[data-dock="build"]'] },
    { id: 'field', title: '밭 일구기', text: '건축의 농사 갈래에서 밭이나 논을 골라 길가에 그리세요. 씨 뿌리고 거두는 일은 마을 사람이 알아서 합니다.', want: [['field', 1]], more: true, point: ['[data-pick="plot:dryfield"]', '[data-tab="farming"]', '[data-dock="build"]'] },
    { id: 'granary', title: '식량 창고', text: '거둔 곡식을 둘 식량 창고를 지으세요. 겨울에는 농사가 거의 되지 않으니 가을까지 서른 날치를 모아야 합니다.', want: [['building:granary', 1]], point: ['[data-pick="building:granary"]', '[data-tab="storage"]', '[data-dock="build"]'] },
    { id: 'well', title: '우물', text: '집 가까이 길가에 우물을 파면 물 긷는 걸음이 줄고 만족도가 오릅니다.', want: [['building:well', 1]], point: ['[data-pick="building:well"]', '[data-tab="public"]', '[data-dock="build"]'] },
    { id: 'save', title: '계절과 저장', text: '한 철은 서른 날입니다. 철이 바뀔 때와 십 분마다 저절로 저장되고, {글쇠:escape}를 눌러 멈춤 메뉴에서 직접 저장할 수도 있습니다. 한번 저장해 보세요.', want: [['save', 1]], more: true, point: ['.pause-menu [data-act="save"]', '.hud-date'] },
    { id: 'map', title: '팔도 정세', text: '이웃 고을에도 저마다 세력이 있습니다. 휠로 끝까지 멀어지면 한반도 지도가, {글쇠:map}을 누르면 외교와 군사를 보는 팔도 지도가 열립니다.', want: [['map', 1]], more: true, point: ['[data-pick="map:korea"]', '[data-tab="korea"]', '[data-dock="map"]'] },
  ] as TutorialStep[],
  end: { title: '이제 고을을 맡깁니다', text: '스무날 남짓이면 도적이 옵니다. 그 전에 창고를 채우고 서당과 연무장을 살펴보세요. 조작법은 {글쇠:help}, 지난 소식은 {글쇠:news}입니다. 이 길잡이는 설정에서 다시 켤 수 있습니다.' },
};
