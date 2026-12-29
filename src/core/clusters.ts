import type {
    GameEvent,
    HexCoord,
    HexDirection,
    QuestMode,
    TileData,
    TileType,
  } from './types';
  import { coordToKey, getNeighbor } from './hexMath';
  import { doTilesConnect, getEdgeTerrain, getQuestReward } from './rules';
  
  const ALL_DIRECTIONS: readonly HexDirection[] = [0, 1, 2, 3, 4, 5] as const;
  
  export interface ActiveQuestInfo {
    key: string;
    coord: HexCoord;
    target: number;
    mode: QuestMode;
    tileType: TileType;
  }
  
  export interface ClusterInfo {
    terrain: TileType;
    tiles: HexCoord[];
    keys: string[];
    size: number;
    openEdges: number;
    isClosed: boolean;
    activeQuests: ActiveQuestInfo[];
  }
  
  export interface QuestResolutionResult {
    updatedBoard: Record<string, TileData>;
    rewardPoints: number;
    rewardTiles: number;
    completedQuests: ActiveQuestInfo[];
    fadedQuests: ActiveQuestInfo[];
    events: GameEvent[];
  }
  
  /**
   * Obtiene los terrenos presentes en una loseta (1 en el MVP monotipo;
   * hasta 6 si en el futuro se define `edges`).
   */
  function getTileTerrains(tile: TileData): TileType[] {
    if (!tile.edges) {
      return [tile.type];
    }
    return Array.from(new Set(tile.edges));
  }
  
  /**
   * Recorre mediante BFS el grupo conectado de `terrainOverride` (o `startTile.type`)
   * a partir de `(startQ, startR)`. Devuelve `null` si la casilla inicial está vacía.
   */
  export function findCluster(
    board: Readonly<Record<string, TileData>>,
    startQ: number,
    startR: number,
    terrainOverride?: TileType,
  ): ClusterInfo | null {
    const startKey = coordToKey(startQ, startR);
    const startTile = board[startKey];
  
    if (!startTile) {
      return null;
    }
  
    const terrain = terrainOverride ?? startTile.type;
    const queue: HexCoord[] = [{ q: startQ, r: startR }];
    const visited = new Set<string>([startKey]);
  
    const tiles: HexCoord[] = [];
    const keys: string[] = [];
    const activeQuests: ActiveQuestInfo[] = [];
    let openEdges = 0;
  
    let head = 0;
    while (head < queue.length) {
      const currentCoord = queue[head++];
      const currentKey = coordToKey(currentCoord.q, currentCoord.r);
      const currentTile = board[currentKey];
  
      if (!currentTile) {
        continue;
      }
  
      tiles.push(currentCoord);
      keys.push(currentKey);
  
      if (
        currentTile.type === terrain &&
        currentTile.questTarget !== undefined &&
        !currentTile.questCompleted &&
        !currentTile.questFaded
      ) {
        activeQuests.push({
          key: currentKey,
          coord: currentCoord,
          target: currentTile.questTarget,
          mode: currentTile.questMode ?? 'atLeast',
          tileType: currentTile.type,
        });
      }
  
      for (const dir of ALL_DIRECTIONS) {
        if (getEdgeTerrain(currentTile, dir) !== terrain) {
          continue;
        }
  
        const neighborCoord = getNeighbor(currentCoord.q, currentCoord.r, dir);
        const neighborKey = coordToKey(neighborCoord.q, neighborCoord.r);
        const neighborTile = board[neighborKey];
  
        if (!neighborTile) {
          openEdges++;
          continue;
        }
  
        if (
          doTilesConnect(currentTile, dir, neighborTile) &&
          !visited.has(neighborKey)
        ) {
          visited.add(neighborKey);
          queue.push(neighborCoord);
        }
      }
    }
  
    return {
      terrain,
      tiles,
      keys,
      size: tiles.length,
      openEdges,
      isClosed: openEdges === 0,
      activeQuests,
    };
  }
  
  /**
   * Evalúa si un objetivo activo se acaba de completar, se desvaneció sin castigo
   * o sigue pendiente según el tamaño y cierre del grupo.
   */
  function evaluateQuestStatus(
    quest: ActiveQuestInfo,
    clusterSize: number,
    isClosed: boolean,
  ): 'completed' | 'faded' | 'pending' {
    if (quest.mode === 'exact') {
      if (isClosed && clusterSize === quest.target) {
        return 'completed';
      }
      if (clusterSize > quest.target || (isClosed && clusterSize < quest.target)) {
        return 'faded';
      }
      return 'pending';
    }
  
    // Modo estándar del MVP ('atLeast'): meta de N+ losetas conectadas
    if (clusterSize >= quest.target) {
      return 'completed';
    }
    if (isClosed) {
      return 'faded';
    }
    return 'pending';
  }
  
  /**
   * Resuelve de forma inmutable todos los objetivos afectados tras colocar una loseta
   * en `(placedQ, placedR)`: tanto el grupo que creció/se fusionó como los grupos
   * adyacentes que hayan podido quedar cerrados por esa colocación.
   */
  export function resolveQuestsAtPlacement(
    board: Readonly<Record<string, TileData>>,
    placedQ: number,
    placedR: number,
    turn: number,
  ): QuestResolutionResult {
    const placedKey = coordToKey(placedQ, placedR);
    const placedTile = board[placedKey];
  
    const updatedBoard: Record<string, TileData> = { ...board };
    const completedQuests: ActiveQuestInfo[] = [];
    const fadedQuests: ActiveQuestInfo[] = [];
    const events: GameEvent[] = [];
    let rewardPoints = 0;
    let rewardTiles = 0;
  
    if (!placedTile) {
      return {
        updatedBoard,
        rewardPoints,
        rewardTiles,
        completedQuests,
        fadedQuests,
        events,
      };
    }
  
    // Candidatos a inspeccionar: la casilla recién colocada y sus 6 vecinos existentes
    const coordsToInspect: HexCoord[] = [{ q: placedQ, r: placedR }];
    for (const dir of ALL_DIRECTIONS) {
      const neighbor = getNeighbor(placedQ, placedR, dir);
      if (board[coordToKey(neighbor.q, neighbor.r)]) {
        coordsToInspect.push(neighbor);
      }
    }
  
    // Evita evaluar dos veces el mismo grupo conectado
    const inspectedTileTerrains = new Set<string>();
  
    for (const coord of coordsToInspect) {
      const key = coordToKey(coord.q, coord.r);
      const tile = updatedBoard[key];
      if (!tile) {
        continue;
      }
  
      for (const terrain of getTileTerrains(tile)) {
        const visitToken = `${key}:${terrain}`;
        if (inspectedTileTerrains.has(visitToken)) {
          continue;
        }
  
        const cluster = findCluster(updatedBoard, coord.q, coord.r, terrain);
        if (!cluster) {
          continue;
        }
  
        for (const memberKey of cluster.keys) {
          inspectedTileTerrains.add(`${memberKey}:${terrain}`);
        }
  
        for (const quest of cluster.activeQuests) {
          const status = evaluateQuestStatus(
            quest,
            cluster.size,
            cluster.isClosed,
          );
  
          if (status === 'completed') {
            const reward = getQuestReward(turn);
            rewardPoints += reward.rewardPoints;
            rewardTiles += reward.rewardTiles;
  
            updatedBoard[quest.key] = {
              ...updatedBoard[quest.key],
              questCompleted: true,
            };
  
            completedQuests.push(quest);
            events.push({
              type: 'QUEST_COMPLETED',
              questKey: quest.key,
              tileType: quest.tileType,
              clusterSize: cluster.size,
              rewardPoints: reward.rewardPoints,
              rewardTiles: reward.rewardTiles,
            });
          } else if (status === 'faded') {
            updatedBoard[quest.key] = {
              ...updatedBoard[quest.key],
              questFaded: true,
            };
  
            fadedQuests.push(quest);
            events.push({
              type: 'QUEST_FADED',
              questKey: quest.key,
              tileType: quest.tileType,
              finalSize: cluster.size,
              target: quest.target,
            });
          }
        }
      }
    }
  
    return {
      updatedBoard,
      rewardPoints,
      rewardTiles,
      completedQuests,
      fadedQuests,
      events,
    };
  }