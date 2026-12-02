import type { Door, EdgeRef, ProjectDoc, Room, Vec2 } from '../model'
import { findRoom, roomsOnFloor } from '../queries'
import { outwardNormal, pointInPolygon } from './polygon'
import { add, closestOnSegment, cross, dist, dot, lerp, mul, norm, sub } from './vec'

/** максимальная толщина стены, через которую ищем парное ребро, м */
export const MAX_WALL_THICKNESS = 0.8
/** насколько проём заходит внутрь комнат, чтобы объединение полигонов склеилось */
const DOOR_OVERLAP = 0.01

export function edgeIndex(room: Room, v1: string, v2: string): number {
  const n = room.vertices.length
  for (let i = 0; i < n; i++) {
    if (room.vertices[i].id === v1 && room.vertices[(i + 1) % n].id === v2) return i
  }
  return -1
}

export function edgeRefAt(room: Room, index: number): EdgeRef {
  const n = room.vertices.length
  return { roomId: room.id, v1: room.vertices[index].id, v2: room.vertices[(index + 1) % n].id }
}

export function edgePoints(doc: ProjectDoc, ref: EdgeRef): [Vec2, Vec2] | null {
  const room = findRoom(doc, ref.roomId)
  if (!room) return null
  const i = edgeIndex(room, ref.v1, ref.v2)
  if (i < 0) return null
  return [room.vertices[i], room.vertices[(i + 1) % room.vertices.length]]
}

export const sameEdge = (a: EdgeRef, b: EdgeRef): boolean =>
  a.roomId === b.roomId && a.v1 === b.v1 && a.v2 === b.v2

/** параметр центра проёма, при котором проём целиком помещается на ребре */
function clampT(t: number, edgeLength: number, width: number): number {
  const m = width / 2 / edgeLength
  return Math.min(1 - m, Math.max(m, t))
}

export interface DoorGeometry {
  /** прямоугольник проёма по периметру: A−, A+, B+, B− */
  quad: Vec2[]
  centerA: Vec2
  centerB: Vec2
  along: Vec2
}

/**
 * Геометрия проёма между ребром a и его проекцией на ребро b.
 * null — если рёбер больше нет или проём перестал помещаться (например, после редактирования комнат).
 */
export function doorGeometry(
  doc: ProjectDoc,
  door: Pick<Door, 'a' | 'b' | 'width'>,
  overlap = DOOR_OVERLAP,
): DoorGeometry | null {
  const ea = edgePoints(doc, door.a)
  const eb = edgePoints(doc, door.b)
  if (!ea || !eb) return null
  return computeDoorQuad(ea, door.a.t, eb, door.width, overlap)
}

function computeDoorQuad(
  [a1, a2]: [Vec2, Vec2],
  t: number,
  [b1, b2]: [Vec2, Vec2],
  width: number,
  overlap: number,
): DoorGeometry | null {
  const la = dist(a1, a2)
  const lb = dist(b1, b2)
  if (la < width - 1e-6 || lb < width - 1e-6) return null
  const along = norm(sub(a2, a1))
  const ub = norm(sub(b2, b1))
  if (Math.abs(cross(along, ub)) > 0.05) return null
  const centerA = lerp(a1, a2, clampT(t, la, width))
  // центр на ребре b — перпендикуляр из центра на ребре a
  const ab = sub(b2, b1)
  const tb = dot(sub(centerA, b1), ab) / dot(ab, ab)
  const m = width / 2 / lb
  if (tb < m - 0.02 || tb > 1 - m + 0.02) return null
  const centerB = lerp(b1, b2, tb)
  const gap = dist(centerA, centerB)
  if (gap > MAX_WALL_THICKNESS) return null
  const across = gap > 1e-9 ? norm(sub(centerB, centerA)) : { x: 0, y: 0 }
  const half = mul(along, width / 2)
  const pa = sub(centerA, mul(across, overlap))
  const pb = add(centerB, mul(across, overlap))
  return {
    quad: [sub(pa, half), add(pa, half), add(pb, half), sub(pb, half)],
    centerA,
    centerB,
    along,
  }
}

/** занят ли участок ребра другим проёмом */
function overlapsExistingDoor(doc: ProjectDoc, ref: EdgeRef, center: Vec2, width: number): boolean {
  for (const d of doc.doors) {
    const g = doorGeometry(doc, d)
    if (!g) continue
    const c = sameEdge(d.a, ref) ? g.centerA : sameEdge(d.b, ref) ? g.centerB : null
    if (c && dist(c, center) < (width + d.width) / 2) return true
  }
  return false
}

