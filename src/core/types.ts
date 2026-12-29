export type TileType = 'meadow' | 'forest' | 'house' | 'field' | 'river';

/**
 * 6 direcciones alrededor de un hexágono pointy-top:
 * 0: Este, 1: Noreste, 2: Noroeste, 3: Oeste, 4: Suroeste, 5: Sureste
 */
export type HexDirection = 0 | 1 | 2 | 3 | 4 | 5;

export interface HexCoord {
  q: number;
  r: number;
}

export interface PixelCoord {
  x: number;
  y: number;
}

export type QuestMode = 'atLeast' | 'exact';

export type SixEdges = readonly [
  TileType,
  TileType,
  TileType,
  TileType,
  TileType,
  TileType,
];

/**
 * Pieza en mano o en cola antes de colocarse en el tablero.
 */
export interface PendingTile {
  type: TileType;
  questTarget?: number;
  questMode?: QuestMode;      // Reservado para objetivos exactos futuros
  edges?: SixEdges;           // Reservado para losetas multi-borde futuras
  rotation?: HexDirection;    // Reservado para rotación manual (pasos de 60°)
}

/**
 * Loseta ya colocada dentro del diccionario board["q,r"].
 */
export interface TileData {
  type: TileType;
  placedBy?: string;
  placedAt: number;
  questTarget?: number;
  questMode?: QuestMode;
  questCompleted?: boolean;
  questFaded?: boolean;
  edges?: SixEdges;
  rotation?: HexDirection;
}

export type GameMode = 'solo' | 'coop';

export interface GameState {
  id: string;
  mode: GameMode;
  seed: number;
  turn: number;
  score: number;
  tilesRemaining: number;
  zenMode?: boolean;
  currentTile: PendingTile;
  nextTile: PendingTile;
  recentTypes?: TileType[];   // Historial breve para control anti-rachas en rng.ts
  rngState: number;
  board: Record<string, TileData>;
  updatedAt: number;
}

/**
 * Eventos descriptivos emitidos por el motor para que Canvas y Web Audio
 * reaccionen en el Hito 2 sin acoplar la lógica a la interfaz.
 */
export type GameEvent =
  | {
      type: 'TILE_PLACED';
      key: string;
      coord: HexCoord;
      tileType: TileType;
      pointsEarned: number;
    }
  | {
      type: 'PERFECT_FIT';
      key: string;
      coord: HexCoord;
      bonusPoints: number;
    }
  | {
      type: 'QUEST_COMPLETED';
      questKey: string;
      tileType: TileType;
      clusterSize: number;
      rewardPoints: number;
      rewardTiles: number;
    }
  | {
      type: 'QUEST_FADED';
      questKey: string;
      tileType: TileType;
      finalSize: number;
      target: number;
    }
  | {
      type: 'STACK_EMPTY';
      finalScore: number;
    };

export interface PlaceTileOptions {
  placedBy?: string;
  timestamp?: number;
}

export type PlacementFailureReason =
  | 'NO_TILES_REMAINING'
  | 'CELL_OCCUPIED'
  | 'NOT_ADJACENT';

export interface PlaceTileResult {
  ok: boolean;
  nextState: GameState;
  events: GameEvent[];
  reason?: PlacementFailureReason;
}