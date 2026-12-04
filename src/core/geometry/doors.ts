import type { Door, EdgeRef, OpeningKind, ProjectDoc, Room, Vec2 } from '../model'
import { findRoom, roomsOnFloor } from '../queries'
import { outwardNormal, pointInPolygon } from './polygon'
import { add, closestOnSegment, cross, dist, dot, lerp, mul, norm, sub } from './vec'

/** максимальная толщина стены, через которую ищем парное ребро, м */
export const MAX_WALL_THICKNESS = 0.8
/** насколько проём заходит внутрь комнат, чтобы объединение полигонов склеилось */
const DOOR_OVERLAP = 0.01

/** размеры проёмов по умолчанию, м: ширина, высота, низ от пола и минимальная ширина */
export const OPENING_DEFAULTS: Record<OpeningKind, { width: number; height: number; sill: number; minWidth: number }> = {
  door: { width: 0.9, height: 2.1, sill: 0, minWidth: 0.6 },
  window: { width: 1.2, height: 1.4, sill: 0.8, minWidth: 0.4 },
}
export const MIN_DOOR_WIDTH = OPENING_DEFAULTS.door.minWidth
export const DEFAULT_DOOR_WIDTH = OPENING_DEFAULTS.door.width
export const DOOR_WIDTH_STEP = 0.05

/** минимальная ширина проёма по его типу */
export const minOpeningWidth = (kind: OpeningKind = 'door'): number => OPENING_DEFAULTS[kind].minWidth

const floorToStep = (w: number) => Math.floor(w / DOOR_WIDTH_STEP + 1e-6) * DOOR_WIDTH_STEP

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
function overlapsExistingDoor(
  doc: ProjectDoc,
  ref: EdgeRef,
  center: Vec2,
  width: number,
  ignoreDoorId?: string,
): boolean {
  for (const d of doc.doors) {
    if (d.id === ignoreDoorId) continue
    const g = doorGeometry(doc, d)
    if (!g) continue
    const c = sameEdge(d.a, ref) ? g.centerA : sameEdge(d.b, ref) ? g.centerB : null
    if (c && dist(c, center) < (width + d.width) / 2 - 1e-6) return true
  }
  return false
}

export interface DoorPlacement {
  valid: boolean
  reason?: string
  a: EdgeRef & { t: number }
  b: EdgeRef | null
  /** итоговая ширина (с подгонкой под стену) */
  width: number
  /** проём между помещением и холстом — входная дверь, выход на балкон */
  exterior: boolean
  /** превью: проём, если найдено парное ребро, иначе отрезок на основном ребре */
  quad: Vec2[]
  along: Vec2
  center: Vec2
}

export interface PlacementOptions {
  /** не считать эту дверь при проверке пересечений (дверь, которую сейчас двигают) */
  ignoreDoorId?: string
  /** уменьшить ширину до доступной, если стена короче (не меньше minWidth) */
  autoFit?: boolean
  /** минимальная ширина проёма; по умолчанию — двери */
  minWidth?: number
}

/**
 * Поиск места для проёма возле точки p (порт PolygonUtils.TryFindSecondaryEdgeSegment).
 * Ребро a — всегда ребро помещения; ребро b — ребро соседнего помещения или холста
 * (внешняя дверь). Курсор можно подвести и к ребру холста — тогда ищется помещение за стеной.
 */
