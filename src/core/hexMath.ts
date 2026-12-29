import type { HexCoord, HexDirection, PixelCoord } from './types';

const SQRT3 = Math.sqrt(3);

/**
 * Vectores axiales en orden de dirección 0..5.
 * El borde opuesto de cualquier dirección `dir` corresponde a `(dir + 3) % 6`.
 */
export const HEX_DIRECTIONS: readonly HexCoord[] = [
  { q: 1, r: 0 },   // 0: Este
  { q: 1, r: -1 },  // 1: Noreste
  { q: 0, r: -1 },  // 2: Noroeste
  { q: -1, r: 0 },  // 3: Oeste
  { q: -1, r: 1 },  // 4: Suroeste
  { q: 0, r: 1 },   // 5: Sureste
] as const;

function normalizeZero(n: number): number {
  return n === 0 ? 0 : n;
}

/**
 * Convierte coordenadas enteras (q, r) en la clave del diccionario ("q,r").
 */
export function coordToKey(q: number, r: number): string {
  return `${normalizeZero(q)},${normalizeZero(r)}`;
}

/**
 * Convierte una clave "q,r" de vuelta a un objeto { q, r }.
 * Lanza error si el formato no corresponde a dos enteros válidos.
 */
export function keyToCoord(key: string): HexCoord {
  const parts = key.split(',');
  if (parts.length !== 2 || parts[0].trim() === '' || parts[1].trim() === '') {
    throw new Error(`Clave hexagonal inválida: "${key}"`);
  }

  const q = Number(parts[0]);
  const r = Number(parts[1]);

  if (!Number.isInteger(q) || !Number.isInteger(r)) {
    throw new Error(`Las coordenadas deben ser números enteros: "${key}"`);
  }

  return { q: normalizeZero(q), r: normalizeZero(r) };
}

/**
 * Devuelve el índice del borde opuesto (0 <-> 3, 1 <-> 4, 2 <-> 5).
 */
export function getOppositeDirection(dir: HexDirection): HexDirection {
  return ((dir + 3) % 6) as HexDirection;
}

/**
 * Devuelve la coordenada vecina en una dirección específica (0..5).
 */
export function getNeighbor(q: number, r: number, dir: HexDirection): HexCoord {
  const delta = HEX_DIRECTIONS[dir];
  return {
    q: normalizeZero(q + delta.q),
    r: normalizeZero(r + delta.r),
  };
}

/**
 * Devuelve los 6 vecinos en orden estricto de dirección (índice 0 a 5).
 */
export function getNeighbors(q: number, r: number): HexCoord[] {
  return HEX_DIRECTIONS.map((delta) => ({
    q: normalizeZero(q + delta.q),
    r: normalizeZero(r + delta.r),
  }));
}

/**
 * Distancia en pasos hexagonales entre dos celdas usando la identidad q + r + s = 0.
 */
export function hexDistance(a: HexCoord, b: HexCoord): number {
  const dq = Math.abs(a.q - b.q);
  const dr = Math.abs(a.r - b.r);
  const ds = Math.abs(a.q + a.r - (b.q + b.r));
  return (dq + dr + ds) / 2;
}

/**
 * Redondea coordenadas axiales fraccionarias al hexágono más cercano
 * preservando la restricción cúbica q + r + s = 0.
 */
export function axialRound(qFrac: number, rFrac: number): HexCoord {
  const sFrac = -qFrac - rFrac;

  let rq = Math.round(qFrac);
  let rr = Math.round(rFrac);
  const rs = Math.round(sFrac);

  const qDiff = Math.abs(rq - qFrac);
  const rDiff = Math.abs(rr - rFrac);
  const sDiff = Math.abs(rs - sFrac);

  if (qDiff > rDiff && qDiff > sDiff) {
    rq = -rr - rs;
  } else if (rDiff > sDiff) {
    rr = -rq - rs;
  }

  return {
    q: normalizeZero(rq),
    r: normalizeZero(rr),
  };
}

/**
 * Convierte coordenadas axiales (q, r) al centro en píxeles (x, y)
 * para hexágonos con orientación pointy-top de radio `radius`.
 */
export function hexToPixel(q: number, r: number, radius: number): PixelCoord {
  if (radius <= 0) {
    throw new Error(`El radio del hexágono debe ser mayor que 0 (recibido: ${radius})`);
  }

  const x = radius * (SQRT3 * q + (SQRT3 / 2) * r);
  const y = radius * (1.5 * r);

  return {
    x: normalizeZero(x),
    y: normalizeZero(y),
  };
}

/**
 * Convierte un punto en píxeles (x, y) a la coordenada axial (q, r) del hexágono
 * que contiene ese punto (orientación pointy-top).
 */
export function pixelToHex(x: number, y: number, radius: number): HexCoord {
  if (radius <= 0) {
    throw new Error(`El radio del hexágono debe ser mayor que 0 (recibido: ${radius})`);
  }

  const qFrac = ((SQRT3 / 3) * x - (1 / 3) * y) / radius;
  const rFrac = ((2 / 3) * y) / radius;

  return axialRound(qFrac, rFrac);
}

/**
 * Calcula los 6 vértices en píxeles de un hexágono pointy-top centrado en (centerX, centerY).
 * Útil para dibujar polígonos exactos en Canvas 2D en el Hito 2.
 */
export function getHexCorners(
  centerX: number,
  centerY: number,
  radius: number,
): PixelCoord[] {
  if (radius <= 0) {
    throw new Error(`El radio del hexágono debe ser mayor que 0 (recibido: ${radius})`);
  }

  const corners: PixelCoord[] = [];
  for (let i = 0; i < 6; i++) {
    const angleRad = ((60 * i - 30) * Math.PI) / 180;
    corners.push({
      x: centerX + radius * Math.cos(angleRad),
      y: centerY + radius * Math.sin(angleRad),
    });
  }
  return corners;
}