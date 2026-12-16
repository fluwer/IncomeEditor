// Мутации документа. Вызываются из стора внутри транзакции истории.
// Отказ из-за действия пользователя — UserError, стор показывает его уведомлением.

import { catalogEntry, defaultSize, RECIRC_DIAMETER, type ItemSize } from './catalog'
import {
  doorGeometry,
  doorOverlapsOthers,
  doorsOfRoom,
  doorsOnEdge,
  edgeRefAt,
  minOpeningWidth,
  OPENING_DEFAULTS,
  removeBrokenDoors,
  type DoorPlacement,
} from './geometry/doors'
import { openingHeightsError } from './geometry/openings'
import { ensureClockwise, area } from './geometry/polygon'
import { wallGroupAt } from './geometry/wallSegments'
import { newId } from './ids'
import {
  WATER_KINDS,
  type Door,
  type Id,
  type Item,
  type OpeningKind,
  type Pipe,
  type PlanImage,
  type ProjectDoc,
  type Room,
  type Vec2,
  type WaterKind,
} from './model'
import { materialFits } from './materials'
import { autoRoute } from './pipes/routing'
import {
  findItem,
  findPipe,
  findRoom,
  newRoomName,
  outgoingPipe,
  outlineOf,
  pipesOfItem,
  roomAt,
  roomsOnFloor,
  uniqueRoomName,
} from './queries'
import { edgeKey, pruneRoomMaterials, setWallMaterialKey, wallMaterialOf } from './roomMaterials'

export class UserError extends Error {}

const fail = (message: string): never => {
  throw new UserError(message)
}

/**
 * Глубокая копия данных документа. structuredClone не подходит: в приложении документ
 * обёрнут реактивными прокси Vue, а их structuredClone клонировать не умеет.
 */
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

// Цвет помещения — данные документа (экспорт, 3D), поэтому HEX, а не токен.
// Палитра по умолчанию — тёмные значения --contour-group-1..5 из style.css CRM.
export const ROOM_COLORS = ['#60a5fa', '#2dd4bf', '#a78bfa', '#f472b6', '#a3e635']
/** zinc-500, как --plan-outline */
export const OUTLINE_COLOR = '#71717a'
export const MIN_ROOM_AREA = 0.05

// ─── Комнаты ───────────────────────────────────────────────────────────────

export function createRoom(doc: ProjectDoc, floor: number, points: Vec2[]): Room {
  if (points.length < 3) fail('Для контура нужно минимум 3 точки')
  if (area(points) < MIN_ROOM_AREA) fail('Слишком маленький контур')
  const isOutline = !outlineOf(doc, floor)
  const vertices = ensureClockwise(points.map((p) => ({ id: newId(), x: p.x, y: p.y })))
  const room: Room = {
    id: newId(),
    floor,
    kind: isOutline ? 'outline' : 'room',
    name: isOutline ? `Холст этажа ${floor}` : newRoomName(doc, floor),
    color: isOutline ? OUTLINE_COLOR : ROOM_COLORS[roomsOnFloor(doc, floor).length % ROOM_COLORS.length],
    vertices,
  }
  doc.rooms.push(room)
  return room
}

export function deleteRoom(doc: ProjectDoc, roomId: Id): void {
  const room = findRoom(doc, roomId) ?? fail('Помещение не найдено')
  if (doc.items.some((i) => i.roomId === roomId)) fail('Нельзя удалить помещение, в котором есть объекты')
  if (room.kind === 'outline' && roomsOnFloor(doc, room.floor).length > 1)
    fail('Нельзя удалить холст, пока на этаже есть помещения')
  doc.doors = doc.doors.filter((d) => d.a.roomId !== roomId && d.b.roomId !== roomId)
  doc.rooms = doc.rooms.filter((r) => r.id !== roomId)
}

export function renameRoom(doc: ProjectDoc, roomId: Id, name: string): void {
  const room = findRoom(doc, roomId) ?? fail('Помещение не найдено')
  const trimmed = name.trim()
  if (!trimmed) fail('Имя помещения не может быть пустым')
  room.name = trimmed
  // коллекторы называются по комнате
  for (const item of doc.items) {
    if (item.roomId === roomId && item.type === 'collector' && item.name.startsWith('Коллектор (')) {
      item.name = collectorName(trimmed)
    }
  }
}

