import { describe, it, expect } from 'vitest';
import type { GameState, TileData } from './types';
import { coordToKey, getNeighbors } from './hexMath';
import {
  createInitialGame,
  getValidPositions,
  canPlaceTile,
  previewPlacement,
  enableZenMode,
  placeTile,
} from './engine';

function hasUndefinedValues(obj: unknown): boolean {
  if (obj === undefined) {
    return true;
  }
  if (obj === null || typeof obj !== 'object') {
    return false;
  }
  if (Array.isArray(obj)) {
    return obj.some((item) => hasUndefinedValues(item));
  }
  return Object.values(obj as Record<string, unknown>).some((val) =>
    hasUndefinedValues(val),
  );
}

describe('engine — Orquestador puro e inmutable del juego (CA-1, CA-2, CA-5)', () => {
  it('inicializa la partida en turno 0 con Pradera en "0,0", 30 losetas y 6 vecinos frontera', () => {
    const game = createInitialGame(2026, 'solo', 1000);

    expect(game.turn).toBe(0);
    expect(game.score).toBe(0);
    expect(game.tilesRemaining).toBe(30);
    expect(game.board['0,0']).toEqual({ type: 'meadow', placedAt: 1000 });

    const frontier = getValidPositions(game.board);
    expect(frontier).toHaveLength(6);
  });

  it('rechaza casillas ocupadas, aisladas o sin piezas restantes sin mutar el estado (CA-1, CA-5b)', () => {
    const game = createInitialGame(42, 'solo', 1000);

    // 1. Casilla ya ocupada ("0,0")
    const occupiedRes = placeTile(game, 0, 0);
    expect(occupiedRes.ok).toBe(false);
    expect(occupiedRes.reason).toBe('CELL_OCCUPIED');
    expect(occupiedRes.nextState).toBe(game);
    expect(occupiedRes.events).toHaveLength(0);

    // 2. Casilla aislada desconectada del mapa
    const isolatedRes = placeTile(game, 5, -4);
    expect(isolatedRes.ok).toBe(false);
    expect(isolatedRes.reason).toBe('NOT_ADJACENT');
    expect(isolatedRes.nextState).toBe(game);
    expect(previewPlacement(game, 5, -4)).toBeNull();

    // 3. Sin losetas en la pila (fuera de Modo Zen)
    const emptyStackGame: GameState = { ...game, tilesRemaining: 0 };
    const noTilesRes = placeTile(emptyStackGame, 1, 0);
    expect(noTilesRes.ok).toBe(false);
    expect(noTilesRes.reason).toBe('NO_TILES_REMAINING');
  });

  it('permite únicamente "0,0" cuando el diccionario board está completamente vacío', () => {
    const base = createInitialGame(7, 'solo', 1000);
    const emptyBoardState: GameState = { ...base, board: {} };

    expect(getValidPositions(emptyBoardState.board)).toEqual([{ q: 0, r: 0 }]);
    expect(canPlaceTile(emptyBoardState, 1, 0)).toEqual({
      allowed: false,
      reason: 'NOT_ADJACENT',
    });
    expect(canPlaceTile(emptyBoardState, 0, 0)).toEqual({ allowed: true });

    const placedOrigin = placeTile(emptyBoardState, 0, 0);
    expect(placedOrigin.ok).toBe(true);
    expect(placedOrigin.nextState.board['0,0']).toBeDefined();
  });

  it('es puro, determinista e inmutable al ejecutar jugadas (CA-2)', () => {
    const initial = createInitialGame(999, 'solo', 5000);
    const snapshotBefore = JSON.stringify(initial);

    const runA = placeTile(initial, 1, 0, { timestamp: 6000 });
    const runB = placeTile(initial, 1, 0, { timestamp: 6000 });

    // El estado original permanece intacto tras dos ejecuciones
    expect(JSON.stringify(initial)).toBe(snapshotBefore);
    expect(runA.nextState).not.toBe(initial);
    expect(runA.nextState.board).not.toBe(initial.board);

    // Determinismo exacto ante las mismas entradas
    expect(runA).toEqual(runB);
  });

  it('ejecuta el flujo completo de turno alineado con previewPlacement y rota la cola', () => {
    const initial = createInitialGame(2026, 'solo', 1000);
    const preview = previewPlacement(initial, 1, 0);
    expect(preview).not.toBeNull();

    const expectedNextCurrent = initial.nextTile;
    const res = placeTile(initial, 1, 0, { timestamp: 2000 });

    expect(res.ok).toBe(true);
    expect(res.nextState.turn).toBe(1);
    expect(res.nextState.tilesRemaining).toBe(29);
    expect(res.nextState.score).toBe(preview!.totalPoints);
    expect(res.nextState.currentTile).toEqual(expectedNextCurrent);
    expect(res.nextState.updatedAt).toBe(2000);
    expect(res.events[0]).toEqual({
      type: 'TILE_PLACED',
      key: '1,0',
      coord: { q: 1, r: 0 },
      tileType: initial.currentTile.type,
      pointsEarned: preview!.totalPoints,
    });
  });

  it('emite evento PERFECT_FIT (+15) al cerrar un hueco de 6 vecinos afines o sinérgicos', () => {
    const base = createInitialGame(10, 'solo', 1000);
    const ringBoard: Record<string, TileData> = {};

    // Rodeamos (0,0) con 6 bosques dejando el centro libre
    for (const n of getNeighbors(0, 0)) {
      ringBoard[coordToKey(n.q, n.r)] = { type: 'forest', placedAt: 1000 };
    }

    const customState: GameState = {
      ...base,
      currentTile: { type: 'house' }, // Aldea sinergiza (+3) con los 6 bosques
      board: ringBoard,
    };

    const res = placeTile(customState, 0, 0, { timestamp: 1500 });

    expect(res.ok).toBe(true);
    // +1 base + (6 * 3 sinergia) + 15 encaje perfecto = 34
    expect(res.nextState.score).toBe(34);
    expect(res.events).toContainEqual({
      type: 'PERFECT_FIT',
      key: '0,0',
      coord: { q: 0, r: 0 },
      bonusPoints: 15,
    });
  });

  it('salva la partida en la última loseta si la jugada completa un objetivo suave', () => {
    const base = createInitialGame(55, 'solo', 1000);
    const customState: GameState = {
      ...base,
      turn: 10,
      tilesRemaining: 1, // Última pieza en la pila
      currentTile: { type: 'forest' },
      board: {
        '0,0': { type: 'forest', placedAt: 1000, questTarget: 3 },
        '1,0': { type: 'forest', placedAt: 1000 },
      },
    };

    // Colocamos el 3.er bosque en (2,0): gasta 1 pieza, pero gana +4 por completar objetivo 3+
    const res = placeTile(customState, 2, 0, { timestamp: 2000 });

    expect(res.ok).toBe(true);
    expect(res.nextState.tilesRemaining).toBe(4); // 1 - 1 + 4 = 4
    // +1 base + 2 coincidencia + 25 objetivo = 28
    expect(res.nextState.score).toBe(28);
    expect(res.events.some((e) => e.type === 'QUEST_COMPLETED')).toBe(true);
    expect(res.events.some((e) => e.type === 'STACK_EMPTY')).toBe(false);
  });

  it('emite STACK_EMPTY al agotar la pila y permite continuar decorando en Modo Zen', () => {
    const base = createInitialGame(88, 'solo', 1000);
    const lastTileState: GameState = {
      ...base,
      score: 120,
      tilesRemaining: 1,
      currentTile: { type: 'meadow' },
    };

    // Colocamos la última pieza sin completar objetivos
    const depletedRes = placeTile(lastTileState, 1, 0, { timestamp: 2000 });
    expect(depletedRes.ok).toBe(true);
    expect(depletedRes.nextState.tilesRemaining).toBe(0);
    const finalCompetitiveScore = depletedRes.nextState.score;

    expect(depletedRes.events).toContainEqual({
      type: 'STACK_EMPTY',
      finalScore: finalCompetitiveScore,
    });

    // Intentar seguir jugando sin Modo Zen es bloqueado
    const blocked = placeTile(depletedRes.nextState, -1, 0);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('NO_TILES_REMAINING');

    // Activamos Modo Zen: permite colocar libremente manteniendo intacto el puntaje final
    const zenState = enableZenMode(depletedRes.nextState, 2500);
    const zenMove = placeTile(zenState, -1, 0, { timestamp: 3000 });

    expect(zenMove.ok).toBe(true);
    expect(zenMove.nextState.board['-1,0']).toBeDefined();
    expect(zenMove.nextState.score).toBe(finalCompetitiveScore);
    expect(zenMove.nextState.tilesRemaining).toBe(0);
  });

  it('registra metadatos cooperativos (placedBy, timestamp) sin dejar campos undefined para Firestore', () => {
    const coopGame = createInitialGame(777, 'coop', 10000, 'SOL-482');
    const res = placeTile(coopGame, 0, 1, {
      placedBy: 'jugador-B',
      timestamp: 15000,
    });

    expect(res.ok).toBe(true);
    expect(res.nextState.id).toBe('SOL-482');
    expect(res.nextState.board['0,1'].placedBy).toBe('jugador-B');
    expect(res.nextState.board['0,1'].placedAt).toBe(15000);
    expect(hasUndefinedValues(res.nextState)).toBe(false);
  });
});