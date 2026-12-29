import { describe, it, expect } from 'vitest';
import { calcularPuntos } from './rules';

describe('Reglas de puntuación básicas', () => {
  it('da 4 puntos al colocar una Aldea junto a un Bosque (+1 base + 3 sinergia)', () => {
    const resultado = calcularPuntos('house', ['forest']);
    expect(resultado).toBe(4);
  });

  it('da 3 puntos al colocar un Bosque junto a otro Bosque (+1 base + 2 coincidencia)', () => {
    const resultado = calcularPuntos('forest', ['forest']);
    expect(resultado).toBe(3);
  });
});