/** имя из списка помещений; если на этаже такое уже есть — с номером: «Спальня 2» */
export function nameRoom(doc: ProjectDoc, roomId: Id, base: string): void {
  const room = findRoom(doc, roomId) ?? fail('Помещение не найдено')
  const trimmed = base.trim()
  if (!trimmed) fail('Имя помещения не может быть пустым')
  renameRoom(doc, roomId, uniqueRoomName(doc, room.floor, trimmed, roomId))
}

const collectorName = (roomName: string): string => `Коллектор (${roomName})`

export function moveRooms(doc: ProjectDoc, roomIds: Id[], delta: Vec2): void {
  const ids = new Set(roomIds)
  for (const room of doc.rooms) {
    if (!ids.has(room.id)) continue
    for (const v of room.vertices) {
      v.x += delta.x
      v.y += delta.y
    }
  }
  const movedItems = doc.items.filter((i) => ids.has(i.roomId))
  for (const item of movedItems) {
    item.x += delta.x
    item.y += delta.y
  }
  rerouteAutoPipes(
    doc,
    movedItems.map((i) => i.id),
  )
}

export function setVertex(doc: ProjectDoc, roomId: Id, vertexId: Id, p: Vec2): void {
  const room = findRoom(doc, roomId) ?? fail('Помещение не найдено')
  const v = room.vertices.find((x) => x.id === vertexId) ?? fail('Вершина не найдена')
  v.x = p.x
  v.y = p.y
}

export function insertVertex(doc: ProjectDoc, roomId: Id, edgeIndex: number, p: Vec2): Id {
  const room = findRoom(doc, roomId) ?? fail('Помещение не найдено')
  if (doorsOnEdge(doc, edgeRefAt(room, edgeIndex)).length) fail('Нельзя добавить точку на стену с проёмом')
  const id = newId()
  const n = room.vertices.length
  const v1 = room.vertices[edgeIndex].id
  const v2 = room.vertices[(edgeIndex + 1) % n].id
  // обе половины разбитой стены остаются из того же материала
  const material = wallMaterialOf(room, v1, v2) ?? null
  setWallMaterialKey(room, v1, v2, null)
  setWallMaterialKey(room, v1, id, material)
  setWallMaterialKey(room, id, v2, material)
  room.vertices.splice(edgeIndex + 1, 0, { id, x: p.x, y: p.y })
  return id
}

export function removeVertex(doc: ProjectDoc, roomId: Id, vertexId: Id): void {
  const room = findRoom(doc, roomId) ?? fail('Помещение не найдено')
  if (room.vertices.length <= 3) fail('У помещения должно остаться минимум 3 точки')
  const usedByDoor = doc.doors.some((d) =>
    [d.a, d.b].some((e) => e.roomId === roomId && (e.v1 === vertexId || e.v2 === vertexId)),
  )
  if (usedByDoor) fail('Точка принадлежит стене с проёмом')
  const n = room.vertices.length
  const i = room.vertices.findIndex((v) => v.id === vertexId)
  if (i >= 0) {
    // склеенная стена берёт материал первой из двух
    const prev = room.vertices[(i + n - 1) % n].id
    const next = room.vertices[(i + 1) % n].id
    const material = wallMaterialOf(room, prev, vertexId) ?? wallMaterialOf(room, vertexId, next) ?? null
    setWallMaterialKey(room, prev, vertexId, null)
    setWallMaterialKey(room, vertexId, next, null)
    setWallMaterialKey(room, prev, next, material)
  }
  room.vertices = room.vertices.filter((v) => v.id !== vertexId)
}

/** после изменения геометрии: нормализуем обход и убираем сломанные проёмы */
export function finalizeGeometry(doc: ProjectDoc, roomIds: Id[]): number {
  for (const id of roomIds) {
    const room = findRoom(doc, id)
    if (!room) continue
    room.vertices = ensureClockwise(room.vertices)
    pruneRoomMaterials(room)
  }
  return removeBrokenDoors(doc)
}

