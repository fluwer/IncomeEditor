import { catalogEntry } from './catalog'
import { area, pointInPolygon } from './geometry/polygon'
import type { Id, Item, Pipe, ProjectDoc, Room, Vec2, WaterKind } from './model'

export const roomsOnFloor = (doc: ProjectDoc, floor: number): Room[] => doc.rooms.filter((r) => r.floor === floor)

export const outlineOf = (doc: ProjectDoc, floor: number): Room | undefined =>
  doc.rooms.find((r) => r.floor === floor && r.kind === 'outline')

export const findRoom = (doc: ProjectDoc, id: Id): Room | undefined => doc.rooms.find((r) => r.id === id)
export const findItem = (doc: ProjectDoc, id: Id): Item | undefined => doc.items.find((i) => i.id === id)
export const findPipe = (doc: ProjectDoc, id: Id): Pipe | undefined => doc.pipes.find((p) => p.id === id)

/** комната под точкой: обычные комнаты приоритетнее холста */
export function roomAt(doc: ProjectDoc, floor: number, p: Vec2): Room | undefined {
  const rooms = roomsOnFloor(doc, floor).filter((r) => pointInPolygon(p, r.vertices))
  return rooms.find((r) => r.kind === 'room') ?? rooms[0]
}

export const roomArea = (room: Room): number => area(room.vertices)

/** суммарная площадь помещений этажа (без холста) */
export const floorArea = (doc: ProjectDoc, floor: number): number =>
  roomsOnFloor(doc, floor)
    .filter((r) => r.kind === 'room')
    .reduce((s, r) => s + roomArea(r), 0)

/** отметка пола этажа, м: сумма высот нижележащих этажей */
export function floorElevation(doc: ProjectDoc, floor: number): number {
  let h = 0
  for (const f of doc.floors) if (f.index < floor) h += f.ceilingHeight
  return h
}

/** абсолютная отметка точки подключения прибора, м */
export const itemElevation = (doc: ProjectDoc, item: Item): number =>
  floorElevation(doc, item.floor) + item.heightCm / 100

export const pipesOfItem = (doc: ProjectDoc, itemId: Id): Pipe[] =>
  doc.pipes.filter((p) => p.from === itemId || p.to === itemId)

/** исходящая труба прибора по типу воды (потребитель → коллектор, коллектор → подключение) */
export const outgoingPipe = (doc: ProjectDoc, itemId: Id, kind: WaterKind): Pipe | undefined =>
  doc.pipes.find((p) => p.from === itemId && p.kind === kind)

export const itemsOfCategory = (doc: ProjectDoc, category: string): Item[] =>
  doc.items.filter((i) => catalogEntry(i.type).category === category)

export const itemsOfType = (doc: ProjectDoc, type: string): Item[] => doc.items.filter((i) => i.type === type)

export function newRoomName(doc: ProjectDoc, floor: number): string {
  const n = roomsOnFloor(doc, floor).filter((r) => r.kind === 'room').length + 1
  return `Помещение ${n}`
}

/** первое свободное на этаже из «base», «base 2», «base 3»… (сама комната не мешает) */
export function uniqueRoomName(doc: ProjectDoc, floor: number, base: string, exceptRoomId?: Id): string {
  const taken = new Set(
    roomsOnFloor(doc, floor)
      .filter((r) => r.kind === 'room' && r.id !== exceptRoomId)
      .map((r) => r.name),
  )
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base} ${n}`)) n++
  return `${base} ${n}`
}
