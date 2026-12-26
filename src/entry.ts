// 시작: 주소에 ?korea 가 있으면 한반도 지도 초안, 아니면 게임
if (new URLSearchParams(location.search).has('korea')) void import('./korea/main');
else void import('./main');
export {};