// ─── Материалы ─────────────────────────────────────────────────────────────

/** допуск кисти: клик чуть мимо полосы стены (в углу, у проёма) всё равно попадает в стену, м */
export const WALL_PICK_TOLERANCE = 0.05

/** Кисть по стене: материал получает вся стена под точкой, с обеих сторон. null — снять материал */
export function paintWall(
  doc: ProjectDoc,
  floor: number,
  p: Vec2,
  material: string | null,
  tolerance = WALL_PICK_TOLERANCE,
): void {
  if (material !== null && !materialFits(material, 'wall')) fail('Этот материал не для стен')
  const group = wallGroupAt(doc, floor, p, tolerance) ?? fail('Здесь нет стены')
  if (!group.edges.length) fail('Угол окрашивается по соседним стенам')
  for (const e of group.edges) {
    const room = findRoom(doc, e.roomId)
    if (room) setWallMaterialKey(room, e.v1, e.v2, material)
  }
}

/** null — снять материал */
export function setFloorMaterial(doc: ProjectDoc, roomId: Id, material: string | null): void {
  const room = findRoom(doc, roomId) ?? fail('Помещение не найдено')
  if (room.kind !== 'room') fail('Пол задаётся у помещения, а не у холста')
  if (material === null) {
    delete room.floorMaterial
    return
  }
  if (!materialFits(material, 'floor')) fail('Этот материал не для пола')
  room.floorMaterial = material
}

/** Холст можно скопировать на другой этаж */
export function pasteOutline(doc: ProjectDoc, floor: number, source: Room): Room {
  if (outlineOf(doc, floor)) fail('На этаже уже есть холст')
  const ids = new Map(source.vertices.map((v) => [v.id, newId()]))
  const room: Room = {
    ...clone(source),
    id: newId(),
    floor,
    kind: 'outline',
    name: `Холст этажа ${floor}`,
    vertices: source.vertices.map((v) => ({ id: ids.get(v.id)!, x: v.x, y: v.y })),
  }
  // материалы фасада переезжают на рёбра копии
  if (source.wallMaterials) {
    room.wallMaterials = {}
    const n = source.vertices.length
    for (let i = 0; i < n; i++) {
      const a = source.vertices[i].id
      const b = source.vertices[(i + 1) % n].id
      const material = source.wallMaterials[edgeKey(a, b)]
      if (material) room.wallMaterials[edgeKey(ids.get(a)!, ids.get(b)!)] = material
    }
    pruneRoomMaterials(room)
  }
  doc.rooms.push(room)
  return room
}

/**
 * Картинку плана можно скопировать на другой этаж: та же картинка (assetId), положение,
 * поворот и калибровка. Картинка общая — удаление плана с одного этажа её у другого не забирает.
 */
export function pasteFloorPlan(doc: ProjectDoc, floor: number, source: PlanImage): void {
  const f = doc.floors[floor] ?? fail('Этаж не найден')
  if (f.plan) fail('На этаже уже есть план — удалите его, чтобы вставить другой')
  f.plan = clone(source)
}

// ─── Масштаб ───────────────────────────────────────────────────────────────

/**
 * Масштабирует всю геометрию этажа и план относительно точки origin.
 * Используется для калибровки: по длине стены (обе оси) или по второй стене (только Y).
 */
export function scaleFloor(doc: ProjectDoc, floor: number, origin: Vec2, fx: number, fy: number): void {
  const s = (p: Vec2) => {
    p.x = origin.x + (p.x - origin.x) * fx
    p.y = origin.y + (p.y - origin.y) * fy
  }
  for (const room of roomsOnFloor(doc, floor)) room.vertices.forEach(s)
  for (const item of doc.items) if (item.floor === floor) s(item)
  for (const pipe of doc.pipes) {
    const from = findItem(doc, pipe.from)
    if (from?.floor === floor) pipe.points.forEach(s)
  }
  const plan = doc.floors[floor].plan
  if (plan) {
    s(plan)
    plan.metersPerPixel *= fx
    plan.scaleY *= fy / fx
  }
}

// ─── Проёмы ────────────────────────────────────────────────────────────────

