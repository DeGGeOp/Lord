import { reboot } from '../core/Boot';
import { deleteSlot, exportSlot, importFile, readSlot, snapsToLive } from '../core/SaveSlots';
import { migrateSave, OLD_WORLD, saveProblem, type SaveData } from '../core/Save';
import type { CampaignSettings } from '../data/ai/difficulty';
import { region } from '../data/regions';
import { worldSize } from '../data/worldSizes';
import { dialog, type SlotTools } from './Dialog';

/** 저장 칸 불러오기·새 게임 시작 — 로비(가벼운 로비 · 마을 로비)와 게임이 함께 쓴다 */

/** 로비의 [새 게임] (게임 안에서는 없으므로 로비로 돌아간다) */
export const lobbyHooks: { newGame: (() => void) | null } = { newGame: null };
export const regionName = (id?: string) => region(id).name;

/** 불러올 수 없음을 알린다 */
export function loadFail(why: string) {
  dialog({ title: '불러올 수 없는 저장', body: `<p class="dlg-note">${why.replace(/\.$/, '')}.${why === OLD_WORLD ? ' 이제 아홉 지역이 한반도 지도 한 장에 이어져 있습니다. 새 게임으로 시작해 주세요.' : ''} 저장은 지우지 않고 그대로 두었습니다.</p>`,
    buttons: [{ label: '닫기' }, { label: '새 게임', primary: true, onClick: () => (lobbyHooks.newGame ? lobbyHooks.newGame() : reboot({})) }] });
}
/** 불러오다 실패해 로비로 돌아왔을 때 알릴 글 */
const LOAD_ERROR = 'sangryang.loadError';
export function loadBroken(e: unknown) {
  console.error('[불러오기]', e);
  try { sessionStorage.setItem(LOAD_ERROR, `저장을 불러오다 문제가 생겨 로비로 돌아왔습니다 (${e instanceof Error ? e.message : String(e)})`); } catch { /* 없음 */ }
  reboot({});
}
/** 로비가 떴을 때: 불러오다 돌아온 까닭이 있으면 알린다 */
export function showLoadError() {
  const why = sessionStorage.getItem(LOAD_ERROR);
  if (why) { sessionStorage.removeItem(LOAD_ERROR); loadFail(why); }
}
/** 저장 칸을 불러온다: 시드·지역·크기를 미리 읽어 그 값으로 바로 다시 세운다 (한 번만 다시 읽기) */
export async function bootSlot(slot: string) {
  const raw = (await readSlot(slot)) as SaveData | null, why = saveProblem(raw);
  if (why || !raw) { loadFail(why ?? '저장 데이터가 없습니다'); return; }
  if (!(await snapsToLive(slot))) { loadFail('다른 지역의 저장을 옮기지 못했습니다. 브라우저 저장 공간을 확인해 주세요'); return; }
  reboot({ action: 'load', slot, seed: raw.seed, region: raw.region, open: raw.open, padFill: migrateSave(raw)?.padFill });
}
/** 저장 칸 단추 (목록 화면): 내보내기 · 지우기 · 파일에서 가져오기 */
export const slotTools: SlotTools = {
  async exportFile(slot) {
    const f = await exportSlot(slot);
    if (!f) return '저장 데이터가 없습니다';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f.blob); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return null;
  },
  importFile, remove: deleteSlot,
};
/** 지역 선택에서 고른 값 — 다시 읽은 뒤 게임이 가져간다 */
export const NEW_SETTINGS = 'sangryang.newSettings';
export function startNew(id: string, seed: number, set: CampaignSettings) {
  try { sessionStorage.setItem(NEW_SETTINGS, JSON.stringify(set)); } catch { /* 없음 */ }
  reboot({ action: 'new', region: id, seed, open: set.world ? worldSize(set.world).den : undefined });
}
