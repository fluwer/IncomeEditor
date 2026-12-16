// Линии контура стен для 3D: только настоящие углы и края проёмов.
// Стены выдавлены с вырезами проёмов на всю высоту, а перемычки и подоконные части — отдельные призмы,
// поэтому рёбра самих призм дают ложные швы на сплошной стене. Здесь контур считается по стене целиком.

import polygonClipping, { type Polygon as ClipPolygon } from 'polygon-clipping'
import type { Vec2 } from '../model'
import { area } from './polygon'
import { cross, dist, dot, norm, sub } from './vec'
import { fromRing, toRing, type PolygonWithHoles } from './walls'

/** проём в стене: quad — его прямоугольник по толщине стены, sill / head — низ и верх от пола */
export interface WallOpening {
  quad: Vec2[]
  sill: number
  head: number
}

/** отрезок линии: a = b — вертикаль от y0 до y1, y0 = y1 — горизонталь a–b на этой высоте */
export interface WallLine {
  a: Vec2
  b: Vec2
  y0: number
  y1: number
}

/** точки ближе этого склеиваются, м */
const MERGE = 1e-4
/** кольца меньше этой площади — обрезки от стыковки, м² */
const MIN_RING_AREA = 1e-5
/** угол контура — поворот больше ~10° */
const CORNER_SIN = 0.17
const EPS = 1e-6

/** кольцо без дублей и почти прямых вершин: остаются только углы */
function cleanRing(ring: Vec2[]): Vec2[] {
  const pts: Vec2[] = []
  for (const p of ring) if (!pts.length || dist(p, pts[pts.length - 1]) > MERGE) pts.push(p)
  if (pts.length > 1 && dist(pts[0], pts[pts.length - 1]) <= MERGE) pts.pop()
  for (let changed = true; changed && pts.length > 3; ) {
    changed = false
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i + pts.length - 1) % pts.length]
      const next = pts[(i + 1) % pts.length]
      const u = norm(sub(pts[i], prev))
      const v = norm(sub(next, pts[i]))
      if (Math.abs(cross(u, v)) < CORNER_SIN && dot(u, v) > 0) {
        pts.splice(i, 1)
        changed = true
        break
      }
    }
  }
  return pts
}

/** кольца объединения стен и прямоугольников проёмов */
function unionRings(polys: PolygonWithHoles[], quads: Vec2[][]): Vec2[][] {
  const geoms: ClipPolygon[] = [...polys.map((p) => p.map(toRing)), ...quads.map((q) => [toRing(q)])]
  if (!geoms.length) return []
  return polygonClipping
    .union(geoms[0], ...geoms.slice(1))
    .flatMap((poly) => poly.map(fromRing))
    .map(cleanRing)
    .filter((r) => r.length >= 3 && area(r) >= MIN_RING_AREA)
}

const ringEdges = (ring: Vec2[], y: number): WallLine[] =>
  ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length], y0: y, y1: y }))

/** линии стен одной высоты: верхний и нижний контур, углы, края проёмов */
export function wallLines(polys: PolygonWithHoles[], height: number, openings: WallOpening[]): WallLine[] {
  const lines: WallLine[] = []
  const spans = openings.map((o) => ({ ...o, s: Math.min(o.sill, height), t: Math.min(o.head, height) }))
  // наверху проём закрыт перемычкой (или подоконной частью, если стена ниже подоконника)
  const closedTop = spans.filter((o) => o.t < height - EPS || o.s >= height - EPS)
  for (const ring of unionRings(polys, closedTop.map((o) => o.quad))) lines.push(...ringEdges(ring, height))
  // внизу закрыт подоконной частью
  const closedBottom = spans.filter((o) => o.s > EPS)
  for (const ring of unionRings(polys, closedBottom.map((o) => o.quad))) lines.push(...ringEdges(ring, 0))
  // углы — по стене без проёмов: вырез проёма углом не считается
  for (const ring of unionRings(polys, spans.map((o) => o.quad))) {
    for (const p of ring) lines.push({ a: p, b: p, y0: 0, y1: height })
  }
  // края проёмов
  for (const o of spans) {
    if (o.t - o.s < EPS) continue
    for (const p of o.quad) lines.push({ a: p, b: p, y0: o.s, y1: o.t })
    if (o.t < height - EPS) lines.push(...ringEdges(o.quad, o.t))
    if (o.s > EPS) lines.push(...ringEdges(o.quad, o.s))
  }
  return lines
}