/**
 * Проём (дверь или окно). Ширина берётся из размещения — findDoorPlacement уже подогнал её под стену;
 * высота и низ — по умолчанию для типа.
 */
export function addDoor(doc: ProjectDoc, floor: number, placement: DoorPlacement, kind: OpeningKind = 'door'): Door {
  if (!placement.valid || !placement.b) fail(placement.reason ?? 'Здесь нельзя поставить проём')
  if (placement.width < minOpeningWidth(kind) - 1e-6) fail(minWidthMessage(kind))
  const defaults = OPENING_DEFAULTS[kind]
  const ceiling = doc.floors[floor]?.ceilingHeight ?? 2.5
  const height = Math.min(defaults.height, ceiling - defaults.sill)
  const door: Door = {
    id: newId(),
    floor,
    kind,
    width: placement.width,
    height,
    sill: defaults.sill,
    a: { ...placement.a },
    b: { ...placement.b! },
  }
  doc.doors.push(door)
  return door
}

export function deleteDoor(doc: ProjectDoc, doorId: Id): void {
  doc.doors = doc.doors.filter((d) => d.id !== doorId)
}

const minWidthMessage = (kind: OpeningKind) =>
  `${kind === 'window' ? 'Окно' : 'Проём'} не может быть уже ${Math.round(minOpeningWidth(kind) * 100)} см`

export function setDoorWidth(doc: ProjectDoc, doorId: Id, width: number): void {
  updateDoor(doc, doorId, { width })
}

/**
 * Сдвиг проёма (в том числе на другую стену) и изменение ширины.
 * Новое положение проверяется целиком: геометрия, минимальная ширина, пересечения с другими проёмами.
 */
export function updateDoor(
  doc: ProjectDoc,
  doorId: Id,
  patch: Partial<Pick<Door, 'a' | 'b' | 'width'>>,
): void {
  const door = doc.doors.find((d) => d.id === doorId) ?? fail('Проём не найден')
  const next: Door = { ...door, ...patch, a: { ...(patch.a ?? door.a) }, b: { ...(patch.b ?? door.b) } }
  if (next.width < minOpeningWidth(next.kind) - 1e-6) fail(minWidthMessage(next.kind))
  if (!doorGeometry(doc, next)) fail('Проём такой ширины не помещается в стену')
  if (doorOverlapsOthers(doc, next)) fail('Проём пересекается с другим проёмом')
  Object.assign(door, next)
}

/** Высота проёма и низ от пола (подоконник окна); проём не может уйти выше потолка */
export function setOpeningHeights(doc: ProjectDoc, doorId: Id, patch: { height?: number; sill?: number }): void {
  const door = doc.doors.find((d) => d.id === doorId) ?? fail('Проём не найден')
  const height = patch.height ?? door.height
  const sill = patch.sill ?? door.sill
  const error = openingHeightsError(sill, height, doc.floors[door.floor]?.ceilingHeight ?? Infinity)
  if (error) fail(error)
  door.height = height
  door.sill = sill
}

export { doorsOfRoom }

// ─── Приборы ───────────────────────────────────────────────────────────────

export function placeItem(doc: ProjectDoc, type: string, floor: number, p: Vec2, rotation = 0): Item {
  const entry = catalogEntry(type)
  const room = roomAt(doc, floor, p) ?? fail('Объект нужно поставить внутрь помещения')
  const sameType = doc.items.filter((i) => i.type === type).length
  const item: Item = {
    id: newId(),
    floor,
    roomId: room.id,
    type,
    name: type === 'collector' ? collectorName(room.name) : `${entry.name} ${sameType + 1}`,
    x: p.x,
    y: p.y,
    rotation,
    ...defaultSize(type),
    heightCm: entry.heightCm,
    builtIn: false,
    installation: false,
    sharedRoute: false,
    diameters: { ...entry.defaultDiameters },
  }
  doc.items.push(item)
  return item
}

export function moveItem(doc: ProjectDoc, itemId: Id, p: Vec2): void {
  const item = findItem(doc, itemId) ?? fail('Объект не найден')
  item.x = p.x
  item.y = p.y
  const room = roomAt(doc, item.floor, p)
  if (room) item.roomId = room.id
  rerouteAutoPipes(doc, [itemId])
}