export function findDoorPlacement(
  doc: ProjectDoc,
  floor: number,
  p: Vec2,
  width: number,
  snapDistance: number,
  opts: PlacementOptions = {},
): DoorPlacement | null {
  const minWidth = opts.minWidth ?? MIN_DOOR_WIDTH
  const all = roomsOnFloor(doc, floor)
  const rooms = all.filter((r) => r.kind === 'room')
  const outline = all.find((r) => r.kind === 'outline')

  // ближайшее ребро — у помещений и у холста
  let best: { room: Room; index: number; dist: number; point: Vec2 } | null = null
  for (const room of all) {
    const n = room.vertices.length
    for (let i = 0; i < n; i++) {
      const hit = closestOnSegment(p, room.vertices[i], room.vertices[(i + 1) % n])
      if (hit.dist <= snapDistance && (!best || hit.dist < best.dist)) best = { room, index: i, ...hit }
    }
  }
  if (!best) return null

  // курсор у ребра холста: дверью считаем ребро помещения за этой стеной
  let a: { room: Room; index: number } | null = best.room.kind === 'room' ? best : null
  if (!a && outline) a = roomEdgeBehindOutline(rooms, outline, best.index, best.point)
  if (!a) return null
  const aRoom = a.room

  const n = aRoom.vertices.length
  const a1 = aRoom.vertices[a.index]
  const a2 = aRoom.vertices[(a.index + 1) % n]
  const la = dist(a1, a2)
  const along = norm(sub(a2, a1))
  // желаемый центр — проекция курсора на ребро a, в метрах от a1
  const sWanted = Math.min(la, Math.max(0, dot(sub(p, a1), along)))
  const aEdge = edgeRefAt(aRoom, a.index)
  const mid = lerp(a1, a2, 0.5)

  const fail = (reason: string): DoorPlacement => {
    const w = Math.min(width, la)
    const s = Math.min(la - w / 2, Math.max(w / 2, sWanted))
    const center = add(a1, mul(along, s))
    const half = mul(along, w / 2)
    return {
      valid: false,
      reason,
      a: { ...aEdge, t: la > 0 ? s / la : 0.5 },
      b: null,
      width: w,
      exterior: false,
      quad: [sub(center, half), add(center, half)],
      along,
      center,
    }
  }

  const normal = outwardNormal(aRoom.vertices, a.index)
  const candidates = [...rooms.filter((r) => r.id !== aRoom.id), ...(outline ? [outline] : [])]
  let found: DoorPlacement | null = null
  // лучший кандидат — тот, где проём встаёт ближе всего к курсору; при равенстве — более тонкая стена.
  // Иначе соседняя комната выше по той же стене «перетягивает» проём к себе.
  let foundShift = Infinity
  let foundGap = Infinity
  let reason = 'За стеной нет помещения или холста'

  for (const other of candidates) {
    const m = other.vertices.length
    for (let j = 0; j < m; j++) {
      const b1 = other.vertices[j]
      const b2 = other.vertices[(j + 1) % m]
      if (Math.abs(cross(along, norm(sub(b2, b1)))) > 0.05) continue
      // ребро b должно лежать снаружи помещения a, не дальше толщины стены
      const offset = dot(sub(b1, mid), normal)
      if (offset <= 1e-6 || offset > MAX_WALL_THICKNESS) continue
      // общий участок рёбер a и b вдоль a
      const s1 = dot(sub(b1, a1), along)
      const s2 = dot(sub(b2, a1), along)
      const lo = Math.max(0, Math.min(s1, s2))
      const hi = Math.min(la, Math.max(s1, s2))
      if (hi - lo <= 1e-6) continue
      let w = width
      if (hi - lo < w - 1e-6) {
        if (!opts.autoFit) {
          reason = 'Стена короче проёма'
          continue
        }
        w = floorToStep(hi - lo)
      }
      if (w < minWidth - 1e-6) {
        reason = `Стена короче ${Math.round(minWidth * 100)} см`
        continue
      }
      const s = Math.min(hi - w / 2, Math.max(lo + w / 2, sWanted))
      const t = s / la
      const g = computeDoorQuad([a1, a2], t, [b1, b2], w, 0)
      if (!g) continue
      const ref = edgeRefAt(other, j)
      if (
        overlapsExistingDoor(doc, aEdge, g.centerA, w, opts.ignoreDoorId) ||
        overlapsExistingDoor(doc, ref, g.centerB, w, opts.ignoreDoorId)
      ) {
        reason = 'На стене уже есть проём'
        continue
      }
      // проём не должен пересекать третье помещение
      const middle = lerp(g.centerA, g.centerB, 0.5)
      if (rooms.some((r) => r.id !== aRoom.id && r.id !== other.id && pointInPolygon(middle, r.vertices))) continue
      const shift = Math.abs(s - sWanted)
      const closer = shift < foundShift - 0.01
      const sameSpot = Math.abs(shift - foundShift) <= 0.01
      if (closer || (sameSpot && offset < foundGap)) {
        foundShift = shift
        foundGap = offset
        found = {
          valid: true,
          a: { ...aEdge, t },
          b: ref,
          width: w,
          exterior: other.kind === 'outline',
          quad: g.quad,
          along,
          center: g.centerA,
        }
      }
    }
  }
  return found ?? fail(reason)
}

/** ребро помещения, параллельное ребру холста и лежащее за ним внутри (на толщину стены) */
function roomEdgeBehindOutline(
  rooms: Room[],
  outline: Room,
  outlineIndex: number,
  point: Vec2,
): { room: Room; index: number } | null {
  const n = outline.vertices.length
  const o1 = outline.vertices[outlineIndex]
  const o2 = outline.vertices[(outlineIndex + 1) % n]
  const dir = norm(sub(o2, o1))
  let best: { room: Room; index: number; gap: number } | null = null
  for (const room of rooms) {
    const m = room.vertices.length
    for (let i = 0; i < m; i++) {
      const r1 = room.vertices[i]
      const r2 = room.vertices[(i + 1) % m]
      if (Math.abs(cross(dir, norm(sub(r2, r1)))) > 0.05) continue
      const hit = closestOnSegment(point, r1, r2)
      // точка у наружной стены должна проецироваться внутрь ребра помещения
      if (hit.t <= 0 || hit.t >= 1) continue
      // и лежать снаружи помещения, на расстоянии не больше толщины стены
      if (dot(sub(point, hit.point), outwardNormal(room.vertices, i)) <= 0) continue
      if (hit.dist > MAX_WALL_THICKNESS) continue
      if (!best || hit.dist < best.gap) best = { room, index: i, gap: hit.dist }
    }
  }
  return best
}