export interface DoorPlacement {
  valid: boolean
  reason?: string
  a: EdgeRef & { t: number }
  b: EdgeRef | null
  /** превью: проём, если найдено парное ребро, иначе отрезок на основном ребре */
  quad: Vec2[]
  along: Vec2
  center: Vec2
}

/** Поиск места для проёма возле точки p (порт PolygonUtils.TryFindSecondaryEdgeSegment) */
export function findDoorPlacement(
  doc: ProjectDoc,
  floor: number,
  p: Vec2,
  width: number,
  snapDistance: number,
): DoorPlacement | null {
  const rooms = roomsOnFloor(doc, floor).filter((r) => r.kind === 'room')
  // ближайшее ребро
  let best: { room: Room; index: number; dist: number; t: number } | null = null
  for (const room of rooms) {
    const n = room.vertices.length
    for (let i = 0; i < n; i++) {
      const hit = closestOnSegment(p, room.vertices[i], room.vertices[(i + 1) % n])
      if (hit.dist <= snapDistance && (!best || hit.dist < best.dist)) best = { room, index: i, ...hit }
    }
  }
  if (!best) return null

  const { room, index } = best
  const n = room.vertices.length
  const a1 = room.vertices[index]
  const a2 = room.vertices[(index + 1) % n]
  const la = dist(a1, a2)
  const along = norm(sub(a2, a1))
  const aRef = { ...edgeRefAt(room, index), t: la > width ? clampT(best.t, la, width) : 0.5 }
  const center = lerp(a1, a2, aRef.t)
  const half = mul(along, width / 2)
  const flat = [sub(center, half), add(center, half)]
  const fail = (reason: string): DoorPlacement => ({ valid: false, reason, a: aRef, b: null, quad: flat, along, center })

  if (la < width) return fail('Стена короче проёма')
  if (overlapsExistingDoor(doc, aRef, center, width)) return fail('На стене уже есть проём')

  const normal = outwardNormal(room.vertices, index)
  let found: { ref: EdgeRef; geometry: DoorGeometry; gap: number } | null = null
  for (const other of rooms) {
    if (other.id === room.id) continue
    const m = other.vertices.length
    for (let j = 0; j < m; j++) {
      const b1 = other.vertices[j]
      const b2 = other.vertices[(j + 1) % m]
      const g = computeDoorQuad([a1, a2], aRef.t, [b1, b2], width, 0)
      if (!g) continue
      const gap = dist(g.centerA, g.centerB)
      // парное ребро должно лежать снаружи комнаты a, по направлению внешней нормали
      if (gap > 1e-6 && dot(norm(sub(g.centerB, g.centerA)), normal) < 0.5) continue
      const ref = edgeRefAt(other, j)
      if (overlapsExistingDoor(doc, ref, g.centerB, width)) continue
      // проём не должен пересекать третью комнату
      const mid = lerp(g.centerA, g.centerB, 0.5)
      if (rooms.some((r) => r.id !== room.id && r.id !== other.id && pointInPolygon(mid, r.vertices))) continue
      if (!found || gap < found.gap) found = { ref, geometry: g, gap }
    }
  }
  if (!found) return fail('Не найдена соседняя комната за стеной')
  return { valid: true, a: aRef, b: found.ref, quad: found.geometry.quad, along, center }
}

/** Удаляет проёмы, которые после изменения геометрии перестали быть корректными */
export function removeBrokenDoors(doc: ProjectDoc): number {
  const before = doc.doors.length
  doc.doors = doc.doors.filter((d) => doorGeometry(doc, d) !== null)
  return before - doc.doors.length
}

export const doorsOnEdge = (doc: ProjectDoc, ref: EdgeRef): Door[] =>
  doc.doors.filter((d) => sameEdge(d.a, ref) || sameEdge(d.b, ref))

export const doorsOfRoom = (doc: ProjectDoc, roomId: string): Door[] =>
  doc.doors.filter((d) => d.a.roomId === roomId || d.b.roomId === roomId)

/** текущая позиция центра проёма вдоль ребра a, для пересчёта t после перемещения */
export function projectT(doc: ProjectDoc, ref: EdgeRef, p: Vec2): number | null {
  const e = edgePoints(doc, ref)
  if (!e) return null
  return closestOnSegment(p, e[0], e[1]).t
}
