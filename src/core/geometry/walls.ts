import polygonClipping, { type MultiPolygon, type Polygon as ClipPolygon, type Ring } from 'polygon-clipping'
import type { ProjectDoc, Vec2 } from '../model'
import { outlineOf, roomsOnFloor } from '../queries'
import { doorGeometry } from './doors'

export const toRing = (pts: Vec2[]): Ring => pts.map((p) => [p.x, p.y] as [number, number])
export const fromRing = (ring: Ring): Vec2[] => {
  const pts = ring.map(([x, y]) => ({ x, y }))
  const first = pts[0]
  const last = pts[pts.length - 1]
  if (pts.length > 1 && first.x === last.x && first.y === last.y) pts.pop()
  return pts
}
export const fromMulti = (mp: MultiPolygon): PolygonWithHoles[] => mp.map((poly) => poly.map(fromRing))

/** Полигон с дырками: [внешний контур, ...дырки] */
export type PolygonWithHoles = Vec2[][]

/** стены этажа в формате polygon-clipping (для дальнейших булевых операций) */
export function wallMultiPolygon(doc: ProjectDoc, floor: number): MultiPolygon {
  const outline = outlineOf(doc, floor)
  if (!outline || outline.vertices.length < 3) return []
  const cutters: ClipPolygon[] = roomsOnFloor(doc, floor)
    .filter((r) => r.kind === 'room' && r.vertices.length >= 3)
    .map((r) => [toRing(r.vertices)])
  for (const door of doc.doors) {
    if (door.floor !== floor) continue
    const g = doorGeometry(doc, door)
    if (g) cutters.push([toRing(g.quad)])
  }
  return cutters.length
    ? polygonClipping.difference([toRing(outline.vertices)], ...cutters)
    : [[toRing(outline.vertices)]]
}

/**
 * Кольца с добавленными вершинами в точках, которые лежат на их рёбрах (допуск tolerance).
 * Нужно 3D: у фасада одно длинное ребро холста, а материал у каждой комнаты за ним свой —
 * после дробления у каждого куска фасада своя боковая грань.
 */
export function densifyRings(polys: PolygonWithHoles[], points: Vec2[], tolerance = 1e-4): PolygonWithHoles[] {
  return polys.map((poly) =>
    poly.map((ring) => {
      const out: Vec2[] = []
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % ring.length]
        out.push(a)
        const dx = b.x - a.x
        const dy = b.y - a.y
        const l2 = dx * dx + dy * dy
        if (l2 < 1e-12) continue
        const inner: { t: number; p: Vec2 }[] = []
        for (const p of points) {
          const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2
          if (t <= 1e-6 || t >= 1 - 1e-6) continue
          const qx = a.x + dx * t
          const qy = a.y + dy * t
          if (Math.hypot(p.x - qx, p.y - qy) > tolerance) continue
          inner.push({ t, p: { x: qx, y: qy } })
        }
        inner.sort((u, v) => u.t - v.t)
        for (const { p } of inner) {
          const last = out[out.length - 1]
          const fresh = Math.hypot(p.x - last.x, p.y - last.y) > tolerance && Math.hypot(p.x - b.x, p.y - b.y) > tolerance
          if (fresh) out.push(p)
        }
      }
      return out
    }),
  )
}

/**
 * Стены этажа = холст минус объединение комнат и дверных проёмов.
 * Проёмы перекрывают зазор между комнатами, поэтому в стене получается вырез.
 */
export function wallPolygons(doc: ProjectDoc, floor: number): PolygonWithHoles[] {
  return fromMulti(wallMultiPolygon(doc, floor))
}
