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
 * Стены этажа = холст минус объединение комнат и дверных проёмов.
 * Проёмы перекрывают зазор между комнатами, поэтому в стене получается вырез.
 */
export function wallPolygons(doc: ProjectDoc, floor: number): PolygonWithHoles[] {
  return fromMulti(wallMultiPolygon(doc, floor))
}
