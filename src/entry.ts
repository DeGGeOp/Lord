import { reportFailure, watchGlobalErrors } from './ui/ErrorBanner';

// 시작: 주소에 ?korea 가 있으면 한반도 지도 초안, 아니면 게임
watchGlobalErrors();
const failed = (e: unknown) => reportFailure('게임 읽기', e);
if (new URLSearchParams(location.search).has('korea')) void import('./korea/main').catch(failed);
else if (new URLSearchParams(location.search).has('ink')) void import('./lobby/proto').catch(failed);   // 로비 배경 시안
else void import('./main').catch(failed);