/** пределы габарита прибора, м */
const ITEM_SIDE_MIN = 0.02
const ITEM_SIDE_MAX = 4
const ITEM_ELEVATION_MAX = 3

/** габарит прибора (любые из Ш, Г, В и низа от пола), м */
export function setItemSize(doc: ProjectDoc, itemId: Id, patch: Partial<ItemSize>): void {
  const item = findItem(doc, itemId) ?? fail('Объект не найден')
  for (const key of ['width', 'depth', 'height'] as const) {
    const v = patch[key]
    if (v === undefined) continue
    if (!(v >= ITEM_SIDE_MIN - 1e-9 && v <= ITEM_SIDE_MAX + 1e-9))
      fail(`Размер прибора — от ${ITEM_SIDE_MIN * 100} до ${ITEM_SIDE_MAX * 100} см`)
    item[key] = v
  }
  if (patch.elevation !== undefined) {
    const v = patch.elevation
    if (!(v >= 0 && v <= ITEM_ELEVATION_MAX + 1e-9)) fail(`Низ прибора — от 0 до ${ITEM_ELEVATION_MAX * 100} см от пола`)
    item.elevation = v
  }
}

/** вернуть стандартный габарит типа прибора */
export function resetItemSize(doc: ProjectDoc, itemId: Id): void {
  const item = findItem(doc, itemId) ?? fail('Объект не найден')
  Object.assign(item, defaultSize(item.type))
}

/** поворот прибора на любой угол: приводится к 0…360, с точностью 0.1° */
export function setItemRotation(doc: ProjectDoc, itemId: Id, deg: number): void {
  const item = findItem(doc, itemId) ?? fail('Объект не найден')
  const r = Math.round(((((deg % 360) + 360) % 360) * 10)) / 10
  item.rotation = r >= 360 ? 0 : r
}

export function rotateItem(doc: ProjectDoc, itemId: Id, deg: number): void {
  const item = findItem(doc, itemId) ?? fail('Объект не найден')
  setItemRotation(doc, itemId, item.rotation + deg)
}

export function deleteItem(doc: ProjectDoc, itemId: Id): void {
  doc.pipes = doc.pipes.filter((p) => p.from !== itemId && p.to !== itemId)
  doc.items = doc.items.filter((i) => i.id !== itemId)
}

export function setItemDiameter(doc: ProjectDoc, itemId: Id, kind: WaterKind, diameter: number): void {
  const item = findItem(doc, itemId) ?? fail('Объект не найден')
  item.diameters[kind] = kind === 'recirc' ? RECIRC_DIAMETER : diameter
}

// ─── Трубы ─────────────────────────────────────────────────────────────────

function routeFor(doc: ProjectDoc, from: Item, to: Item): Vec2[] {
  return doc.settings.autoRoute ? autoRoute(from, to) : []
}

/**
 * Подключение: потребитель → коллектор или коллектор → точка подключения.
 * toId = null — отключить.
 */
export function connect(doc: ProjectDoc, fromId: Id, kind: WaterKind, toId: Id | null): Pipe | null {
  const from = findItem(doc, fromId) ?? fail('Объект не найден')
  doc.pipes = doc.pipes.filter((p) => !(p.from === fromId && p.kind === kind))
  if (!toId) return null
  const to = findItem(doc, toId) ?? fail('Объект не найден')

  // «общий маршрут»: новая труба повторяет трассу уже проложенной трубы прибора
  const sibling = from.sharedRoute ? doc.pipes.find((p) => p.from === fromId && !p.auto) : undefined
  const pipe: Pipe = {
    id: newId(),
    from: fromId,
    to: toId,
    kind,
    points: sibling ? clone(sibling.points) : routeFor(doc, from, to),
    riserAtSource: doc.settings.riserAtSource,
    auto: !sibling,
  }
  doc.pipes.push(pipe)
  // при общем маршруте новая труба идёт той же трассой, что и остальные трубы прибора
  if (from.sharedRoute) {
    const leader = sharedRouteLeader(doc, fromId)
    if (leader) syncSharedRoute(doc, leader)
  }
  return pipe
}

