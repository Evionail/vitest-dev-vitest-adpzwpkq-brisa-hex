export type TileType = 'meadow' | 'forest' | 'house' | 'field' | 'river';

const SINERGIAS: Record<TileType, TileType[]> = {
  meadow: ['house', 'field'],
  forest: ['house'],
  house: ['forest', 'meadow', 'river'],
  field: ['river', 'house'],
  river: ['field', 'house'],
};

export function calcularPuntos(colocada: TileType, vecinos: TileType[]): number {
  let puntos = 1; // +1 base por colocar

  for (const vecino of vecinos) {
    if (vecino === colocada) {
      puntos += 2; // Coincidencia natural
    } else if (SINERGIAS[colocada].includes(vecino)) {
      puntos += 3; // Sinergia cruzada
    }
  }

  return puntos;
}