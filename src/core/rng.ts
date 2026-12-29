import type { PendingTile, TileType } from './types';

/**
 * Orden fijo de iteración para garantizar resultados idénticos
 * sin importar el motor de JavaScript.
 */
export const TILE_TYPES_ORDER: readonly TileType[] = [
  'forest',
  'meadow',
  'house',
  'field',
  'river',
] as const;

/**
 * Pesos base del MVP definidos en el GDD (suman 100).
 */
export const DEFAULT_TILE_WEIGHTS: Readonly<Record<TileType, number>> = {
  forest: 25,
  meadow: 20,
  house: 20,
  field: 20,
  river: 15,
};

export interface QuestTierRule {
  hasQuest: boolean;
  minTarget: number;
  maxTarget: number;
}

/**
 * Normaliza cualquier número (negativo, decimal o grande) a un entero
 * sin signo de 32 bits apto para el estado del PRNG.
 */
export function normalizeSeed(seed: number): number {
  return (Number.isFinite(seed) ? Math.trunc(seed) : 0) >>> 0;
}

/**
 * Paso puro del algoritmo Mulberry32.
 * Recibe el estado actual y devuelve un flotante en [0, 1) junto al nuevo estado.
 */
export function nextRandom(rngState: number): {
  value: number;
  nextState: number;
} {
  const advanced = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(advanced ^ (advanced >>> 15), 1 | advanced);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;

  return {
    value,
    nextState: advanced >>> 0,
  };
}

/**
 * Genera un entero pseudoaleatorio uniforme dentro de [min, maxInclusive].
 */
export function randomInt(
  rngState: number,
  min: number,
  maxInclusive: number,
): { value: number; nextState: number } {
  if (
    !Number.isInteger(min) ||
    !Number.isInteger(maxInclusive) ||
    min > maxInclusive
  ) {
    throw new Error(`Rango inválido para randomInt: [${min}, ${maxInclusive}]`);
  }

  const { value, nextState } = nextRandom(rngState);
  const span = maxInclusive - min + 1;
  const picked = Math.min(maxInclusive, min + Math.floor(value * span));

  return { value: picked, nextState };
}

/**
 * Selecciona un tipo de loseta según sus pesos y aplica protección anti-rachas:
 * si las últimas 2 piezas fueron del mismo tipo, bloquea una tercera repetición seguida.
 */
export function pickTileType(
  rngState: number,
  recentTypes: readonly TileType[] = [],
  weights: Readonly<Record<TileType, number>> = DEFAULT_TILE_WEIGHTS,
): { tileType: TileType; nextState: number } {
  const hasTwoStreak =
    recentTypes.length >= 2 &&
    recentTypes[recentTypes.length - 1] === recentTypes[recentTypes.length - 2];
  const blockedType = hasTwoStreak ? recentTypes[recentTypes.length - 1] : null;

  let candidates = TILE_TYPES_ORDER.filter(
    (type) => type !== blockedType && weights[type] > 0,
  );

  // Respaldo si se inyecta una tabla personalizada con un único terreno activo
  if (candidates.length === 0) {
    candidates = TILE_TYPES_ORDER.filter((type) => weights[type] > 0);
  }

  if (candidates.length === 0) {
    throw new Error(
      'La tabla de pesos debe incluir al menos un tipo de loseta con peso > 0',
    );
  }

  const totalWeight = candidates.reduce((sum, type) => sum + weights[type], 0);
  const { value, nextState } = nextRandom(rngState);
  let cursor = value * totalWeight;

  for (const type of candidates) {
    cursor -= weights[type];
    if (cursor < 0) {
      return { tileType: type, nextState };
    }
  }

  return {
    tileType: candidates[candidates.length - 1],
    nextState,
  };
}

/**
 * Determina si corresponde generar un objetivo suave según el índice de pieza/turno (1-based)
 * siguiendo la tabla de progresión del GDD:
 * - Piezas 1..15:  1 cada 4 (4, 8, 12)     -> meta 3..5
 * - Piezas 16..40: 1 cada 5 (17, 22..37)   -> meta 5..8
 * - Piezas 41+:    1 cada 6 (43, 49, 55..) -> meta 7..12
 */
export function getQuestRuleForTurn(drawIndex: number): QuestTierRule {
  if (drawIndex <= 0 || !Number.isInteger(drawIndex)) {
    return { hasQuest: false, minTarget: 0, maxTarget: 0 };
  }

  if (drawIndex <= 15) {
    return {
      hasQuest: drawIndex % 4 === 0,
      minTarget: 3,
      maxTarget: 5,
    };
  }

  if (drawIndex <= 40) {
    return {
      hasQuest: (drawIndex - 12) % 5 === 0,
      minTarget: 5,
      maxTarget: 8,
    };
  }

  return {
    hasQuest: (drawIndex - 37) % 6 === 0,
    minTarget: 7,
    maxTarget: 12,
  };
}

/**
 * Roba una nueva PendingTile completa (terreno + objetivo opcional),
 * avanzando el estado del PRNG y recortando el historial anti-rachas a 2 elementos.
 */
export function drawPendingTile(
  rngState: number,
  drawIndex: number,
  recentTypes: readonly TileType[] = [],
  weights: Readonly<Record<TileType, number>> = DEFAULT_TILE_WEIGHTS,
): {
  tile: PendingTile;
  nextState: number;
  updatedRecentTypes: TileType[];
} {
  const picked = pickTileType(rngState, recentTypes, weights);
  let currentState = picked.nextState;

  const questRule = getQuestRuleForTurn(drawIndex);
  let tile: PendingTile = { type: picked.tileType };

  if (questRule.hasQuest) {
    const targetRoll = randomInt(
      currentState,
      questRule.minTarget,
      questRule.maxTarget,
    );
    currentState = targetRoll.nextState;
    tile = {
      type: picked.tileType,
      questTarget: targetRoll.value,
    };
  }

  const updatedRecentTypes = [...recentTypes, picked.tileType].slice(-2);

  return {
    tile,
    nextState: currentState,
    updatedRecentTypes,
  };
}

/**
 * Hash espacial determinista en [0, 1) para una coordenada (q, r) y semilla dada.
 * Útil para futuros hitos ocultos en el mapa infinito y variaciones visuales en Canvas.
 */
export function hashCoord(seed: number, q: number, r: number): number {
  let h = normalizeSeed(seed);
  h ^= Math.imul(q | 0, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= Math.imul(r | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);

  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}