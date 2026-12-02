import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import * as cmd from './commands'
import { doorGeometry, findDoorPlacement } from './geometry/doors'
import { area, centroid, ensureClockwise, isClockwise, outwardNormal } from './geometry/polygon'
import { alignToPoints, snapToGrid } from './geometry/snap'
import { wallPolygons } from './geometry/walls'
import { createEmptyProject, type Vec2 } from './model'
import { autoRoute, pipeLength } from './pipes/routing'
import { floorArea, outgoingPipe } from './queries'
import { parseProject } from './schema'

const rect = (x: number, y: number, w: number, h: number): Vec2[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
]

/** холст 10×6 и две комнаты 4.9×5.8 со стеной 0.2 м между ними */
function twoRooms() {
  const doc = createEmptyProject('p', 'Тест')
  cmd.createRoom(doc, 1, rect(-0.1, -0.1, 10.2, 6.2))
  const a = cmd.createRoom(doc, 1, rect(0, 0, 4.9, 6))
  const b = cmd.createRoom(doc, 1, rect(5.1, 0, 4.9, 6))
  return { doc, a, b }
}

describe('полигоны', () => {
  it('площадь, центроид и обход', () => {
    const pts = rect(0, 0, 4, 3)
    expect(area(pts)).toBeCloseTo(12)
    expect(centroid(pts)).toEqual({ x: 2, y: 1.5 })
    expect(isClockwise(ensureClockwise([...pts].reverse()))).toBe(true)
  })

  it('внешняя нормаль смотрит наружу', () => {
    const pts = rect(0, 0, 4, 3)
    // верхнее ребро (y = 0) — наружу значит вверх, т.е. -Y
    expect(outwardNormal(pts, 0).y).toBeCloseTo(-1)
    expect(outwardNormal([...pts].reverse(), 2).y).toBeCloseTo(-1)
  })

  it('привязка и выравнивание', () => {
    expect(snapToGrid({ x: 0.123, y: 0.977 }, 0.05)).toEqual({ x: 0.1, y: 1 })
    const r = alignToPoints({ x: 1.02, y: 5 }, [{ x: 1, y: 0 }], 0.05)
    expect(r.point).toEqual({ x: 1, y: 5 })
    expect(r.guideX).toBe(1)
    expect(r.guideY).toBeNull()
  })
})

describe('комнаты', () => {
  it('первый контур этажа — холст, площадь этажа без холста', () => {
    const { doc, a } = twoRooms()
    expect(doc.rooms[0].kind).toBe('outline')
    expect(a.name).toBe('Помещение 1')
    expect(floorArea(doc, 1)).toBeCloseTo(4.9 * 6 * 2)
  })

  it('нельзя удалить комнату с объектами', () => {
    const { doc, a } = twoRooms()
    cmd.placeItem(doc, 'washBasin', 1, { x: 1, y: 1 })
    expect(() => cmd.deleteRoom(doc, a.id)).toThrow(cmd.UserError)
  })

  it('масштабирование этажа', () => {
    const { doc, a } = twoRooms()
    cmd.scaleFloor(doc, 1, { x: 0, y: 0 }, 2, 2)
    expect(area(a.vertices)).toBeCloseTo(4.9 * 6 * 4)
  })

  it('калибровка масштабирует план: по стене (обе оси), затем поправка по Y', () => {
    const doc = createEmptyProject('p', 'Тест')
    doc.floors[3].plan = {
      assetId: 'img',
      widthPx: 1000,
      heightPx: 600,
      metersPerPixel: 0.01,
      scaleY: 1,
      x: 0,
      y: 0,
      rotation: 0,
      opacity: 0.35,
      calibrated: false,
    }
    // стена 8 м по плану, реально 6.4 м
    cmd.scaleFloor(doc, 3, { x: 0, y: 0 }, 0.8, 0.8)
    const plan = doc.floors[3].plan!
    expect(plan.metersPerPixel).toBeCloseTo(0.008)
    expect(plan.scaleY).toBeCloseTo(1)
    // вторая стена 3.2 м по плану, реально 3.6 м
    cmd.scaleFloor(doc, 3, { x: 0, y: 0 }, 1, 1.125)
    expect(plan.metersPerPixel).toBeCloseTo(0.008)
    expect(plan.heightPx * plan.metersPerPixel * plan.scaleY).toBeCloseTo(5.4)
  })
})

