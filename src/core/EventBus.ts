/**
 * 타입 안전 이벤트 버스. 시스템끼리 직접 참조하지 않고 이벤트로만 소통한다.
 * 새 이벤트는 GameEvents 인터페이스에 키를 추가하면 된다.
 */
export interface GameEvents {
  'game:tick': { dt: number; tick: number };
  'world:ready': { seed: number };
  'camera:moved': { x: number; z: number };
}

type Handler<T> = (payload: T) => void;

export class EventBus<E extends object = GameEvents> {
  private handlers = new Map<keyof E, Set<Handler<any>>>();

  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler);
    return () => set!.delete(handler);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    this.handlers.get(type)?.forEach((h) => h(payload));
  }
}
