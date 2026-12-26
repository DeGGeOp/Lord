/** 최근 명령 기록 (오류 보고서에 넣는다). 사람이 내린 명령만 적는다 — AI가 틱 안에서 내린 것은 빼고 */
export interface CommandEntry { day: number; name: string; args: string }
const MAX = 50;
const log: CommandEntry[] = [];

const brief = (v: unknown): string => {
  if (typeof v === 'number') return String(Math.round(v * 10) / 10);
  if (v === undefined || v === null || typeof v === 'boolean' || typeof v === 'string') return String(v);
  if (Array.isArray(v)) return v.length > 6 ? `[${v.length}개]` : `[${v.map(brief).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${['defId', 'key', 'id', 'type', 'x', 'z'].filter((k) => k in o && typeof o[k] !== 'object').map((k) => `${k}:${brief(o[k])}`).join(' ')}}`;
};

export const recentCommands = (): readonly CommandEntry[] => log;
export function record(day: number, name: string, args: unknown[]) {
  log.push({ day: Math.round(day * 100) / 100, name, args: args.map(brief).join(' ') });
  if (log.length > MAX) log.shift();
}

/** target의 명령을 부를 때마다 기록하게 감싼다 */
export function recordCalls(target: object, skip: string[], day: () => number, quiet: () => boolean) {
  const proto = Object.getPrototypeOf(target) as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(proto)) {
    const d = Object.getOwnPropertyDescriptor(proto, k);
    if (k === 'constructor' || skip.includes(k) || typeof d?.value !== 'function') continue;
    const fn = d.value as (...a: unknown[]) => unknown;
    Object.defineProperty(target, k, { value: (...a: unknown[]) => { if (!quiet()) record(day(), k, a); return fn.apply(target, a); }, configurable: true, writable: true });
  }
}
