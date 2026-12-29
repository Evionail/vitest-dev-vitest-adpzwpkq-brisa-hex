import type {
    HexDirection,
    PendingTile,
    TileData,
    TileType,
  } from './types';
  import {
    coordToKey,
    getNeighbor,
    getOppositeDirection,
  } from './hexMath';
  
  export type EdgeRelation = 'empty' | 'neutral' | 'match' | 'synergy';
  
  export interface EdgeEvaluation {
    direction: HexDirection;
    neighborKey: string;
    relation: EdgeRelation;
    points: number;
  }
  
  export interface PlacementScoreBreakdown {
    basePoints: number;
    edgePoints: number;
    modifierPoints: number;
    perfectFitBonus: number;
    totalPoints: number;
    occupiedNeighbors: number;
    positiveEdges: number;
    isPerfectFit: boolean;
    edges: EdgeEvaluation[];
  }
  
  export interface ScoringModifierContext {
    board: Readonly<Record<string, TileData>>;
    q: number;
    r: number;
    tile: PendingTile | TileData;
    edges: readonly EdgeEvaluation[];
  }
  
  export interface TileCatalogEntry {
    type: TileType;
    label: string;
    weight: number;
    synergies: readonly TileType[];
    /**
     * Gancho opcional para piezas especiales futuras (ej. Molino que duplica campos vecinos).
     */
    scoringModifier?: (ctx: ScoringModifierContext) => number;
  }
  
  /**
   * Constantes numéricas centralizadas del GDD para facilitar ajustes de balanceo.
   */
  export const SCORING_RULES = {
    BASE_PLACEMENT_POINTS: 1,
    MATCH_EDGE_POINTS: 2,
    SYNERGY_EDGE_POINTS: 3,
    NEUTRAL_EDGE_POINTS: 0,
    PERFECT_FIT_BONUS: 15,
    PERFECT_FIT_REQUIRED_NEIGHBORS: 6,
    PERFECT_FIT_MIN_POSITIVE_EDGES: 4,
    QUEST_COMPLETION_POINTS: 25,
    INITIAL_TILE_STACK: 30,
  } as const;
  
  /**
   * Catálogo inicial de 5 terrenos del MVP.
   * Las sinergias se evalúan desde la perspectiva de la pieza que se coloca.
   */
  export const TILE_CATALOG: Readonly<Record<TileType, TileCatalogEntry>> = {
    meadow: {
      type: 'meadow',
      label: 'Pradera',
      weight: 20,
      synergies: ['house', 'field'],
    },
    forest: {
      type: 'forest',
      label: 'Bosque',
      weight: 25,
      synergies: ['house'],
    },
    house: {
      type: 'house',
      label: 'Aldea',
      weight: 20,
      synergies: ['forest', 'meadow', 'river'],
    },
    field: {
      type: 'field',
      label: 'Campo',
      weight: 20,
      synergies: ['river', 'house'],
    },
    river: {
      type: 'river',
      label: 'Río',
      weight: 15,
      synergies: ['field', 'house'],
    },
  };
  
  const ALL_DIRECTIONS: readonly HexDirection[] = [0, 1, 2, 3, 4, 5] as const;
  
  /**
   * Obtiene el terreno expuesto en la dirección `dir` (0..5) de una loseta.
   * - En el MVP (losetas monotipo sin `edges`), devuelve `tile.type`.
   * - En futuras losetas multi-borde, aplica `rotation` desplazando el arreglo `edges`.
   */
  export function getEdgeTerrain(
    tile: PendingTile | TileData,
    dir: HexDirection,
  ): TileType {
    if (!tile.edges) {
      return tile.type;
    }
  
    const rotation = tile.rotation ?? 0;
    const sourceIndex = (((dir - rotation) % 6) + 6) % 6;
    return tile.edges[sourceIndex];
  }
  
  /**
   * Indica si dos losetas adyacentes conectan con el mismo terreno a través del borde compartido.
   * Será utilizada por `clusters.ts` (BFS) para trazar grupos conectados.
   */
  export function doTilesConnect(
    tileA: PendingTile | TileData,
    dirFromAToB: HexDirection,
    tileB: PendingTile | TileData,
  ): boolean {
    const terrainA = getEdgeTerrain(tileA, dirFromAToB);
    const terrainB = getEdgeTerrain(tileB, getOppositeDirection(dirFromAToB));
    return terrainA === terrainB;
  }
  
  /**
   * Evalúa qué relación tiene el terreno de un borde colocado frente al borde vecino.
   */
  export function evaluateEdgeRelation(
    placedTerrain: TileType,
    neighborTerrain: TileType,
  ): { relation: Exclude<EdgeRelation, 'empty'>; points: number } {
    if (placedTerrain === neighborTerrain) {
      return {
        relation: 'match',
        points: SCORING_RULES.MATCH_EDGE_POINTS,
      };
    }
  
    if (TILE_CATALOG[placedTerrain].synergies.includes(neighborTerrain)) {
      return {
        relation: 'synergy',
        points: SCORING_RULES.SYNERGY_EDGE_POINTS,
      };
    }
  
    return {
      relation: 'neutral',
      points: SCORING_RULES.NEUTRAL_EDGE_POINTS,
    };
  }
  
  /**
   * Calcula el puntaje completo y el desglose por borde al colocar `tile` en `(q, r)`.
   * Función pura: sirve tanto para confirmar jugadas en `engine.ts` como para el hover en Canvas.
   */
  export function evaluatePlacement(
    board: Readonly<Record<string, TileData>>,
    q: number,
    r: number,
    tile: PendingTile | TileData,
  ): PlacementScoreBreakdown {
    const edges: EdgeEvaluation[] = [];
    let edgePoints = 0;
    let occupiedNeighbors = 0;
    let positiveEdges = 0;
  
    for (const dir of ALL_DIRECTIONS) {
      const neighborCoord = getNeighbor(q, r, dir);
      const neighborKey = coordToKey(neighborCoord.q, neighborCoord.r);
      const neighborTile = board[neighborKey];
  
      if (!neighborTile) {
        edges.push({
          direction: dir,
          neighborKey,
          relation: 'empty',
          points: 0,
        });
        continue;
      }
  
      occupiedNeighbors++;
      const placedTerrain = getEdgeTerrain(tile, dir);
      const neighborTerrain = getEdgeTerrain(
        neighborTile,
        getOppositeDirection(dir),
      );
  
      const { relation, points } = evaluateEdgeRelation(
        placedTerrain,
        neighborTerrain,
      );
  
      if (relation === 'match' || relation === 'synergy') {
        positiveEdges++;
      }
  
      edgePoints += points;
      edges.push({
        direction: dir,
        neighborKey,
        relation,
        points,
      });
    }
  
    const isPerfectFit =
      occupiedNeighbors === SCORING_RULES.PERFECT_FIT_REQUIRED_NEIGHBORS &&
      positiveEdges >= SCORING_RULES.PERFECT_FIT_MIN_POSITIVE_EDGES;
  
    const perfectFitBonus = isPerfectFit ? SCORING_RULES.PERFECT_FIT_BONUS : 0;
  
    const catalogEntry = TILE_CATALOG[tile.type];
    const modifierPoints = catalogEntry.scoringModifier
      ? catalogEntry.scoringModifier({ board, q, r, tile, edges })
      : 0;
  
    const basePoints = SCORING_RULES.BASE_PLACEMENT_POINTS;
    const totalPoints =
      basePoints + edgePoints + modifierPoints + perfectFitBonus;
  
    return {
      basePoints,
      edgePoints,
      modifierPoints,
      perfectFitBonus,
      totalPoints,
      occupiedNeighbors,
      positiveEdges,
      isPerfectFit,
      edges,
    };
  }
  
  /**
   * Devuelve la recompensa al completar un objetivo suave según el turno actual (1-based):
   * - Turnos 1..15: +4 losetas y +25 puntos
   * - Turnos 16+:   +5 losetas y +25 puntos
   */
  export function getQuestReward(turn: number): {
    rewardTiles: number;
    rewardPoints: number;
  } {
    const rewardTiles = turn <= 15 ? 4 : 5;
    return {
      rewardTiles,
      rewardPoints: SCORING_RULES.QUEST_COMPLETION_POINTS,
    };
  }