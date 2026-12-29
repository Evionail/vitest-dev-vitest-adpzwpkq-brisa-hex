import { describe, it, expect } from 'vitest';
import type { PendingTile, TileType } from './types';
import {
  normalizeSeed,
  nextRandom,
  randomInt,
  pickTileType,
  getQuestRuleForTurn,
  drawPendingTile,
  hashCoord,
} from './rng';

describe('rng — Azar determinista y cola de losetas', () => {
  it('reproduce exactamente la misma cola de piezas con la misma semilla (CA-5)', () => {
    const runSequence = (seed: number): PendingTile[] => {
      let state = normalizeSeed(seed);
      let recent: TileType[] = [];
      const drawn: PendingTile[] = [];

      for (let i = 1; i <= 30; i++) {
        const res = drawPendingTile(state, i, recent);
        drawn.push(res.tile);
        state = res.nextState;
        recent = res.updatedRecentTypes;
      }
      return drawn;
    };

    const runA = runSequence(2026);
    const runB = runSequence(2026);
    const runDifferent = runSequence(9999);

    expect(runA).toEqual(runB);
    expect(runA).not.toEqual(runDifferent);
  });

  it('mantiene continuidad idéntica al guardar rngState y recentTypes a mitad de partida', () => {
    const seed = normalizeSeed(42);

    // Corrida continua de 12 piezas
    let fullState = seed;
    let fullRecent: TileType[] = [];
    const continuous: PendingTile[] = [];
    for (let i = 1; i <= 12; i++) {
      const res = drawPendingTile(fullState, i, fullRecent);
      continuous.push(res.tile);
      fullState = res.nextState;
      fullRecent = res.updatedRecentTypes;
    }

    // Corrida dividida en dos sesiones (simulando cierre de pestaña en la pieza 6)
    let splitState = seed;
    let splitRecent: TileType[] = [];
    const resumed: PendingTile[] = [];

    for (let i = 1; i <= 6; i++) {
      const res = drawPendingTile(splitState, i, splitRecent);
      resumed.push(res.tile);
      splitState = res.nextState;
      splitRecent = res.updatedRecentTypes;
    }

    // "Rehidratamos" únicamente los valores que se guardan en IndexedDB / Firestore
    let restoredState = splitState;
    let restoredRecent = [...splitRecent];

    for (let i = 7; i <= 12; i++) {
      const res = drawPendingTile(restoredState, i, restoredRecent);
      resumed.push(res.tile);
      restoredState = res.nextState;
      restoredRecent = res.updatedRecentTypes;
    }

    expect(resumed).toEqual(continuous);
  });

  it('mantiene nextRandom en [0, 1) y randomInt dentro de los límites inclusivos', () => {
    let state = normalizeSeed(123);

    for (let i = 0; i < 200; i++) {
      const r = nextRandom(state);
      expect(r.value).toBeGreaterThanOrEqual(0);
      expect(r.value).toBeLessThan(1);

      const intRoll = randomInt(r.nextState, 3, 5);
      expect(Number.isInteger(intRoll.value)).toBe(true);
      expect(intRoll.value).toBeGreaterThanOrEqual(3);
      expect(intRoll.value).toBeLessThanOrEqual(5);

      state = intRoll.nextState;
    }

    expect(() => randomInt(state, 8, 5)).toThrow();
    expect(() => randomInt(state, 1.5, 5)).toThrow();
  });

  it('respeta las proporciones aproximadas de pesos del catálogo en muestras grandes', () => {
    let state = normalizeSeed(777);
    const totalSamples = 3000;
    const counts: Record<TileType, number> = {
      forest: 0,
      meadow: 0,
      house: 0,
      field: 0,
      river: 0,
    };

    for (let i = 0; i < totalSamples; i++) {
      const res = pickTileType(state);
      counts[res.tileType]++;
      state = res.nextState;
    }

    expect(counts.forest / totalSamples).toBeCloseTo(0.25, 1);
    expect(counts.meadow / totalSamples).toBeCloseTo(0.2, 1);
    expect(counts.house / totalSamples).toBeCloseTo(0.2, 1);
    expect(counts.field / totalSamples).toBeCloseTo(0.2, 1);
    expect(counts.river / totalSamples).toBeCloseTo(0.15, 1);
  });

  it('impide rachas de 3 losetas iguales consecutivas y limita recentTypes a 2 ítems', () => {
    let state = normalizeSeed(314159);
    let recent: TileType[] = [];
    const history: TileType[] = [];

    for (let i = 1; i <= 400; i++) {
      const res = drawPendingTile(state, i, recent);
      history.push(res.tile.type);
      state = res.nextState;
      recent = res.updatedRecentTypes;

      expect(recent.length).toBeLessThanOrEqual(2);

      if (history.length >= 3) {
        const a = history[history.length - 3];
        const b = history[history.length - 2];
        const c = history[history.length - 1];
        expect(a === b && b === c).toBe(false);
      }
    }
  });

  it('aplica la curva de objetivos suaves por tramo de turnos (1-15, 16-40, 41+)', () => {
    let state = normalizeSeed(888);

    // Tramo 1 (1..15): pieza 4 lleva objetivo entre 3 y 5; pieza 3 no lleva
    expect(getQuestRuleForTurn(3).hasQuest).toBe(false);
    const turn4 = drawPendingTile(state, 4);
    expect(turn4.tile.questTarget).toBeGreaterThanOrEqual(3);
    expect(turn4.tile.questTarget).toBeLessThanOrEqual(5);

    // Tramo 2 (16..40): pieza 17 lleva objetivo entre 5 y 8; pieza 16 no lleva
    expect(getQuestRuleForTurn(16).hasQuest).toBe(false);
    const turn17 = drawPendingTile(turn4.nextState, 17);
    expect(turn17.tile.questTarget).toBeGreaterThanOrEqual(5);
    expect(turn17.tile.questTarget).toBeLessThanOrEqual(8);

    // Tramo 3 (41+): pieza 43 lleva objetivo entre 7 y 12; pieza 42 no lleva
    expect(getQuestRuleForTurn(42).hasQuest).toBe(false);
    const turn43 = drawPendingTile(turn17.nextState, 43);
    expect(turn43.tile.questTarget).toBeGreaterThanOrEqual(7);
    expect(turn43.tile.questTarget).toBeLessThanOrEqual(12);
  });

  it('genera hashes espaciales deterministas y sensibles al orden (q, r)', () => {
    const h1 = hashCoord(500, -3, 7);
    const h2 = hashCoord(500, -3, 7);
    const hSwapped = hashCoord(500, 7, -3);

    expect(h1).toBe(h2);
    expect(h1).not.toBe(hSwapped);
    expect(h1).toBeGreaterThanOrEqual(0);
    expect(h1).toBeLessThan(1);
  });
});