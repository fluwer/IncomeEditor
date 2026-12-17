// Срез стен для 3D («Высота стен с обрезкой»): дальние от камеры наружные стены — в полную высоту,
// остальное — низкое, чтобы были видны трубы и приборы.

import polygonClipping, { type Polygon as ClipPolygon } from 'polygon-clipping'
import type { EdgeRef, ProjectDoc, Vec2 } from '../model'
import { outlineOf } from '../queries'
import { edgeIndex } from './doors'
import { outwardNormals } from './polygon'
import { dot, norm } from './vec'
import { fromMulti, toRing, wallMultiPolygon, type PolygonWithHoles } from './walls'
import { wallMasses, wallSegments, type WallMass, type WallSegment } from './wallSegments'

/** ребро холста «дальнее», если его внешняя нормаль смотрит от камеры сильнее этого порога */
export const CUTAWAY_FAR_DOT = 0.15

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
  return outline ? farEdgesOf(outwardNormals(outline.vertices), viewDir) : new Set()
}

/** то же по заранее посчитанным нормалям холста — для проверки на каждом кадре */
export function farEdgesOf(normals: Vec2[], viewDir: Vec2): Set<number> {
  const dir = norm(viewDir)
  const far = new Set<number>()
  normals.forEach((n, i) => {
    if (dot(n, dir) > CUTAWAY_FAR_DOT) far.add(i)
  })
  return far
}

/** участки и массивы этажа, если они уже посчитаны (в 3D — один раз на сборку сцены) */
export interface WallPiecesCache {
  segments: WallSegment[]
  masses: WallMass[]
}

/**
 * Разбиение стен этажа для режима «Высота стен с обрезкой» (только визуально), по кускам стен:
 * высокие — наружные участки у дальних рёбер холста и куски вне участков (углы, стыки, толстые массивы),
 * которые лежат на дальних рёбрах холста не меньше, чем на ближних. Остальное — низкое.
 */
export function cutawayWalls(doc: ProjectDoc, floor: number, viewDir: Vec2, cache?: WallPiecesCache): Cutaway {
  const walls = wallMultiPolygon(doc, floor)
  const outline = outlineOf(doc, floor)
  const farEdges = farOutlineEdges(doc, floor, viewDir)
  if (!outline || !walls.length || !farEdges.size) return { full: [], low: fromMulti(walls), farEdges }

  /** ребро холста: дальнее, ближнее или это не холст */
  const side = (e: EdgeRef): 'far' | 'near' | null => {
    if (e.roomId !== outline.id) return null
    const i = edgeIndex(outline, e.v1, e.v2)
    return farEdges.has(i >= 0 ? i : edgeIndex(outline, e.v2, e.v1)) ? 'far' : 'near'
  }

  const segments = cache?.segments ?? wallSegments(doc, floor)
  const masses = cache?.masses ?? wallMasses(doc, floor, segments)
  const tall: ClipPolygon[] = segments.filter((s) => s.exterior && side(s.b) === 'far').map((s) => [toRing(s.quad)])
  for (const mass of masses) {
    let far = 0
    let near = 0
    mass.edges.forEach((e, i) => {
      const s = side(e)
      if (s === 'far') far += mass.lengths[i]
      else if (s === 'near') near += mass.lengths[i]
    })
    if (far > 0 && far >= near) tall.push(mass.polygon.map(toRing))
  }
  if (!tall.length) return { full: [], low: fromMulti(walls), farEdges }

  const tallArea = polygonClipping.union(tall[0], ...tall.slice(1))
  return {
    full: fromMulti(polygonClipping.intersection(walls, tallArea)),
    low: fromMulti(polygonClipping.difference(walls, tallArea)),
    farEdges,
  }
}