describe('проёмы', () => {
  it('находит парное ребро через стену и строит проём', () => {
    const { doc, a, b } = twoRooms()
    const placement = findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!
    expect(placement.valid).toBe(true)
    expect(placement.a.roomId).toBe(a.id)
    expect(placement.b!.roomId).toBe(b.id)
    const door = cmd.addDoor(doc, 1, placement, 0.9)
    const g = doorGeometry(doc, door, 0)!
    expect(g.centerA.x).toBeCloseTo(4.9)
    expect(g.centerB.x).toBeCloseTo(5.1)
  })

  it('смена ширины проёма: допустимая применяется, слишком широкая — отказ', () => {
    const { doc } = twoRooms()
    const door = cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!, 0.9)
    cmd.setDoorWidth(doc, door.id, 1.5)
    expect(doorGeometry(doc, door, 0)!.quad[1].y - doorGeometry(doc, door, 0)!.quad[0].y).toBeCloseTo(1.5)
    // стены по 6 м
    expect(() => cmd.setDoorWidth(doc, door.id, 6.5)).toThrow(cmd.UserError)
    expect(door.width).toBe(1.5)
  })

  it('не ставит проём во внешнюю стену', () => {
    const { doc } = twoRooms()
    const placement = findDoorPlacement(doc, 1, { x: 0.02, y: 3 }, 0.9, 0.3)!
    expect(placement.valid).toBe(false)
  })

  it('удаляет проём, если комнату растащили', () => {
    const { doc, a, b } = twoRooms()
    cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!, 0.9)
    cmd.moveRooms(doc, [b.id], { x: 2, y: 0 })
    expect(cmd.finalizeGeometry(doc, [a.id, b.id])).toBe(1)
    expect(doc.doors).toHaveLength(0)
  })

  it('стены: холст минус комнаты; проём соединяет вырезы', () => {
    const { doc } = twoRooms()
    const before = wallPolygons(doc, 1)
    expect(before).toHaveLength(1)
    expect(before[0]).toHaveLength(3) // контур + две дырки
    cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!, 0.9)
    const after = wallPolygons(doc, 1)
    expect(after[0]).toHaveLength(2) // дырки слились через проём
  })
})

describe('трубы', () => {
  it('L-маршрут', () => {
    expect(autoRoute({ x: 0, y: 0 }, { x: 4, y: 1 })).toEqual([{ x: 4, y: 0 }])
    expect(autoRoute({ x: 0, y: 0 }, { x: 1, y: 4 })).toEqual([{ x: 0, y: 4 }])
    expect(autoRoute({ x: 0, y: 0 }, { x: 0, y: 4 })).toEqual([])
  })

  it('подключение и метраж; трасса следует за прибором', () => {
    const { doc } = twoRooms()
    const sink = cmd.placeItem(doc, 'washBasin', 1, { x: 1, y: 1 })
    const coll = cmd.placeItem(doc, 'collector', 1, { x: 4, y: 3 })
    expect(coll.name).toBe('Коллектор (Помещение 1)')
    const pipe = cmd.connect(doc, sink.id, 'cold', coll.id)!
    expect(pipeLength(doc, pipe).total).toBeCloseTo(3 + 2)
    cmd.moveItem(doc, sink.id, { x: 1, y: 2 })
    expect(pipeLength(doc, pipe).total).toBeCloseTo(3 + 1)
    // переподключение заменяет трубу
    cmd.connect(doc, sink.id, 'cold', null)
    expect(outgoingPipe(doc, sink.id, 'cold')).toBeUndefined()
  })

  it('межэтажная труба учитывает высоты этажей', () => {
    const { doc } = twoRooms()
    cmd.createRoom(doc, 2, rect(0, 0, 5, 5))
    const coll = cmd.placeItem(doc, 'collector', 1, { x: 1, y: 1 })
    const sink = cmd.placeItem(doc, 'washBasin', 2, { x: 1, y: 1 })
    const pipe = cmd.connect(doc, sink.id, 'cold', coll.id)!
    // 2.5 м этажа, оба на высоте 90 см
    expect(pipeLength(doc, pipe).vertical).toBeCloseTo(2.5)
  })

  it('«общий маршрут» правит все трубы прибора', () => {
    const { doc } = twoRooms()
    const sink = cmd.placeItem(doc, 'washBasin', 1, { x: 1, y: 1 })
    const coll = cmd.placeItem(doc, 'collector', 1, { x: 4, y: 3 })
    sink.sharedRoute = true
    const cold = cmd.connect(doc, sink.id, 'cold', coll.id)!
    const hot = cmd.connect(doc, sink.id, 'hot', coll.id)!
    cmd.movePipePoint(doc, cold.id, 0, { x: 3, y: 1 })
    expect(hot.points[0]).toEqual({ x: 3, y: 1 })
  })
})

describe('реактивный документ (как в приложении)', () => {
  // в приложении документ обёрнут в прокси Vue — команды не должны на этом ломаться
  it('«общий маршрут» копирует трассу из реактивного документа', () => {
    const { doc: plain } = twoRooms()
    const doc = reactive(plain)
    const sink = cmd.placeItem(doc, 'washBasin', 1, { x: 1, y: 1 })
    const coll = cmd.placeItem(doc, 'collector', 1, { x: 4, y: 3 })
    doc.items.find((i) => i.id === sink.id)!.sharedRoute = true
    const cold = cmd.connect(doc, sink.id, 'cold', coll.id)!
    cmd.movePipePoint(doc, cold.id, 0, { x: 3, y: 1 })
    const hot = cmd.connect(doc, sink.id, 'hot', coll.id)!
    expect(hot.points).toEqual([{ x: 3, y: 1 }])
    expect(hot.auto).toBe(false)
  })

  it('вставка холста из реактивного буфера', () => {
    const { doc } = twoRooms()
    const clipboard = reactive(JSON.parse(JSON.stringify(doc.rooms[0])))
    const pasted = cmd.pasteOutline(reactive(doc), 2, clipboard)
    expect(pasted.floor).toBe(2)
    expect(pasted.vertices).toHaveLength(4)
  })
})

describe('сериализация', () => {
  it('round-trip через схему', () => {
    const { doc } = twoRooms()
    cmd.placeItem(doc, 'bath', 1, { x: 2, y: 2 })
    expect(parseProject(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
  })
})
