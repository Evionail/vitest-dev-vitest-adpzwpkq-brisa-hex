import { describe, it, expect } from 'vitest';
import type { TileData, TileType, PendingTile } from './types';
import { coordToKey, getNeighbors } from './hexMath';
import {
  TILE_CATALOG,
  SCORING_RULES,
  getEdgeTerrain,
  doTilesConnect,
  evaluatePlacement,
  getQuestReward,
} from './rules';

function makeTile(type: TileType): TileData {
  return { type, placedAt: 1000 };
}

describe('rules — Catálogo, adyacencias y puntuación (CA-3, CA-5)', () => {
  it('otorga únicamente +1 punto base cuando no hay vecinos ocupados', () => {
    const board: Record<string, TileData> = {};
    const res = evaluatePlacement(board, 0, 0, { type: 'meadow' });

    expect(res.basePoints).toBe(1);
    expect(res.edgePoints).toBe(0);
    expect(res.perfectFitBonus).toBe(0);
    expect(res.totalPoints).toBe(1);
    expect(res.isPerfectFit).toBe(false);
  });

  it('suma +2 por cada borde con coincidencia del mismo terreno', () => {
    const board: Record<string, TileData> = {
      '1,0': makeTile('forest'),  // Vecino Este de (0,0)
      '0,-1': makeTile('forest'), // Vecino Noroeste de (0,0)
    };

    const res = evaluatePlacement(board, 0, 0, { type: 'forest' });

    // +1 base + 2 + 2 = 5
    expect(res.edgePoints).toBe(4);
    expect(res.positiveEdges).toBe(2);
    expect(res.totalPoints).toBe(5);
  });

  it('suma +3 por cada borde con sinergia cruzada del catálogo', () => {
    const board: Record<string, TileData> = {
      '1,0': makeTile('forest'),
      '1,-1': makeTile('river'),
      '0,-1': makeTile('meadow'),
    };

    // Aldea (house) tiene sinergia con forest, river y meadow
    const res = evaluatePlacement(board, 0, 0, { type: 'house' });

    // +1 base + (3 * 3) = 10
    expect(res.edgePoints).toBe(9);
    expect(res.positiveEdges).toBe(3);
    expect(res.totalPoints).toBe(10);
  });

  it('asigna 0 puntos a bordes neutros sin restar puntos en ningún caso', () => {
    const board: Record<string, TileData> = {
      '1,0': makeTile('river'),
      '0,1': makeTile('field'),
    };

    // Bosque (forest) solo tiene coincidencia con forest y sinergia con house
    const res = evaluatePlacement(board, 0, 0, { type: 'forest' });

    expect(res.edgePoints).toBe(0);
    expect(res.positiveEdges).toBe(0);
    expect(res.totalPoints).toBe(1);
  });

  it('evalúa sinergias desde la perspectiva de la pieza colocada según el catálogo', () => {
    // Pradera (comodín) junto a Campo da +3 de sinergia
    const boardWithField: Record<string, TileData> = {
      '1,0': makeTile('field'),
    };
    const meadowNextToField = evaluatePlacement(boardWithField, 0, 0, {
      type: 'meadow',
    });
    expect(meadowNextToField.totalPoints).toBe(4); // 1 + 3

    // Campo junto a Pradera es borde neutro (Campo solo sinergiza con Río y Aldea)
    const boardWithMeadow: Record<string, TileData> = {
      '1,0': makeTile('meadow'),
    };
    const fieldNextToMeadow = evaluatePlacement(boardWithMeadow, 0, 0, {
      type: 'field',
    });
    expect(fieldNextToMeadow.totalPoints).toBe(1); // 1 + 0
  });

  it('otorga el bono de Encaje Perfecto (+15) al rodear 6 vecinos con al menos 4 bordes positivos', () => {
    const neighbors = getNeighbors(0, 0);
    // Colocaremos Bosque en (0,0):
    // 2 Bosques (+2 c/u), 2 Aldeas (+3 c/u), 2 Ríos (0 neutro c/u) -> 4 bordes positivos de 6 ocupados
    const types: TileType[] = [
      'forest',
      'forest',
      'house',
      'house',
      'river',
      'river',
    ];

    const board: Record<string, TileData> = {};
    neighbors.forEach((coord, idx) => {
      board[coordToKey(coord.q, coord.r)] = makeTile(types[idx]);
    });

    const res = evaluatePlacement(board, 0, 0, { type: 'forest' });

    expect(res.occupiedNeighbors).toBe(6);
    expect(res.positiveEdges).toBe(4);
    expect(res.isPerfectFit).toBe(true);
    expect(res.perfectFitBonus).toBe(SCORING_RULES.PERFECT_FIT_BONUS);
    // +1 base + (2 + 2 + 3 + 3 + 0 + 0) + 15 bono = 26
    expect(res.totalPoints).toBe(26);
  });

  it('NO otorga Encaje Perfecto si falta 1 vecino (5/6) o si hay menos de 4 bordes positivos', () => {
    const neighbors = getNeighbors(0, 0);

    // Caso A: 5 vecinos ocupados y todos sinérgicos (5/6 vecinos -> no cierra hueco)
    const boardFive: Record<string, TileData> = {};
    neighbors.slice(0, 5).forEach((coord) => {
      boardFive[coordToKey(coord.q, coord.r)] = makeTile('house');
    });
    const resFive = evaluatePlacement(boardFive, 0, 0, { type: 'forest' });
    expect(resFive.occupiedNeighbors).toBe(5);
    expect(resFive.isPerfectFit).toBe(false);
    expect(resFive.perfectFitBonus).toBe(0);

    // Caso B: 6 vecinos ocupados, pero solo 3 positivos y 3 neutros
    const boardLowPositive: Record<string, TileData> = {};
    const sixTypes: TileType[] = [
      'forest',
      'house',
      'forest',
      'river',
      'field',
      'meadow',
    ];
    neighbors.forEach((coord, idx) => {
      boardLowPositive[coordToKey(coord.q, coord.r)] = makeTile(sixTypes[idx]);
    });
    const resLow = evaluatePlacement(boardLowPositive, 0, 0, { type: 'forest' });
    expect(resLow.occupiedNeighbors).toBe(6);
    expect(resLow.positiveEdges).toBe(3);
    expect(resLow.isPerfectFit).toBe(false);
    expect(resLow.perfectFitBonus).toBe(0);
  });

  it('calcula las recompensas de objetivo por tramo de turno y mantiene suma de pesos en 100', () => {
    expect(getQuestReward(1)).toEqual({ rewardTiles: 4, rewardPoints: 25 });
    expect(getQuestReward(15)).toEqual({ rewardTiles: 4, rewardPoints: 25 });
    expect(getQuestReward(16)).toEqual({ rewardTiles: 5, rewardPoints: 25 });
    expect(getQuestReward(45)).toEqual({ rewardTiles: 5, rewardPoints: 25 });

    const totalWeight = Object.values(TILE_CATALOG).reduce(
      (acc, item) => acc + item.weight,
      0,
    );
    expect(totalWeight).toBe(100);
  });

  it('soporta bordes rotables (multi-borde futuro) en getEdgeTerrain y doTilesConnect', () => {
    const multiTile: PendingTile = {
      type: 'forest',
      edges: ['forest', 'meadow', 'house', 'field', 'river', 'meadow'],
      rotation: 1, // Desplaza el borde 0 ('forest') hacia la dirección 1 (Noreste)
    };

    expect(getEdgeTerrain(multiTile, 1)).toBe('forest');
    expect(getEdgeTerrain(multiTile, 0)).toBe('meadow');

    // Un vecino situado al Noreste (dir 1) mira hacia este hexágono por su borde Suroeste (dir 4)
    const neighborAtNE: TileData = {
      type: 'forest',
      placedAt: 1000,
    };

    expect(doTilesConnect(multiTile, 1, neighborAtNE)).toBe(true);
    expect(doTilesConnect(multiTile, 0, neighborAtNE)).toBe(false);
  });
});