import { describe, it, expect } from 'vitest';
import type { HexDirection } from './types';
import {
  coordToKey,
  keyToCoord,
  getOppositeDirection,
  getNeighbor,
  getNeighbors,
  hexDistance,
  axialRound,
  hexToPixel,
  pixelToHex,
  getHexCorners,
} from './hexMath';

describe('hexMath — Geometría hexagonal base', () => {
  it('convierte entre coordenadas (q, r) y claves "q,r" limpiando el -0', () => {
    expect(coordToKey(0, -0)).toBe('0,0');
    expect(coordToKey(-3, 5)).toBe('-3,5');

    const parsed = keyToCoord('-3,5');
    expect(parsed).toEqual({ q: -3, r: 5 });

    const zeroParsed = keyToCoord('-0,0');
    expect(Object.is(zeroParsed.q, -0)).toBe(false);
    expect(zeroParsed).toEqual({ q: 0, r: 0 });
  });

  it('rechaza claves mal formadas o con decimales', () => {
    expect(() => keyToCoord('')).toThrow();
    expect(() => keyToCoord('1,2,3')).toThrow();
    expect(() => keyToCoord('1.5,0')).toThrow();
    expect(() => keyToCoord('bosque,0')).toThrow();
  });

  it('devuelve 6 vecinos únicos a distancia 1 del centro', () => {
    const origin = { q: 2, r: -1 };
    const neighbors = getNeighbors(origin.q, origin.r);

    expect(neighbors).toHaveLength(6);

    const uniqueKeys = new Set(neighbors.map((n) => coordToKey(n.q, n.r)));
    expect(uniqueKeys.size).toBe(6);

    for (const neighbor of neighbors) {
      expect(hexDistance(origin, neighbor)).toBe(1);
    }
  });

  it('cumple la simetría de direcciones opuestas: avanzar y volver regresa al origen', () => {
    const start = { q: -4, r: 7 };
    const directions: HexDirection[] = [0, 1, 2, 3, 4, 5];

    for (const dir of directions) {
      const opposite = getOppositeDirection(dir);
      expect(getOppositeDirection(opposite)).toBe(dir);

      const stepOut = getNeighbor(start.q, start.r, dir);
      const stepBack = getNeighbor(stepOut.q, stepOut.r, opposite);
      expect(stepBack).toEqual(start);
    }
  });

  it('calcula distancias hexagonales exactas en todos los cuadrantes', () => {
    expect(hexDistance({ q: 0, r: 0 }, { q: 0, r: 0 })).toBe(0);
    expect(hexDistance({ q: 0, r: 0 }, { q: 3, r: 0 })).toBe(3);
    expect(hexDistance({ q: -2, r: 3 }, { q: 1, r: -1 })).toBe(4);
  });

  it('mantiene ida y vuelta exacta hexToPixel -> pixelToHex en un mapa de 121 celdas', () => {
    const radius = 40;

    for (let q = -5; q <= 5; q++) {
      for (let r = -5; r <= 5; r++) {
        const pixel = hexToPixel(q, r, radius);
        const recovered = pixelToHex(pixel.x, pixel.y, radius);
        expect(recovered).toEqual({ q, r });
      }
    }
  });

  it('resuelve clics descentrados dentro del hexágono mediante axialRound', () => {
    const radius = 50;
    const target = { q: 3, r: -2 };
    const center = hexToPixel(target.q, target.r, radius);

    // Clic desplazado varios píxeles respecto al centro pero aún dentro del mismo hexágono
    const offCenterClick = pixelToHex(center.x + 12, center.y - 10, radius);
    expect(offCenterClick).toEqual(target);

    // Verificación directa de redondeo fraccionario sin producir -0
    const roundedOrigin = axialRound(-0.12, 0.08);
    expect(Object.is(roundedOrigin.q, -0)).toBe(false);
    expect(roundedOrigin).toEqual({ q: 0, r: 0 });
  });

  it('genera 6 vértices equidistantes al centro con radio exacto', () => {
    const center = { x: 100, y: 200 };
    const radius = 32;
    const corners = getHexCorners(center.x, center.y, radius);

    expect(corners).toHaveLength(6);
    for (const corner of corners) {
      const dist = Math.hypot(corner.x - center.x, corner.y - center.y);
      expect(dist).toBeCloseTo(radius, 6);
    }
  });
});