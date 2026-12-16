// Срез стен для 3D («Высота стен с обрезкой»): дальние от камеры наружные стены — в полную высоту,
// остальное — низкое, чтобы были видны трубы и приборы.

import polygonClipping, { type Polygon as ClipPolygon } from 'polygon-clipping'
import type { ProjectDoc, Vec2 } from '../model'
import { outlineOf, roomsOnFloor } from '../queries'
import { MAX_WALL_THICKNESS } from './doors'
import { outwardNormal } from './polygon'
import { add, cross, dot, mul, norm, sub } from './vec'
import { fromMulti, toRing, wallMultiPolygon, type PolygonWithHoles } from './walls'
import { wallSegments } from './wallSegments'

/** ребро холста «дальнее», если его внешняя нормаль смотрит от камеры сильнее этого порога */
export const CUTAWAY_FAR_DOT = 0.15
/** толщина наружной стены, если за ребром холста не нашлось помещения */
const FALLBACK_WALL_DEPTH = 0.4

export interface Cutaway {
  /** дальние наружные стены — в полную высоту */
  full: PolygonWithHoles[]
  /** остальное: ближние наружные стены и перегородки — низкие */
  low: PolygonWithHoles[]
  /** индексы дальних рёбер холста */
  farEdges: Set<number>
}

/** индексы рёбер холста, которые смотрят от камеры (горизонтальное направление взгляда в плане) */
export function farOutlineEdges(doc: ProjectDoc, floor: number, viewDir: Vec2): Set<number> {
  const outline = outlineOf(doc, floor)
  const far = new Set<number>()
  if (!outline) return far
  const dir = norm(viewDir)
  for (let i = 0; i < outline.vertices.length; i++) {
    if (dot(outwardNormal(outline.vertices, i), dir) > CUTAWAY_FAR_DOT) far.add(i)
  }
  return far
}

/** толщина наружной стены у ребра холста: до ближайшего параллельного ребра помещения за ним */
function wallDepth(doc: ProjectDoc, floor: number, a: Vec2, b: Vec2, inward: Vec2): number {
  const along = norm(sub(b, a))
  const len = dot(sub(b, a), along)
  let best = Infinity
  for (const room of roomsOnFloor(doc, floor)) {
    if (room.kind !== 'room') continue
    const n = room.vertices.length
    for (let i = 0; i < n; i++) {
      const r1 = room.vertices[i]
      const r2 = room.vertices[(i + 1) % n]
      if (Math.abs(cross(along, norm(sub(r2, r1)))) > 0.05) continue
      const offset = dot(sub(r1, a), inward)
      if (offset <= 1e-6 || offset > MAX_WALL_THICKNESS) continue
      // ребро помещения должно лежать напротив этого участка холста
      const s1 = dot(sub(r1, a), along)
      const s2 = dot(sub(r2, a), along)
      if (Math.min(len, Math.max(s1, s2)) - Math.max(0, Math.min(s1, s2)) <= 1e-6) continue
      best = Math.min(best, offset)
    }
  }
  return Number.isFinite(best) ? best + 0.01 : FALLBACK_WALL_DEPTH
}

/**
 * Разбиение стен этажа для режима «Высота стен с обрезкой» (только визуально):
 * полосы вдоль дальних рёбер холста — в полную высоту, всё остальное — низкое.
 */
export function cutawayWalls(doc: ProjectDoc, floor: number, viewDir: Vec2): Cutaway {
  const walls = wallMultiPolygon(doc, floor)
  const outline = outlineOf(doc, floor)
  const farEdges = farOutlineEdges(doc, floor, viewDir)
  if (!outline || !walls.length || !farEdges.size) return { full: [], low: fromMulti(walls), farEdges }

  const n = outline.vertices.length
  const bands: ClipPolygon[] = [...farEdges].map((i) => {
    const a = outline.vertices[i]
    const b = outline.vertices[(i + 1) % n]
    const inward = mul(outwardNormal(outline.vertices, i), -1)
    const depth = mul(inward, wallDepth(doc, floor, a, b, inward))
    return [toRing([a, b, add(b, depth), add(a, depth)])]
  })
  // полоса берётся на 1 см глубже стены — запас не должен заходить в перегородки:
  // иначе у торца перегородки остаётся высокий выступ в 1 см (две лишние линии во всю высоту)
  const partitions: ClipPolygon[] = wallSegments(doc, floor)
    .filter((s) => !s.exterior)
    .map((s) => [toRing(s.quad)])
  const banded = polygonClipping.union(bands[0], ...bands.slice(1))
  const farBand = partitions.length ? polygonClipping.difference(banded, ...partitions) : banded
  return {
    full: fromMulti(polygonClipping.intersection(walls, farBand)),
    low: fromMulti(polygonClipping.difference(walls, farBand)),
    farEdges,
  }
}
