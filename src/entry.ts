import { isLobby, lobbyKind } from './core/Boot';
import { reportFailure, watchGlobalErrors } from './ui/ErrorBanner';

// 시작: 주소에 ?korea 가 있으면 한반도 지도, 로비면 게임 본편 없이 도는 수묵화 로비, 아니면 게임
watchGlobalErrors();
const failed = (e: unknown) => reportFailure('게임 읽기', e);
if (new URLSearchParams(location.search).has('korea')) void import('./korea/main').catch(failed);
else if (isLobby() && lobbyKind() === 'ink') void import('./lobby/main').catch(failed);
else void import('./main').catch(failed);
