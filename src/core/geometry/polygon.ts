import type { Vec2 } from '../model'
import { add, closestOnSegment, cross, mul, norm, perp, sub } from './vec'

/**
 * Знаковая площадь (шнуровка). При оси Y вниз положительная площадь означает обход
 * по часовой стрелке на экране.
 */
export function signedArea(pts: Vec2[]): number {
  let s = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    s += a.x * b.y - b.x * a.y
  }
  return s / 2
}

export const area = (pts: Vec2[]): number => Math.abs(signedArea(pts))

export const isClockwise = (pts: Vec2[]): boolean => signedArea(pts) > 0

/** нормализуем порядок обхода: по часовой стрелке на экране */
export function ensureClockwise<T extends Vec2>(pts: T[]): T[] {
  return isClockwise(pts) ? pts : [...pts].reverse()
}

export function centroid(pts: Vec2[]): Vec2 {
  const a = signedArea(pts)
  if (Math.abs(a) < 1e-9) {
    const s = pts.reduce((acc, p) => add(acc, p), { x: 0, y: 0 })
    return mul(s, 1 / Math.max(1, pts.length))
  }
  let cx = 0
  let cy = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    const f = p.x * q.y - q.x * p.y
    cx += (p.x + q.x) * f
    cy += (p.y + q.y) * f
  }
  return { x: cx / (6 * a), y: cy / (6 * a) }
}

export function pointInPolygon(p: Vec2, pts: Vec2[]): boolean {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]
    const b = pts[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** внешняя нормаль к ребру i → i+1 */
export function outwardNormal(pts: Vec2[], i: number): Vec2 {
  const a = pts[i]
  const b = pts[(i + 1) % pts.length]
  const n = norm(perp(sub(b, a)))
  // при обходе по часовой стрелке (ось Y вниз) левый перпендикуляр смотрит внутрь
  return isClockwise(pts) ? mul(n, -1) : n
}

/** внешние нормали всех рёбер сразу: обход проверяется один раз, а не на каждое ребро */
export function outwardNormals(pts: Vec2[]): Vec2[] {
  const k = isClockwise(pts) ? -1 : 1
  return pts.map((a, i) => mul(norm(perp(sub(pts[(i + 1) % pts.length], a))), k))
}

export interface EdgeHit {
  index: number
  point: Vec2
  t: number
  dist: number
}

export function nearestEdge(p: Vec2, pts: Vec2[]): EdgeHit | null {
  let best: EdgeHit | null = null
  for (let i = 0; i < pts.length; i++) {
    const hit = closestOnSegment(p, pts[i], pts[(i + 1) % pts.length])
    if (!best || hit.dist < best.dist) best = { index: i, ...hit }
  }
  return best
}

/**
 * Расстояние вдоль луча origin + t*dir (dir — единичный) до ближайшего ребра контура,
 * или null, если луч контур не пересекает.
 */
export function rayHit(origin: Vec2, dir: Vec2, pts: Vec2[]): number | null {
  let best: number | null = null
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const e = sub(pts[(i + 1) % pts.length], a)
    const denom = cross(dir, e)
    if (Math.abs(denom) < 1e-12) continue // луч параллелен ребру
    const ao = sub(a, origin)
    const t = cross(ao, e) / denom
    const u = cross(ao, dir) / denom
    if (t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 && (best === null || t < best)) best = t
  }
  return best
}

export function bbox(pts: Vec2[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  return { minX, minY, maxX, maxY }
}
