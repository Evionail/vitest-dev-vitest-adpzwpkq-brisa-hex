import { describe, it, expect } from 'vitest';
import type { TileData, TileType } from './types';
import { coordToKey, getNeighbors } from './hexMath';
import { findCluster, resolveQuestsAtPlacement } from './clusters';

function makeTile(
  type: TileType,
  extra: Partial<TileData> = {},
): TileData {
  return {
    type,
    placedAt: 1000,
    ...extra,
  };
}

describe('clusters — BFS de grupos y resolución de objetivos (CA-4, CA-5)', () => {
  it('devuelve null en casillas vacías y mide correctamente una loseta aislada', () => {
    const board: Record<string, TileData> = {
      '0,0': makeTile('forest', { questTarget: 4 }),
    };

    expect(findCluster(board, 3, 3)).toBeNull();

    const cluster = findCluster(board, 0, 0);
    expect(cluster).not.toBeNull();
    expect(cluster?.size).toBe(1);
    expect(cluster?.openEdges).toBe(6);
    expect(cluster?.isClosed).toBe(false);
    expect(cluster?.activeQuests).toHaveLength(1);
    expect(cluster?.activeQuests[0].target).toBe(4);
  });

  it('agrupa formas irregulares del mismo terreno sin mezclar terrenos vecinos distintos', () => {
    const board: Record<string, TileData> = {
      '0,0': makeTile('river'),
      '1,0': makeTile('river'),
      '1,-1': makeTile('river'),
      '0,1': makeTile('house'),  // Conectado físicamente, pero distinto terreno
      '-1,0': makeTile('field'), // Conectado físicamente, pero distinto terreno
    };

    const riverCluster = findCluster(board, 0, 0);
    expect(riverCluster?.size).toBe(3);
    expect(riverCluster?.keys.sort()).toEqual(['0,0', '1,-1', '1,0'].sort());
    expect(riverCluster?.isClosed).toBe(false);
  });

  it('detecta isClosed = true cuando un grupo ya no tiene ningún borde libre para crecer', () => {
    const board: Record<string, TileData> = {
      '0,0': makeTile('forest'),
    };

    for (const n of getNeighbors(0, 0)) {
      board[coordToKey(n.q, n.r)] = makeTile('house');
    }

    const enclosed = findCluster(board, 0, 0);
    expect(enclosed?.size).toBe(1);
    expect(enclosed?.openEdges).toBe(0);
    expect(enclosed?.isClosed).toBe(true);
  });

  it('completa objetivo al fusionar dos grupos separados con una nueva loseta (CA-5d)', () => {
    // Grupo A (izquierda): 2 bosques, con objetivo 5+ en (-1,0)
    // Grupo B (derecha):   2 bosques en (1,0) y (2,0)
    // Pieza puente recién colocada en (0,0) -> une los 5 bosques
    const board: Record<string, TileData> = {
      '-2,0': makeTile('forest'),
      '-1,0': makeTile('forest', { questTarget: 5 }),
      '0,0': makeTile('forest'),
      '1,0': makeTile('forest'),
      '2,0': makeTile('forest'),
    };

    const res = resolveQuestsAtPlacement(board, 0, 0, 10);

    expect(res.completedQuests).toHaveLength(1);
    expect(res.completedQuests[0].key).toBe('-1,0');
    expect(res.rewardPoints).toBe(25);
    expect(res.rewardTiles).toBe(4); // Turno 10 (tramo 1..15) -> +4 losetas
    expect(res.updatedBoard['-1,0'].questCompleted).toBe(true);
    expect(res.events).toEqual([
      {
        type: 'QUEST_COMPLETED',
        questKey: '-1,0',
        tileType: 'forest',
        clusterSize: 5,
        rewardPoints: 25,
        rewardTiles: 4,
      },
    ]);

    // Inmutabilidad: el tablero original no debe haber sido mutado
    expect(board['-1,0'].questCompleted).toBeUndefined();
  });

  it('resuelve múltiples objetivos en una misma fusión y evita premiarlos de nuevo después', () => {
    const board: Record<string, TileData> = {
      '-1,0': makeTile('house', { questTarget: 3 }),
      '1,0': makeTile('house', { questTarget: 3 }),
      '0,0': makeTile('house'), // Une las 3 aldeas en el turno 20 (tramo 16+ -> +5 losetas c/u)
    };

    const firstTurn = resolveQuestsAtPlacement(board, 0, 0, 20);
    expect(firstTurn.completedQuests).toHaveLength(2);
    expect(firstTurn.rewardPoints).toBe(50); // 25 * 2
    expect(firstTurn.rewardTiles).toBe(10);  // 5 * 2

    // Turno siguiente: se añade una cuarta aldea al mismo grupo
    const nextBoard: Record<string, TileData> = {
      ...firstTurn.updatedBoard,
      '2,0': makeTile('house'),
    };

    const secondTurn = resolveQuestsAtPlacement(nextBoard, 2, 0, 21);
    expect(secondTurn.completedQuests).toHaveLength(0);
    expect(secondTurn.rewardPoints).toBe(0);
    expect(secondTurn.rewardTiles).toBe(0);
    expect(secondTurn.events).toHaveLength(0);
  });

  it('desvanece sin castigo un objetivo vecino cuando la jugada cierra su último hueco libre', () => {
    const board: Record<string, TileData> = {
      '0,0': makeTile('forest', { questTarget: 4 }),
    };

    const neighbors = getNeighbors(0, 0);
    // Ocupamos 5 vecinos con praderas antes del turno
    for (let i = 0; i < 5; i++) {
      board[coordToKey(neighbors[i].q, neighbors[i].r)] = makeTile('meadow');
    }

    // El jugador coloca una Aldea en el 6.º vecino (cierra el bosque en tamaño 1 < 4)
    const lastNeighbor = neighbors[5];
    board[coordToKey(lastNeighbor.q, lastNeighbor.r)] = makeTile('house');

    const res = resolveQuestsAtPlacement(
      board,
      lastNeighbor.q,
      lastNeighbor.r,
      8,
    );

    expect(res.completedQuests).toHaveLength(0);
    expect(res.fadedQuests).toHaveLength(1);
    expect(res.fadedQuests[0].key).toBe('0,0');
    expect(res.rewardPoints).toBe(0);
    expect(res.rewardTiles).toBe(0);
    expect(res.updatedBoard['0,0'].questFaded).toBe(true);
    expect(res.events).toEqual([
      {
        type: 'QUEST_FADED',
        questKey: '0,0',
        tileType: 'forest',
        finalSize: 1,
        target: 4,
      },
    ]);
  });

  it('deja preparado el soporte para objetivos futuros de cantidad exacta (questMode: exact)', () => {
    // Una aldea con meta exacta de 1: se completa al cerrarla rodeándola con bosques
    const board: Record<string, TileData> = {
      '0,0': makeTile('house', { questTarget: 1, questMode: 'exact' }),
    };
    const neighbors = getNeighbors(0, 0);
    neighbors.forEach((n) => {
      board[coordToKey(n.q, n.r)] = makeTile('forest');
    });

    const last = neighbors[5];
    const completedExact = resolveQuestsAtPlacement(board, last.q, last.r, 5);
    expect(completedExact.completedQuests).toHaveLength(1);
    expect(completedExact.updatedBoard['0,0'].questCompleted).toBe(true);

    // Si en cambio crece a tamaño 2 (> 1), se desvanece aunque siga abierto
    const overgrownBoard: Record<string, TileData> = {
      '0,0': makeTile('house', { questTarget: 1, questMode: 'exact' }),
      '1,0': makeTile('house'),
    };
    const fadedExact = resolveQuestsAtPlacement(overgrownBoard, 1, 0, 5);
    expect(fadedExact.fadedQuests).toHaveLength(1);
    expect(fadedExact.updatedBoard['0,0'].questFaded).toBe(true);
  });
});