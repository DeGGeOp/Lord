import type { BuildingState } from '../entities/Building';

/** 게임 전체 상태. Three.js 객체는 절대 넣지 않는다 (저장/불러오기 대상). */
export class GameState {
  seed: number;
  buildings: BuildingState[] = [];
  nextUid = 1;

  constructor(seed: number) {
    this.seed = seed;
  }

  building(uid: number): BuildingState | undefined {
    return this.buildings.find((b) => b.uid === uid);
  }

  newUid(): number {
    return this.nextUid++;
  }
}