/**
 * Изменение ширины проёма за один край: противоположный край остаётся на месте.
 * Возвращает новые t и ширину или null, если такой проём не помещается.
 */
export function resizeDoorFromEnd(
  doc: ProjectDoc,
  door: Pick<Door, 'a' | 'b' | 'width'>,
  end: -1 | 1,
  cursor: Vec2,
  minWidth = MIN_DOOR_WIDTH,
): { t: number; width: number } | null {
  const ea = edgePoints(doc, door.a)
  const g = doorGeometry(doc, door, 0)
  if (!ea || !g) return null
  const [a1, a2] = ea
  const la = dist(a1, a2)
  const sCenter = dot(sub(g.centerA, a1), g.along)
  const sFixed = sCenter - (end * door.width) / 2
  const sCursor = Math.min(la, Math.max(0, dot(sub(cursor, a1), g.along)))
  const width = Math.max(minWidth, Math.round(Math.abs(sCursor - sFixed) / DOOR_WIDTH_STEP) * DOOR_WIDTH_STEP)
  const s = sFixed + (end * width) / 2
  if (s - width / 2 < -1e-6 || s + width / 2 > la + 1e-6) return null
  const t = s / la
  if (!doorGeometry(doc, { ...door, a: { ...door.a, t }, width }, 0)) return null
  return { t, width }
}

/** проём между помещением и холстом */
export const isExteriorDoor = (doc: ProjectDoc, door: Pick<Door, 'b'>): boolean =>
  findRoom(doc, door.b.roomId)?.kind === 'outline'

/** пересекается ли проём с другими проёмами на тех же стенах */
export function doorOverlapsOthers(doc: ProjectDoc, door: Door): boolean {
  const g = doorGeometry(doc, door, 0)
  if (!g) return true
  return (
    overlapsExistingDoor(doc, door.a, g.centerA, door.width, door.id) ||
    overlapsExistingDoor(doc, door.b, g.centerB, door.width, door.id)
  )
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

export interface Clearance {
  /** край проёма на ребре */
  from: Vec2
  /** ближайший угол стены или край соседнего проёма */
  to: Vec2
  length: number
  /** единичная нормаль от стены в ту сторону, где ставится подпись */
  side: Vec2
}

/** отрезки короче этого не показываем: проём вплотную к углу или соседу */
const MIN_CLEARANCE = 0.005

/**
 * Расстояния от краёв проёма вдоль обоих рёбер (помещения и парного) до угла стены
 * или до соседнего проёма на том же ребре — что ближе.
 */
export function openingClearances(
  doc: ProjectDoc,
  door: Pick<Door, 'a' | 'b' | 'width'>,
  ignoreDoorId?: string,
): Clearance[] {
  const g = doorGeometry(doc, door, 0)
  const roomA = findRoom(doc, door.a.roomId)
  if (!g || !roomA) return []
  // подпись ребра a — внутри помещения a, ребра b — по другую сторону стены
  const sideA = mul(outwardNormal(roomA.vertices, edgeIndex(roomA, door.a.v1, door.a.v2)), -1)
  const out: Clearance[] = []
  for (const [ref, center, side] of [
    [door.a, g.centerA, sideA],
    [door.b, g.centerB, mul(sideA, -1)],
  ] as const) {
    const e = edgePoints(doc, ref)
    if (!e) continue
    const len = dist(e[0], e[1])
    const u = norm(sub(e[1], e[0]))
    const s = dot(sub(center, e[0]), u)
    const lo = s - door.width / 2
    const hi = s + door.width / 2
    // ближайшие препятствия слева и справа от проёма: концы ребра и соседние проёмы
    let left = 0
    let right = len
    for (const d of doc.doors) {
      if (d.id === ignoreDoorId) continue
      const dg = doorGeometry(doc, d, 0)
      if (!dg) continue
      const c = sameEdge(d.a, ref) ? dg.centerA : sameEdge(d.b, ref) ? dg.centerB : null
      if (!c) continue
      const ds = dot(sub(c, e[0]), u)
      if (ds + d.width / 2 <= lo + 1e-6) left = Math.max(left, ds + d.width / 2)
      else if (ds - d.width / 2 >= hi - 1e-6) right = Math.min(right, ds - d.width / 2)
    }
    const at = (t: number) => add(e[0], mul(u, t))
    if (lo - left > MIN_CLEARANCE) out.push({ from: at(lo), to: at(left), length: lo - left, side })
    if (right - hi > MIN_CLEARANCE) out.push({ from: at(hi), to: at(right), length: right - hi, side })
  }
  return out
}
