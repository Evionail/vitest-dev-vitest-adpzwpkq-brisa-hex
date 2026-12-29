import type {
    GameEvent,
    GameMode,
    GameState,
    HexCoord,
    PendingTile,
    PlacementFailureReason,
    PlaceTileOptions,
    PlaceTileResult,
    TileData,
  } from './types';
  import { coordToKey, getNeighbors, keyToCoord } from './hexMath';
  import { drawPendingTile, normalizeSeed } from './rng';
  import {
    SCORING_RULES,
    evaluatePlacement,
    type PlacementScoreBreakdown,
  } from './rules';
  import { resolveQuestsAtPlacement } from './clusters';
  
  export interface PlacementValidation {
    allowed: boolean;
    reason?: PlacementFailureReason;
  }
  
  /**
   * Construye un objeto TileData sin propiedades con valor `undefined`,
   * manteniéndolo directamente serializable en IndexedDB y Cloud Firestore.
   */
  function buildPlacedTile(
    pending: PendingTile,
    timestamp: number,
    placedBy?: string,
  ): TileData {
    const tile: TileData = {
      type: pending.type,
      placedAt: timestamp,
    };
  
    if (placedBy !== undefined) {
      tile.placedBy = placedBy;
    }
    if (pending.questTarget !== undefined) {
      tile.questTarget = pending.questTarget;
    }
    if (pending.questMode !== undefined) {
      tile.questMode = pending.questMode;
    }
    if (pending.edges !== undefined) {
      tile.edges = pending.edges;
    }
    if (pending.rotation !== undefined) {
      tile.rotation = pending.rotation;
    }
  
    return tile;
  }
  
  /**
   * Inicializa una partida nueva en el turno 0 con una Pradera semilla en "0,0",
   * pila inicial de 30 losetas y las dos primeras piezas generadas por el PRNG.
   */
  export function createInitialGame(
    seed: number,
    mode: GameMode = 'solo',
    timestamp = 0,
    id?: string,
  ): GameState {
    const normalizedSeed = normalizeSeed(seed);
  
    const firstDraw = drawPendingTile(normalizedSeed, 1, []);
    const secondDraw = drawPendingTile(
      firstDraw.nextState,
      2,
      firstDraw.updatedRecentTypes,
    );
  
    return {
      id: id ?? `${mode}-${normalizedSeed}`,
      mode,
      seed: normalizedSeed,
      turn: 0,
      score: 0,
      tilesRemaining: SCORING_RULES.INITIAL_TILE_STACK,
      currentTile: firstDraw.tile,
      nextTile: secondDraw.tile,
      recentTypes: secondDraw.updatedRecentTypes,
      rngState: secondDraw.nextState,
      board: {
        '0,0': {
          type: 'meadow',
          placedAt: timestamp,
        },
      },
      updatedAt: timestamp,
    };
  }
  
  /**
   * Calcula dinámicamente todas las casillas frontera vacías donde es válido colocar.
   * Si el tablero está vacío, la única posición válida es el origen (0, 0).
   */
  export function getValidPositions(
    board: Readonly<Record<string, TileData>>,
  ): HexCoord[] {
    const occupiedKeys = Object.keys(board);
    if (occupiedKeys.length === 0) {
      return [{ q: 0, r: 0 }];
    }
  
    const seen = new Set<string>();
    const frontier: HexCoord[] = [];
  
    for (const key of occupiedKeys) {
      const { q, r } = keyToCoord(key);
      for (const neighbor of getNeighbors(q, r)) {
        const neighborKey = coordToKey(neighbor.q, neighbor.r);
        if (!board[neighborKey] && !seen.has(neighborKey)) {
          seen.add(neighborKey);
          frontier.push(neighbor);
        }
      }
    }
  
    return frontier;
  }
  
  /**
   * Verifica si el jugador puede colocar la pieza actual en `(q, r)` e indica el motivo si no.
   */
  export function canPlaceTile(
    state: Readonly<GameState>,
    q: number,
    r: number,
  ): PlacementValidation {
    if (!state.zenMode && state.tilesRemaining <= 0) {
      return { allowed: false, reason: 'NO_TILES_REMAINING' };
    }
  
    const targetKey = coordToKey(q, r);
    if (state.board[targetKey] !== undefined) {
      return { allowed: false, reason: 'CELL_OCCUPIED' };
    }
  
    const occupiedKeys = Object.keys(state.board);
    if (occupiedKeys.length === 0) {
      return targetKey === '0,0'
        ? { allowed: true }
        : { allowed: false, reason: 'NOT_ADJACENT' };
    }
  
    const hasAdjacentTile = getNeighbors(q, r).some(
      (n) => state.board[coordToKey(n.q, n.r)] !== undefined,
    );
  
    if (!hasAdjacentTile) {
      return { allowed: false, reason: 'NOT_ADJACENT' };
    }
  
    return { allowed: true };
  }
  
  /**
   * Devuelve el desglose anticipado de puntos para `(q, r)` sin modificar el estado,
   * o `null` si la casilla no es válida (útil para el hover en Canvas durante el Hito 2).
   */
  export function previewPlacement(
    state: Readonly<GameState>,
    q: number,
    r: number,
  ): PlacementScoreBreakdown | null {
    const validation = canPlaceTile(state, q, r);
    if (!validation.allowed) {
      return null;
    }
  
    const { q: normQ, r: normR } = keyToCoord(coordToKey(q, r));
    return evaluatePlacement(state.board, normQ, normR, state.currentTile);
  }
  
  /**
   * Activa de forma inmutable el Modo Zen (pila ilimitada sin puntuación competitiva).
   */
  export function enableZenMode(
    state: Readonly<GameState>,
    timestamp?: number,
  ): GameState {
    return {
      ...state,
      zenMode: true,
      updatedAt: timestamp ?? state.updatedAt,
    };
  }
  
  /**
   * Ejecuta un turno completo de forma pura e inmutable:
   * valida colocación, suma puntos, resuelve grupos/objetivos, avanza el PRNG
   * y devuelve el nuevo estado junto con los eventos ocurridos.
   */
  export function placeTile(
    state: GameState,
    q: number,
    r: number,
    options: PlaceTileOptions = {},
  ): PlaceTileResult {
    const validation = canPlaceTile(state, q, r);
    if (!validation.allowed) {
      return {
        ok: false,
        nextState: state,
        events: [],
        reason: validation.reason,
      };
    }
  
    const targetKey = coordToKey(q, r);
    const normalizedCoord = keyToCoord(targetKey);
    const nextTurn = state.turn + 1;
    const timestamp = options.timestamp ?? state.updatedAt;
  
    // 1. Puntuación por adyacencia y encaje perfecto sobre el tablero previo
    const scoreBreakdown = evaluatePlacement(
      state.board,
      normalizedCoord.q,
      normalizedCoord.r,
      state.currentTile,
    );
  
    // 2. Inserción inmutable de la pieza en el tablero
    const placedTile = buildPlacedTile(
      state.currentTile,
      timestamp,
      options.placedBy,
    );
    const boardWithTile: Record<string, TileData> = {
      ...state.board,
      [targetKey]: placedTile,
    };
  
    // 3. Resolución de grupos conectados y objetivos suaves
    const questResolution = resolveQuestsAtPlacement(
      boardWithTile,
      normalizedCoord.q,
      normalizedCoord.r,
      nextTurn,
    );
  
    // En Modo Zen la puntuación competitiva y la pila quedan congeladas
    const placementPoints = state.zenMode ? 0 : scoreBreakdown.totalPoints;
    const questPoints = state.zenMode ? 0 : questResolution.rewardPoints;
    const questTiles = state.zenMode ? 0 : questResolution.rewardTiles;
  
    const nextScore = state.score + placementPoints + questPoints;
    const nextTilesRemaining = state.zenMode
      ? 0
      : state.tilesRemaining - 1 + questTiles;
  
    // 4. Registro de eventos descriptivos para UI y audio
    const events: GameEvent[] = [
      {
        type: 'TILE_PLACED',
        key: targetKey,
        coord: normalizedCoord,
        tileType: placedTile.type,
        pointsEarned: placementPoints,
      },
    ];
  
    if (scoreBreakdown.isPerfectFit) {
      events.push({
        type: 'PERFECT_FIT',
        key: targetKey,
        coord: normalizedCoord,
        bonusPoints: state.zenMode ? 0 : scoreBreakdown.perfectFitBonus,
      });
    }
  
    const questEvents: GameEvent[] = state.zenMode
      ? questResolution.events.map((ev) =>
          ev.type === 'QUEST_COMPLETED'
            ? { ...ev, rewardPoints: 0, rewardTiles: 0 }
            : ev,
        )
      : questResolution.events;
  
    events.push(...questEvents);
  
    if (!state.zenMode && nextTilesRemaining === 0) {
      events.push({
        type: 'STACK_EMPTY',
        finalScore: nextScore,
      });
    }
  
    // 5. Avance determinista de la cola de piezas (la nueva nextTile se jugará en nextTurn + 2)
    const nextDraw = drawPendingTile(
      state.rngState,
      nextTurn + 2,
      state.recentTypes ?? [],
    );
  
    const nextState: GameState = {
      ...state,
      turn: nextTurn,
      score: nextScore,
      tilesRemaining: nextTilesRemaining,
      currentTile: state.nextTile,
      nextTile: nextDraw.tile,
      recentTypes: nextDraw.updatedRecentTypes,
      rngState: nextDraw.nextState,
      board: questResolution.updatedBoard,
      updatedAt: timestamp,
    };
  
    return {
      ok: true,
      nextState,
      events,
    };
  }