export function rerouteAutoPipes(doc: ProjectDoc, itemIds: Id[]): void {
  const ids = new Set(itemIds)
  const shared = new Set<Id>()
  for (const pipe of doc.pipes) {
    if (!pipe.auto || !(ids.has(pipe.from) || ids.has(pipe.to))) continue
    const from = findItem(doc, pipe.from)
    const to = findItem(doc, pipe.to)
    if (from && to) pipe.points = routeFor(doc, from, to)
    if (from?.sharedRoute) shared.add(from.id)
  }
  // общий маршрут: после пересчёта трассы прибора снова одинаковые
  for (const id of shared) {
    const leader = sharedRouteLeader(doc, id)
    if (leader) syncSharedRoute(doc, leader)
  }
}

// ─── Общий маршрут ─────────────────────────────────────────────────────────
// Трубы потребителя с «общим маршрутом» идут одной трассой: правится одна труба,
// затем её трасса целиком копируется в остальные (а не точка с тем же номером —
// у разошедшихся трасс номера не совпадают).

/** скопировать трассу трубы во все трубы её прибора, если у него общий маршрут */
function syncSharedRoute(doc: ProjectDoc, pipe: Pipe): void {
  const from = findItem(doc, pipe.from)
  if (!from?.sharedRoute) return
  for (const other of doc.pipes) {
    if (other === pipe || other.from !== pipe.from) continue
    other.points = clone(pipe.points)
    other.auto = pipe.auto
  }
}

/** ведущая труба общего маршрута: первая ручная по порядку воды, иначе первая */
function sharedRouteLeader(doc: ProjectDoc, itemId: Id): Pipe | undefined {
  const order = (p: Pipe) => WATER_KINDS.indexOf(p.kind)
  const own = doc.pipes.filter((p) => p.from === itemId).sort((a, b) => order(a) - order(b))
  return own.find((p) => !p.auto) ?? own[0]
}

/** включить или выключить общий маршрут; при включении трассы выравниваются по ведущей трубе */
export function setSharedRoute(doc: ProjectDoc, itemId: Id, on: boolean): void {
  const item = findItem(doc, itemId) ?? fail('Объект не найден')
  item.sharedRoute = on
  if (!on) return
  const leader = sharedRouteLeader(doc, itemId)
  if (leader) syncSharedRoute(doc, leader)
}

export function insertPipePoint(doc: ProjectDoc, pipeId: Id, index: number, p: Vec2): void {
  const pipe = findPipe(doc, pipeId) ?? fail('Труба не найдена')
  pipe.points.splice(index, 0, { x: p.x, y: p.y })
  pipe.auto = false
  syncSharedRoute(doc, pipe)
}

export function movePipePoint(doc: ProjectDoc, pipeId: Id, index: number, p: Vec2): void {
  const pipe = findPipe(doc, pipeId) ?? fail('Труба не найдена')
  if (!pipe.points[index]) return
  pipe.points[index] = { x: p.x, y: p.y }
  pipe.auto = false
  syncSharedRoute(doc, pipe)
}

export function removePipePoint(doc: ProjectDoc, pipeId: Id, index: number): void {
  const pipe = findPipe(doc, pipeId) ?? fail('Труба не найдена')
  if (!pipe.points[index]) return
  pipe.points.splice(index, 1)
  pipe.auto = false
  syncSharedRoute(doc, pipe)
}

/** Сбросить трассы труб прибора к автоматическим */
export function resetPipeRoutes(doc: ProjectDoc, itemId: Id): void {
  for (const pipe of pipesOfItem(doc, itemId)) pipe.auto = true
  rerouteAutoPipes(doc, [itemId])
}

/** Переключить, где у межэтажных труб прибора находится стояк */
export function flipRiser(doc: ProjectDoc, itemId: Id): void {
  const pipes = pipesOfItem(doc, itemId).filter((p) => {
    const a = findItem(doc, p.from)
    const b = findItem(doc, p.to)
    return a && b && a.floor !== b.floor
  })
  if (!pipes.length) fail('У объекта нет межэтажных труб')
  for (const p of pipes) p.riserAtSource = !p.riserAtSource
}

export { outgoingPipe }
