import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import * as cmd from './commands'
import {
  doorGeometry,
  findDoorPlacement,
  isExteriorDoor,
  OPENING_DEFAULTS,
  openingClearances,
  resizeDoorFromEnd,
} from './geometry/doors'
import { openingBands } from './geometry/openings'
import { offsetPolyline } from './geometry/polyline'
import { area, centroid, ensureClockwise, isClockwise, outwardNormal, pointInPolygon } from './geometry/polygon'
import { alignToPoints, snapToGrid } from './geometry/snap'
import { closestOnSegment, cross, dot, sub } from './geometry/vec'
import { cutawayWalls } from './geometry/cutaway'
import { wallLines, type WallLine } from './geometry/wallLines'
import { densifyRings, wallPolygons } from './geometry/walls'
import {
  edgeMaterials,
  massMaterial,
  pieceMaterialAt,
  wallMasses,
  wallPieces,
  wallSegments,
  wallEdgeKey,
  wallSideAt,
} from './geometry/wallSegments'
import { edgeKey, wallMaterialOf } from './roomMaterials'
import { createEmptyProject, type EdgeRef, type Room, type Vec2 } from './model'
import { autoRoute, pipeLength } from './pipes/routing'
import { floorArea, outgoingPipe } from './queries'
import { parseProject } from './schema'
import { newId } from './ids'
import { itemClearances } from './geometry/itemClearances'
import { rayHit } from './geometry/polygon'
import { defaultSize } from './catalog'
import { DEFAULT_ROOM_NAMES, normalizeRoomNames, roomNameBase } from './roomNames'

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

  it('имя из списка: повтор на этаже получает номер, на другом этаже — нет', () => {
    const { doc, a, b } = twoRooms()
    cmd.nameRoom(doc, a.id, 'Спальня')
    expect(a.name).toBe('Спальня')
    // повторный выбор своего же имени номер не добавляет
    cmd.nameRoom(doc, a.id, 'Спальня')
    expect(a.name).toBe('Спальня')
    cmd.nameRoom(doc, b.id, ' Спальня ')
    expect(b.name).toBe('Спальня 2')
    cmd.createRoom(doc, 2, rect(0, 0, 10, 6))
    const c = cmd.createRoom(doc, 2, rect(0, 0, 4, 4))
    cmd.nameRoom(doc, c.id, 'Спальня')
    expect(c.name).toBe('Спальня')
    expect(() => cmd.nameRoom(doc, a.id, '  ')).toThrow(cmd.UserError)
  })

  it('имя из списка переименовывает коллектор комнаты', () => {
    const { doc, a } = twoRooms()
    const coll = cmd.placeItem(doc, 'collector', 1, { x: 1, y: 1 })
    cmd.nameRoom(doc, a.id, 'Котельная')
    expect(coll.name).toBe('Коллектор (Котельная)')
  })

  it('список названий помещений: чистка и имя без номера', () => {
    expect(normalizeRoomNames([' Кухня ', '', 'кухня', 3, 'Холл'])).toEqual(['Кухня', 'Холл'])
    expect(normalizeRoomNames('Кухня')).toEqual([])
    expect(normalizeRoomNames([...DEFAULT_ROOM_NAMES])).toEqual(DEFAULT_ROOM_NAMES)
    expect(roomNameBase('Спальня 2')).toBe('Спальня')
    expect(roomNameBase('Спальня')).toBe('Спальня')
    expect(roomNameBase('12')).toBe('12')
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
      name: 'План',
      visible: true,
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

  it('картинка плана копируется на другой этаж с калибровкой, копия независима', () => {
    const doc = createEmptyProject('p', 'Тест')
    doc.floors[1].plan = {
      assetId: 'img',
      name: 'План',
      visible: true,
      widthPx: 1000,
      heightPx: 600,
      metersPerPixel: 0.008,
      scaleY: 1.1,
      x: 2,
      y: -1,
      rotation: 15,
      opacity: 0.35,
      calibrated: true,
    }
    const source = doc.floors[1].plan
    cmd.pasteFloorPlan(doc, 2, source)
    const copy = doc.floors[2].plan!
    expect(copy).toEqual(source)
    copy.opacity = 0.8
    copy.x = 5
    expect(source.opacity).toBe(0.35)
    expect(source.x).toBe(2)
    // на этаж с планом не вставляется
    expect(() => cmd.pasteFloorPlan(doc, 1, copy)).toThrow()
  })
})

describe('проёмы', () => {
  it('находит парное ребро через стену и строит проём', () => {
    const { doc, a, b } = twoRooms()
    const placement = findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!
    expect(placement.valid).toBe(true)
    expect(placement.a.roomId).toBe(a.id)
    expect(placement.b!.roomId).toBe(b.id)
    const door = cmd.addDoor(doc, 1, placement)
    const g = doorGeometry(doc, door, 0)!
    expect(g.centerA.x).toBeCloseTo(4.9)
    expect(g.centerB.x).toBeCloseTo(5.1)
  })

  it('смена ширины проёма: допустимая применяется, слишком широкая — отказ', () => {
    const { doc } = twoRooms()
    const door = cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!)
    cmd.setDoorWidth(doc, door.id, 1.5)
    expect(doorGeometry(doc, door, 0)!.quad[1].y - doorGeometry(doc, door, 0)!.quad[0].y).toBeCloseTo(1.5)
    // стены по 6 м
    expect(() => cmd.setDoorWidth(doc, door.id, 6.5)).toThrow(cmd.UserError)
    expect(door.width).toBe(1.5)
  })

  it('внешняя дверь: помещение ↔ холст, курсор у любой из двух стен', () => {
    const { doc, a } = twoRooms()
    const outline = doc.rooms[0]
    // у стены помещения (x = 0) и у стены холста (x = −0.1) — один и тот же проём
    for (const p of [{ x: 0.02, y: 3 }, { x: -0.08, y: 3 }]) {
      const pl = findDoorPlacement(doc, 1, p, 0.9, 0.3)!
      expect(pl.valid).toBe(true)
      expect(pl.exterior).toBe(true)
      expect(pl.a.roomId).toBe(a.id)
      expect(pl.b!.roomId).toBe(outline.id)
    }
    const door = cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 0.02, y: 3 }, 0.9, 0.3)!)
    expect(isExteriorDoor(doc, door)).toBe(true)
  })

  it('внешняя дверь прорезает наружную стену: дырка помещения сливается с внешним контуром', () => {
    const { doc } = twoRooms()
    expect(wallPolygons(doc, 1)[0]).toHaveLength(3)
    cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 0.02, y: 3 }, 0.9, 0.3)!)
    const walls = wallPolygons(doc, 1)
    // осталась одна дырка — второе помещение
    expect(walls.reduce((s, poly) => s + poly.length - 1, 0)).toBe(1)
  })

  it('у стены с двумя соседями проём встаёт напротив курсора, а не у ближайшего соседа', () => {
    // кухня; справа сверху — комната через тонкую стену, справа снизу — наружная стена холста
    const doc = createEmptyProject('p', 'Тест')
    const outline = cmd.createRoom(doc, 1, [
      { x: -0.2, y: -0.2 },
      { x: 6, y: -0.2 },
      { x: 6, y: 2.25 },
      { x: 3.2, y: 2.25 },
      { x: 3.2, y: 5.9 },
      { x: 3.4, y: 7.1 },
      { x: -0.2, y: 7.1 },
    ])
    const kitchen = cmd.createRoom(doc, 1, rect(0, 0, 3, 6))
    const neighbour = cmd.createRoom(doc, 1, rect(3.1, 0, 2.7, 1.7))
    const low = findDoorPlacement(doc, 1, { x: 3.02, y: 4.5 }, 0.9, 0.3, { autoFit: true })!
    expect(low.valid).toBe(true)
    expect(low.a.roomId).toBe(kitchen.id)
    expect(low.b!.roomId).toBe(outline.id)
    expect(low.center.y).toBeCloseTo(4.5)
    const high = findDoorPlacement(doc, 1, { x: 3.02, y: 0.8 }, 0.9, 0.3, { autoFit: true })!
    expect(high.valid).toBe(true)
    expect(high.b!.roomId).toBe(neighbour.id)
  })

  it('перемычка и подоконная часть: что остаётся от стены над и под проёмом', () => {
    expect(openingBands({ sill: 0, height: 2.1 }, 2.5)).toEqual({ below: null, above: [2.1, 2.5] })
    const w = openingBands({ sill: 0.8, height: 1.4 }, 2.5)
    expect(w.below).toEqual([0, 0.8])
    expect(w.above![0]).toBeCloseTo(2.2)
    expect(w.above![1]).toBeCloseTo(2.5)
    expect(openingBands({ sill: 0, height: 2.5 }, 2.5).above).toBeNull()
  })

  it('окно: размеры по умолчанию, минимум 40 см, высоты не выше потолка', () => {
    const doc = createEmptyProject('p', 'Тест')
    cmd.createRoom(doc, 1, rect(-0.1, -0.1, 4.5, 0.7))
    cmd.createRoom(doc, 1, rect(0, 0, 2, 0.5))
    cmd.createRoom(doc, 1, rect(2.2, 0, 2, 0.5))
    const opts = (kind: 'door' | 'window') => ({ autoFit: true, minWidth: OPENING_DEFAULTS[kind].minWidth })
    // стена 0.5 м: окно встаёт (уже 0.5), дверь — нет
    const win = findDoorPlacement(doc, 1, { x: 1.98, y: 0.25 }, 1.2, 0.3, opts('window'))!
    expect(win.valid).toBe(true)
    expect(win.width).toBeCloseTo(0.5)
    expect(findDoorPlacement(doc, 1, { x: 1.98, y: 0.25 }, 0.9, 0.3, opts('door'))!.valid).toBe(false)
    const w = cmd.addDoor(doc, 1, win, 'window')
    expect(w).toMatchObject({ kind: 'window', sill: 0.8, height: 1.4 })
    // потолок 2.5: подоконник 1.2 + высота 1.4 не помещается
    expect(() => cmd.setOpeningHeights(doc, w.id, { sill: 1.2 })).toThrow(cmd.UserError)
    expect(w.sill).toBe(0.8)
    cmd.setOpeningHeights(doc, w.id, { sill: 0.9, height: 1.5 })
    expect(w).toMatchObject({ sill: 0.9, height: 1.5 })
  })

  it('на холсте без помещений проём не ставится', () => {
    const doc = createEmptyProject('p', 'Тест')
    cmd.createRoom(doc, 1, rect(0, 0, 5, 5))
    expect(findDoorPlacement(doc, 1, { x: 0.02, y: 2 }, 0.9, 0.3)).toBeNull()
  })

  it('подгонка ширины под короткую стену и минимум 60 см', () => {
    const shortWall = (h: number) => {
      const doc = createEmptyProject('p', 'Тест')
      cmd.createRoom(doc, 1, rect(-0.1, -0.1, 4.5, h + 0.2))
      cmd.createRoom(doc, 1, rect(0, 0, 2, h))
      cmd.createRoom(doc, 1, rect(2.2, 0, 2, h))
      return doc
    }
    const doc = shortWall(0.8)
    const fitted = findDoorPlacement(doc, 1, { x: 1.98, y: 0.4 }, 0.9, 0.3, { autoFit: true })!
    expect(fitted.valid).toBe(true)
    expect(fitted.width).toBeCloseTo(0.8)
    const strict = findDoorPlacement(doc, 1, { x: 1.98, y: 0.4 }, 0.9, 0.3)!
    expect(strict.valid).toBe(false)
    const tooShort = findDoorPlacement(shortWall(0.5), 1, { x: 1.98, y: 0.25 }, 0.9, 0.3, { autoFit: true })!
    expect(tooShort.valid).toBe(false)
    expect(tooShort.reason).toContain('60 см')
  })

  it('перемещение и изменение ширины поставленного проёма', () => {
    const { doc } = twoRooms()
    const door = cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!)
    // на своём месте проём не мешает сам себе
    expect(findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!.valid).toBe(false)
    const here = findDoorPlacement(doc, 1, { x: 4.88, y: 1 }, 0.9, 0.3, { ignoreDoorId: door.id })!
    expect(here.valid).toBe(true)
    cmd.updateDoor(doc, door.id, { a: here.a, b: here.b!, width: here.width })
    expect(doorGeometry(doc, door, 0)!.centerA.y).toBeCloseTo(1)
    // за край: противоположный край остаётся на месте
    const g = doorGeometry(doc, door, 0)!
    const fixedEnd = g.centerA.y - (g.along.y * door.width) / 2
    const r = resizeDoorFromEnd(doc, door, 1, { x: 4.9, y: fixedEnd + g.along.y * 1.2 })!
    expect(r.width).toBeCloseTo(1.2)
    cmd.updateDoor(doc, door.id, { a: { ...door.a, t: r.t }, width: r.width })
    const g2 = doorGeometry(doc, door, 0)!
    expect(g2.centerA.y - (g2.along.y * door.width) / 2).toBeCloseTo(fixedEnd)
    // уже 60 см и шире стены — отказ, проём не меняется
    expect(() => cmd.setDoorWidth(doc, door.id, 0.5)).toThrow(cmd.UserError)
    expect(() => cmd.setDoorWidth(doc, door.id, 7)).toThrow(cmd.UserError)
    expect(door.width).toBeCloseTo(1.2)
  })

  it('удаляет проём, если комнату растащили', () => {
    const { doc, a, b } = twoRooms()
    cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!)
    cmd.moveRooms(doc, [b.id], { x: 2, y: 0 })
    expect(cmd.finalizeGeometry(doc, [a.id, b.id])).toBe(1)
    expect(doc.doors).toHaveLength(0)
  })

  it('срез стен: дальние наружные стены целиком, остальное — низкое', () => {
    const { doc } = twoRooms()
    const polyArea = (polys: Vec2[][][]) => polys.reduce((s, p) => s + area(p[0]) - p.slice(1).reduce((h, r) => h + area(r), 0), 0)
    const inside = (polys: Vec2[][][], p: Vec2) =>
      polys.some((poly) => pointInPolygon(p, poly[0]) && !poly.slice(1).some((h) => pointInPolygon(p, h)))

    // камера снизу слева смотрит вверх-вправо: дальние — верхняя (0) и правая (1) стены холста
    const cut = cutawayWalls(doc, 1, { x: 1, y: -1 })
    expect([...cut.farEdges].sort()).toEqual([0, 1])
    expect(polyArea(cut.full) + polyArea(cut.low)).toBeCloseTo(polyArea(wallPolygons(doc, 1)), 6)
    expect(inside(cut.full, { x: 3, y: -0.05 })).toBe(true) // верхняя наружная стена
    expect(inside(cut.low, { x: 3, y: 6.05 })).toBe(true) // нижняя — ближняя к камере
    // перегородка между помещениями низкая, у верхней стены — только её торец в толщине наружной стены
    expect(inside(cut.low, { x: 5, y: 3 })).toBe(true)
    expect(inside(cut.full, { x: 5, y: 3 })).toBe(false)
    // запас полосы дальней стены не заходит в торец перегородки (иначе там высокий выступ в 1 см)
    expect(inside(cut.low, { x: 5, y: 0.005 })).toBe(true)

    const opposite = cutawayWalls(doc, 1, { x: -1, y: 1 })
    expect([...opposite.farEdges].sort()).toEqual([2, 3])
  })

  it('стены: холст минус комнаты; проём соединяет вырезы', () => {
    const { doc } = twoRooms()
    const before = wallPolygons(doc, 1)
    expect(before).toHaveLength(1)
    expect(before[0]).toHaveLength(3) // контур + две дырки
    cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!)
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

  describe('«общий маршрут»: трассы прибора всегда одинаковые', () => {
    /** умывальник с холодной и горячей к коллектору, общий маршрут включён */
    function sharedSink() {
      const { doc } = twoRooms()
      const sink = cmd.placeItem(doc, 'washBasin', 1, { x: 1, y: 1 })
      const coll = cmd.placeItem(doc, 'collector', 1, { x: 4, y: 3 })
      const cold = cmd.connect(doc, sink.id, 'cold', coll.id)!
      const hot = cmd.connect(doc, sink.id, 'hot', coll.id)!
      cmd.setSharedRoute(doc, sink.id, true)
      return { doc, sink, coll, cold, hot }
    }

    it('вставка точки в первую по списку трубу доходит до остальных', () => {
      const { doc, cold, hot } = sharedSink()
      cmd.insertPipePoint(doc, cold.id, 0, { x: 2, y: 2 })
      expect(hot.points).toEqual(cold.points)
      expect(hot.points).toContainEqual({ x: 2, y: 2 })
    })

    it('вставка и удаление через вторую трубу', () => {
      const { doc, cold, hot } = sharedSink()
      cmd.insertPipePoint(doc, hot.id, 0, { x: 2, y: 2 })
      expect(cold.points).toEqual(hot.points)
      cmd.removePipePoint(doc, cold.id, 0)
      expect(hot.points).toEqual(cold.points)
      expect(hot.points).not.toContainEqual({ x: 2, y: 2 })
    })

    it('включение выравнивает разошедшиеся трассы по холодной', () => {
      const { doc } = twoRooms()
      const sink = cmd.placeItem(doc, 'washBasin', 1, { x: 1, y: 1 })
      const coll = cmd.placeItem(doc, 'collector', 1, { x: 4, y: 3 })
      const hot = cmd.connect(doc, sink.id, 'hot', coll.id)!
      const cold = cmd.connect(doc, sink.id, 'cold', coll.id)!
      cmd.insertPipePoint(doc, cold.id, 0, { x: 2, y: 2 })
      cmd.insertPipePoint(doc, hot.id, 0, { x: 3, y: 0.5 })
      cmd.insertPipePoint(doc, hot.id, 0, { x: 1, y: 2.5 })
      expect(hot.points).not.toEqual(cold.points)
      cmd.setSharedRoute(doc, sink.id, true)
      expect(hot.points).toEqual(cold.points)
      // после выравнивания правка второй точки двигает её же у всех, без прыжков
      cmd.movePipePoint(doc, hot.id, 1, { x: 3.5, y: 1.5 })
      expect(cold.points).toEqual(hot.points)
      expect(cold.points[1]).toEqual({ x: 3.5, y: 1.5 })
    })

    it('после перемещения прибора автотрассы остаются одинаковыми', () => {
      const { doc, sink, cold, hot } = sharedSink()
      cmd.moveItem(doc, sink.id, { x: 1.5, y: 4 })
      expect(hot.points).toEqual(cold.points)
      expect(hot.auto).toBe(cold.auto)
    })

    it('без общего маршрута трубы правятся по отдельности', () => {
      const { doc, sink, cold, hot } = sharedSink()
      cmd.setSharedRoute(doc, sink.id, false)
      const before = JSON.parse(JSON.stringify(hot.points))
      cmd.insertPipePoint(doc, cold.id, 0, { x: 2, y: 2 })
      expect(hot.points).toEqual(before)
    })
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

  it('план из старого проекта без name и visible читается со значениями по умолчанию', () => {
    const { doc } = twoRooms()
    const raw = JSON.parse(JSON.stringify(doc))
    raw.floors[1].plan = {
      assetId: 'img',
      widthPx: 100,
      heightPx: 100,
      metersPerPixel: 0.01,
      scaleY: 1,
      x: 0,
      y: 0,
      rotation: 0,
      opacity: 0.35,
      calibrated: false,
    }
    const plan = parseProject(raw).floors[1].plan!
    expect(plan.visible).toBe(true)
    expect(plan.name).toBe('План')
  })

  it('проём из старого проекта без типа и высот читается как дверь 2.1 м', () => {
    const { doc } = twoRooms()
    cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!)
    const raw = JSON.parse(JSON.stringify(doc))
    for (const d of raw.doors) {
      delete d.kind
      delete d.height
      delete d.sill
    }
    expect(parseProject(raw).doors[0]).toMatchObject({ kind: 'door', height: 2.1, sill: 0 })
  })
})

describe('сдвиг ломаной труб', () => {
  /** расстояние от точки до ломаной */
  const distTo = (p: Vec2, path: Vec2[]) =>
    Math.min(...path.slice(1).map((b, i) => closestOnSegment(p, path[i], b).dist))
  /** пересекаются ли отрезки ab и cd (строго) */
  const crosses = (a: Vec2, b: Vec2, c: Vec2, d: Vec2) => {
    const s1 = cross(sub(b, a), sub(c, a))
    const s2 = cross(sub(b, a), sub(d, a))
    const s3 = cross(sub(d, c), sub(a, c))
    const s4 = cross(sub(d, c), sub(b, c))
    return s1 * s2 < -1e-12 && s3 * s4 < -1e-12
  }
  const anyCross = (p: Vec2[], q: Vec2[]) =>
    p.slice(1).some((b, i) => q.slice(1).some((d, j) => crosses(p[i], b, q[j], d)))

  it('прямая сдвигается по нормали', () => {
    const r = offsetPolyline([{ x: 0, y: 0 }, { x: 2, y: 0 }], 0.04)
    expect(r[0].x).toBeCloseTo(0)
    expect(r[1].x).toBeCloseTo(2)
    expect(Math.abs(r[0].y)).toBeCloseTo(0.04)
    expect(r[0].y).toBeCloseTo(r[1].y)
  })

  it('на повороте в любую сторону трубы вложены и не пересекаются', () => {
    const d = 0.04
    for (const turn of [1, -1]) {
      const path = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: turn }]
      const plus = offsetPolyline(path, d)
      const minus = offsetPolyline(path, -d)
      // середины сдвинутых участков — ровно на d от исходной трассы
      for (const q of [plus, minus]) {
        for (let i = 1; i < q.length; i++) {
          const mid = { x: (q[i - 1].x + q[i].x) / 2, y: (q[i - 1].y + q[i].y) / 2 }
          expect(distTo(mid, path)).toBeCloseTo(d)
        }
      }
      expect(anyCross(plus, minus)).toBe(false)
      expect(anyCross(plus, path)).toBe(false)
      // углы сдвинуты от исходного в противоположные стороны
      expect(dot(sub(plus[1], path[1]), sub(minus[1], path[1]))).toBeLessThan(0)
    }
  })

  it('дубли точек и разворот не дают NaN', () => {
    const path = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }]
    const r = offsetPolyline(path, 0.04)
    expect(r).toHaveLength(4)
    for (const p of r) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true)
  })
})

describe('расстояния от проёма до концов стены', () => {
  const lengths = (cs: { length: number }[]) => cs.map((c) => +c.length.toFixed(3)).sort((x, y) => x - y)

  it('дверь в перегородке: по обе стороны стены до углов', () => {
    const { doc } = twoRooms()
    const door = cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 2 }, 0.9, 0.3)!)
    const cs = openingClearances(doc, door, door.id)
    expect(lengths(cs)).toEqual([1.55, 1.55, 3.55, 3.55])
    // подписи по разные стороны перегородки
    expect(cs.some((c) => c.side.x < -0.9)).toBe(true)
    expect(cs.some((c) => c.side.x > 0.9)).toBe(true)
  })

  it('соседний проём на той же стене ближе угла', () => {
    const { doc } = twoRooms()
    const first = cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 2 }, 0.9, 0.3)!)
    cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 4.5 }, 0.9, 0.3)!)
    expect(lengths(openingClearances(doc, first, first.id))).toEqual([1.55, 1.55, 1.6, 1.6])
  })

  it('проём вплотную к углу: с этой стороны размера нет', () => {
    const { doc } = twoRooms()
    const door = cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 0.45 }, 0.9, 0.3)!)
    expect(lengths(openingClearances(doc, door, door.id))).toEqual([5.1, 5.1])
  })

  it('входная дверь: размеры и по ребру холста', () => {
    const { doc } = twoRooms()
    const door = cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 0.02, y: 3 }, 0.9, 0.3)!)
    expect(isExteriorDoor(doc, door)).toBe(true)
    // ребро помещения 6 м: 2.55 + 0.9 + 2.55; ребро холста 6.2 м: 2.65 + 0.9 + 2.65
    expect(lengths(openingClearances(doc, door, door.id))).toEqual([2.55, 2.55, 2.65, 2.65])
  })
})

describe('поворот прибора', () => {
  it('любой угол приводится к 0…360 с точностью 0.1°', () => {
    const { doc } = twoRooms()
    const it = cmd.placeItem(doc, 'bath', 1, { x: 2, y: 3 })
    const at = (deg: number) => (cmd.setItemRotation(doc, it.id, deg), it.rotation)
    expect(at(-30)).toBe(330)
    expect(at(725)).toBe(5)
    expect(at(37.26)).toBe(37.3)
    expect(at(359.97)).toBe(0)
    at(300)
    cmd.rotateItem(doc, it.id, 90)
    expect(it.rotation).toBe(30)
  })
})

describe('габарит прибора', () => {
  it('прибор ставится со стандартным габаритом, его можно менять и сбросить', () => {
    const { doc } = twoRooms()
    const bath = cmd.placeItem(doc, 'bath', 1, { x: 2, y: 3 })
    expect(bath).toMatchObject(defaultSize('bath'))
    cmd.setItemSize(doc, bath.id, { width: 1.5, depth: 0.7, elevation: 0.1 })
    expect(bath).toMatchObject({ width: 1.5, depth: 0.7, height: defaultSize('bath').height, elevation: 0.1 })
    expect(() => cmd.setItemSize(doc, bath.id, { width: 0 })).toThrow()
    expect(() => cmd.setItemSize(doc, bath.id, { height: 5 })).toThrow()
    expect(() => cmd.setItemSize(doc, bath.id, { elevation: -0.1 })).toThrow()
    cmd.resetItemSize(doc, bath.id)
    expect(bath).toMatchObject(defaultSize('bath'))
  })

  it('старый проект без габаритов получает стандартные', () => {
    const { doc } = twoRooms()
    const it = cmd.placeItem(doc, 'washingMachine', 1, { x: 2, y: 3 })
    const raw = JSON.parse(JSON.stringify(doc))
    for (const k of ['width', 'depth', 'height', 'elevation']) delete raw.items[0][k]
    expect(parseProject(raw).items[0]).toMatchObject({ id: it.id, ...defaultSize('washingMachine') })
  })
})

describe('ключи объектов', () => {
  it('12 hex-символов и без crypto.randomUUID (http без HTTPS)', () => {
    const original = crypto.randomUUID
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true })
    try {
      const ids = new Set(Array.from({ length: 1000 }, () => newId()))
      expect(ids.size).toBe(1000)
      for (const id of ids) expect(id).toMatch(/^[0-9a-f]{12}$/)
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true })
    }
  })
})

describe('расстояния от прибора до стен', () => {
  const sorted = (cs: { length: number }[]) => cs.map((c) => +c.length.toFixed(3)).sort((a, b) => a - b)

  it('луч до ближайшего ребра контура', () => {
    const sq = rect(0, 0, 4, 4)
    expect(rayHit({ x: 2, y: 2 }, { x: 1, y: 0 }, sq)).toBeCloseTo(2)
    expect(rayHit({ x: 5, y: 2 }, { x: 1, y: 0 }, sq)).toBeNull()
  })

  it('ванна у стены: спинка вплотную, остальные стороны — до стен', () => {
    const room = rect(0, 0, 4, 3)
    expect(sorted(itemClearances(room, { x: 2, y: 0.375 }, 0, 1.7, 0.75))).toEqual([1.15, 1.15, 2.25])
  })

  it('поворот на 90°: расстояния идут по осям прибора', () => {
    const room = rect(0, 0, 4, 3)
    const cs = itemClearances(room, { x: 2, y: 1.5 }, 90, 1.7, 0.75)
    expect(sorted(cs)).toEqual([0.65, 0.65, 1.625, 1.625])
    // перед после поворота на 90° по часовой смотрит влево (−X)
    expect(cs[0].to.x).toBeCloseTo(0)
  })

  it('Г-образная комната: луч упирается во внутренний угол', () => {
    const room = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 4 },
      { x: 0, y: 4 },
    ]
    const right = itemClearances(room, { x: 1, y: 3 }, 0, 0.4, 0.4).find((c) => c.to.x > c.from.x + 1e-9)
    expect(right?.length).toBeCloseTo(0.8)
  })
})

describe('материалы стен и полов', () => {
  /** индекс ребра комнаты, у которого обе вершины подходят под условие */
  const edgeWhere = (room: Room, ok: (p: Vec2) => boolean): number => {
    const n = room.vertices.length
    return room.vertices.findIndex((v, i) => ok(v) && ok(room.vertices[(i + 1) % n]))
  }
  const materialAt = (room: Room, i: number) =>
    wallMaterialOf(room, room.vertices[i].id, room.vertices[(i + 1) % room.vertices.length].id)

  it('участки стен: перегородка между комнатами и наружные стены с толщиной и длиной', () => {
    const { doc } = twoRooms()
    const segs = wallSegments(doc, 1)
    // у каждой комнаты 3 наружные стены, между ними одна перегородка
    expect(segs).toHaveLength(7)
    const inner = segs.filter((s) => !s.exterior)
    expect(inner).toHaveLength(1)
    expect(inner[0].thickness).toBeCloseTo(0.2)
    expect(inner[0].length).toBeCloseTo(6)
    expect(segs.filter((s) => s.exterior).every((s) => Math.abs(s.thickness - 0.1) < 1e-9)).toBe(true)
  })

  it('кисть у перегородки красит сторону комнаты, к которой ближе курсор', () => {
    const { doc, a, b } = twoRooms()
    cmd.paintWall(doc, 1, { x: 4.95, y: 3 }, 'brick')
    expect(materialAt(a, edgeWhere(a, (p) => p.x === 4.9))).toBe('brick')
    expect(b.wallMaterials).toBeUndefined()
    cmd.paintWall(doc, 1, { x: 5.05, y: 3 }, 'timber')
    expect(materialAt(b, edgeWhere(b, (p) => p.x === 5.1))).toBe('timber')
    expect(materialAt(a, edgeWhere(a, (p) => p.x === 4.9))).toBe('brick')
    // подсветка — половина толщины перегородки со стороны комнаты
    const side = wallSideAt(doc, 1, { x: 4.95, y: 3 })!
    expect(side.edge.roomId).toBe(a.id)
    expect(side.polygons).toHaveLength(1)
    expect(area(side.polygons[0][0])).toBeCloseTo(0.1 * 6)
  })

  it('кисть у фасада красит только сторону комнаты под курсором', () => {
    const { doc, a, b } = twoRooms()
    cmd.paintWall(doc, 1, { x: 2, y: -0.05 }, 'aerated')
    expect(materialAt(a, edgeWhere(a, (p) => p.y === 0))).toBe('aerated')
    expect(b.wallMaterials).toBeUndefined()
    expect(doc.rooms[0].wallMaterials).toBeUndefined()
    // подсветка у наружной стены — вся толщина
    expect(area(wallSideAt(doc, 1, { x: 2, y: -0.05 })!.polygons[0][0])).toBeCloseTo(0.1 * 4.9)
    // снять материал
    cmd.paintWall(doc, 1, { x: 2, y: -0.05 }, null)
    expect(a.wallMaterials).toBeUndefined()
  })

  it('кисть мимо стены и чужой материал — отказ', () => {
    const { doc } = twoRooms()
    expect(() => cmd.paintWall(doc, 1, { x: 2, y: 3 }, 'brick')).toThrow(cmd.UserError)
    expect(() => cmd.paintWall(doc, 1, { x: 4.95, y: 3 }, 'parquet')).toThrow(cmd.UserError)
    expect(() => cmd.paintWall(doc, 1, { x: 4.95, y: 3 }, 'нет такого')).toThrow(cmd.UserError)
  })

  it('пол: только у помещения и только материалом пола', () => {
    const { doc, a } = twoRooms()
    cmd.setFloorMaterial(doc, a.id, 'parquet')
    expect(a.floorMaterial).toBe('parquet')
    expect(() => cmd.setFloorMaterial(doc, a.id, 'brick')).toThrow(cmd.UserError)
    expect(() => cmd.setFloorMaterial(doc, doc.rooms[0].id, 'tile')).toThrow(cmd.UserError)
    cmd.setFloorMaterial(doc, a.id, null)
    expect(a.floorMaterial).toBeUndefined()
  })

  it('точка на стене делит её на две из того же материала, удаление точки склеивает', () => {
    const { doc, a } = twoRooms()
    cmd.paintWall(doc, 1, { x: 4.95, y: 3 }, 'brick')
    const i = edgeWhere(a, (p) => p.x === 4.9)
    const id = cmd.insertVertex(doc, a.id, i, { x: 4.9, y: 3 })
    const halves = a.vertices.map((_, k) => k).filter((k) => [a.vertices[k].id, a.vertices[(k + 1) % a.vertices.length].id].includes(id))
    expect(halves.map((k) => materialAt(a, k))).toEqual(['brick', 'brick'])
    cmd.removeVertex(doc, a.id, id)
    expect(materialAt(a, edgeWhere(a, (p) => p.x === 4.9))).toBe('brick')
    expect(Object.keys(a.wallMaterials!)).toHaveLength(1)
  })

  it('после правки геометрии материалы пропавших рёбер убираются', () => {
    const { doc, a } = twoRooms()
    a.wallMaterials = { [edgeKey('нет', 'такого')]: 'brick' }
    cmd.finalizeGeometry(doc, [a.id])
    expect(a.wallMaterials).toBeUndefined()
  })

  it('старый проект: материал фасада с холста переезжает на стороны комнат вдоль него', () => {
    const { doc, a, b } = twoRooms()
    const outline = doc.rooms[0]
    const top = edgeWhere(outline, (p) => p.y === -0.1)
    const raw = JSON.parse(JSON.stringify(doc))
    const ov = outline.vertices
    raw.rooms[0].wallMaterials = { [edgeKey(ov[top].id, ov[(top + 1) % ov.length].id)]: 'aerated' }
    // у комнаты B на верхней стене уже свой материал — он остаётся
    const bt = edgeWhere(b, (p) => p.y === 0)
    raw.rooms[2].wallMaterials = { [edgeKey(b.vertices[bt].id, b.vertices[(bt + 1) % 4].id)]: 'brick' }
    const parsed = parseProject(raw)
    const pa = parsed.rooms[1]
    const pb = parsed.rooms[2]
    expect(materialAt(pa, edgeWhere(pa, (p) => p.y === 0))).toBe('aerated')
    expect(materialAt(pb, edgeWhere(pb, (p) => p.y === 0))).toBe('brick')
    expect(parsed.rooms[0].wallMaterials).toBeUndefined()
    expect(a.wallMaterials).toBeUndefined()
  })

  it('у холста материалов стен нет: копия холста без них', () => {
    const { doc } = twoRooms()
    const source = { ...JSON.parse(JSON.stringify(doc.rooms[0])), wallMaterials: { 'x:y': 'brick' } }
    expect(cmd.pasteOutline(doc, 2, source).wallMaterials).toBeUndefined()
  })

  it('старый проект без материалов читается; неизвестный материал отбрасывается', () => {
    const { doc, a } = twoRooms()
    cmd.paintWall(doc, 1, { x: 4.95, y: 3 }, 'brick')
    cmd.setFloorMaterial(doc, a.id, 'tile')
    expect(parseProject(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
    const raw = JSON.parse(JSON.stringify(doc))
    raw.rooms[1].floorMaterial = 'мрамор'
    for (const r of raw.rooms) if (r.wallMaterials) for (const k in r.wallMaterials) r.wallMaterials[k] = 'мрамор'
    const parsed = parseProject(raw)
    expect(parsed.rooms.every((r) => r.floorMaterial === undefined && r.wallMaterials === undefined)).toBe(true)
  })
})

describe('материалы: углы, стыки и толстые массивы', () => {
  /** массив, внутри которого точка */
  const massAt = (doc: ReturnType<typeof twoRooms>['doc'], p: Vec2) =>
    wallMasses(doc, 1).find((m) => pointInPolygon(p, m.polygon[0]))!
  const edgeLength = (doc: ReturnType<typeof twoRooms>['doc'], e: EdgeRef) => {
    const room = doc.rooms.find((r) => r.id === e.roomId)!
    const a = room.vertices.find((v) => v.id === e.v1)!
    const b = room.vertices.find((v) => v.id === e.v2)!
    return Math.hypot(b.x - a.x, b.y - a.y)
  }

  /** холст 10×6, комната A и узкая комната C: справа от C массив 1.3 м — толще MAX_WALL_THICKNESS */
  function thickBlock() {
    const doc = createEmptyProject('p', 'Тест')
    cmd.createRoom(doc, 1, rect(-0.1, -0.1, 10.2, 6.2))
    const a = cmd.createRoom(doc, 1, rect(0, 0, 4.9, 6))
    const c = cmd.createRoom(doc, 1, rect(5.1, 0, 3.7, 6))
    return { doc, a, c }
  }

  /** четыре комнаты крестом: в центре стык, у которого нет своих рёбер */
  function fourRooms() {
    const doc = createEmptyProject('p', 'Тест')
    cmd.createRoom(doc, 1, rect(-0.1, -0.1, 10.2, 10.2))
    for (const [x, y] of [
      [0, 0],
      [5.1, 0],
      [0, 5.1],
      [5.1, 5.1],
    ])
      cmd.createRoom(doc, 1, rect(x, y, 4.9, 4.9))
    return doc
  }

  it('вне участков остаются углы и Т-стыки, без щелей-обрезков', () => {
    const { doc } = twoRooms()
    // 4 угла холста и 2 стыка перегородки с фасадами
    expect(wallMasses(doc, 1)).toHaveLength(6)
    // угол лежит только на рёбрах холста
    const corner = massAt(doc, { x: -0.05, y: -0.05 })
    expect(corner.edges.every((e) => e.roomId === doc.rooms[0].id)).toBe(true)
  })

  it('толстый массив красится кистью: его грани получают материал', () => {
    const { doc, c } = thickBlock()
    const block = massAt(doc, { x: 9.5, y: 3 })
    // грань комнаты C (6 м) и рёбра холста
    expect(block.edges.some((e) => e.roomId === c.id && Math.abs(edgeLength(doc, e) - 6) < 1e-9)).toBe(true)
    cmd.paintWall(doc, 1, { x: 9.5, y: 3 }, 'brick')
    const i = c.vertices.findIndex((v, k) => v.x === 8.8 && c.vertices[(k + 1) % 4].x === 8.8)
    expect(wallMaterialOf(c, c.vertices[i].id, c.vertices[(i + 1) % 4].id)).toBe('brick')
    expect(massMaterial(doc, massAt(doc, { x: 9.5, y: 3 }), wallSegments(doc, 1))).toBe('brick')
  })

  it('угол фасада берёт материал фасада сам', () => {
    const { doc } = twoRooms()
    cmd.paintWall(doc, 1, { x: 2, y: -0.05 }, 'aerated')
    const segs = wallSegments(doc, 1)
    expect(massMaterial(doc, massAt(doc, { x: -0.05, y: -0.05 }), segs)).toBe('aerated')
    // стык перегородки с верхним фасадом лежит на ребре фасада
    expect(massMaterial(doc, massAt(doc, { x: 5, y: -0.05 }), segs)).toBe('aerated')
    // у нижнего угла фасад не покрашен — материала нет
    expect(massMaterial(doc, massAt(doc, { x: -0.05, y: 6.05 }), segs)).toBeUndefined()
  })

  it('срез стен: толстый массив у дальней стены высокий целиком, у ближней — низкий', () => {
    const { doc } = thickBlock()
    const inside = (polys: Vec2[][][], p: Vec2) =>
      polys.some((poly) => pointInPolygon(p, poly[0]) && !poly.slice(1).some((h) => pointInPolygon(p, h)))
    // дальние — верхняя и правая стены: массив справа высокий и в глубине (раньше — только полоса 0.4 м)
    const far = cutawayWalls(doc, 1, { x: 1, y: -1 })
    expect(inside(far.full, { x: 9.5, y: 3 })).toBe(true)
    expect(inside(far.full, { x: 8.85, y: 3 })).toBe(true)
    // угол между дальней верхней и ближней левой стеной — высокий
    expect(inside(far.full, { x: -0.05, y: -0.05 })).toBe(true)
    // дальние — нижняя и левая: массив касается нижней стены, но в основном лежит на ближней правой
    const near = cutawayWalls(doc, 1, { x: -1, y: 1 })
    expect(inside(near.low, { x: 9.5, y: 3 })).toBe(true)
    expect(inside(near.full, { x: 9.5, y: 3 })).toBe(false)
  })

  it('срез стен с готовыми кусками совпадает со срезом без них', () => {
    const { doc } = thickBlock()
    const segments = wallSegments(doc, 1)
    const masses = wallMasses(doc, 1, segments)
    for (const dir of [
      { x: 1, y: -1 },
      { x: -1, y: 1 },
    ]) {
      expect(cutawayWalls(doc, 1, dir, { segments, masses })).toEqual(cutawayWalls(doc, 1, dir))
    }
  })

  it('материал в точке по кускам: участок, массив, угол фасада', () => {
    const { doc } = thickBlock()
    cmd.paintWall(doc, 1, { x: 9.5, y: 3 }, 'brick')
    cmd.paintWall(doc, 1, { x: 2, y: -0.05 }, 'aerated')
    const segments = wallSegments(doc, 1)
    const pieces = wallPieces(doc, segments, wallMasses(doc, 1, segments))
    expect(pieceMaterialAt(pieces, { x: 9.5, y: 3 }, 0.01)).toBe('brick')
    expect(pieceMaterialAt(pieces, { x: 2, y: -0.05 }, 0.01)).toBe('aerated')
    // угол верхнего (газобетон) и левого (без материала) фасадов
    expect(pieceMaterialAt(pieces, { x: -0.05, y: -0.05 }, 0.01)).toBe('aerated')
    expect(pieceMaterialAt(pieces, { x: -0.05, y: 3 }, 0.01)).toBeUndefined()
  })

  it('стык без своих рёбер окрашивается по соседним стенам, кистью не берётся', () => {
    const doc = fourRooms()
    const center = massAt(doc, { x: 5, y: 5 })
    expect(center.edges).toHaveLength(0)
    expect(wallSideAt(doc, 1, { x: 5, y: 5 })).toBeNull()
    // Т-стык перегородки с фасадом — тоже без своей стороны
    expect(wallSideAt(doc, 1, { x: 5, y: -0.05 })).toBeNull()
    // и кисть в стыке не дотягивается до стен других комнат через всю комнату
    expect(wallSideAt(doc, 1, { x: -0.05, y: 5 })).toBeNull()
    expect(() => cmd.paintWall(doc, 1, { x: 5, y: 5 }, 'brick')).toThrow(cmd.UserError)
    cmd.paintWall(doc, 1, { x: 5, y: 2 }, 'brick')
    cmd.paintWall(doc, 1, { x: 2, y: 5 }, 'brick')
    expect(massMaterial(doc, massAt(doc, { x: 5, y: 5 }), wallSegments(doc, 1))).toBe('brick')
  })
})

describe('линии контура стен в 3D', () => {
  const H = 2.5
  const linesOf = (doc: ReturnType<typeof twoRooms>['doc']) =>
    wallLines(
      wallPolygons(doc, 1),
      H,
      doc.doors.map((d) => ({ quad: doorGeometry(doc, d, 0)!.quad, sill: d.sill, head: d.sill + d.height })),
    )
  const near = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6
  const verticals = (lines: WallLine[]) => lines.filter((l) => l.y0 !== l.y1)
  const fullHeight = (lines: WallLine[]) => verticals(lines).filter((l) => l.y0 === 0 && l.y1 === H)
  const lengthAt = (lines: WallLine[], y: number) =>
    lines.filter((l) => l.y0 === y && l.y1 === y).reduce((s, l) => s + Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y), 0)

  it('без проёмов: углы холста и комнат, без ложных', () => {
    const { doc } = twoRooms()
    // 4 угла холста и по 4 угла у каждой комнаты
    expect(fullHeight(linesOf(doc))).toHaveLength(12)
  })

  it('окно: края только по проёму, сплошная стена над и под ним без швов', () => {
    const { doc } = twoRooms()
    const plain = linesOf(doc)
    const pl = findDoorPlacement(doc, 1, { x: 2, y: 0.02 }, OPENING_DEFAULTS.window.width, 0.3, {
      minWidth: OPENING_DEFAULTS.window.minWidth,
    })!
    const win = cmd.addDoor(doc, 1, pl, 'window')
    const lines = linesOf(doc)
    const quad = doorGeometry(doc, win, 0)!.quad
    for (const c of quad) {
      const at = verticals(lines).filter((l) => near(l.a, c))
      expect(at).toEqual([{ a: c, b: c, y0: win.sill, y1: win.sill + win.height }])
    }
    // углов во всю высоту не прибавилось, верх и низ стены не прерываются у окна
    expect(fullHeight(lines)).toHaveLength(12)
    expect(lengthAt(lines, H)).toBeCloseTo(lengthAt(plain, H), 6)
    expect(lengthAt(lines, 0)).toBeCloseTo(lengthAt(plain, 0), 6)
  })

  it('дверь: края от пола до верха проёма, наверху перемычка без выреза', () => {
    const { doc } = twoRooms()
    const plain = linesOf(doc)
    const door = cmd.addDoor(doc, 1, findDoorPlacement(doc, 1, { x: 4.88, y: 3 }, 0.9, 0.3)!)
    const lines = linesOf(doc)
    for (const c of doorGeometry(doc, door, 0)!.quad) {
      expect(verticals(lines).filter((l) => near(l.a, c))).toEqual([{ a: c, b: c, y0: 0, y1: door.height }])
    }
    expect(lengthAt(lines, H)).toBeCloseTo(lengthAt(plain, H), 6)
    expect(fullHeight(lines)).toHaveLength(12)
  })
})

describe('дробление контура стен для 3D', () => {
  it('точки на рёбрах становятся вершинами, лишние и совпадающие — нет', () => {
    const square = rect(0, 0, 4, 2)
    const [[ring]] = densifyRings([[square]], [
      { x: 1, y: 0 },
      { x: 3, y: 0 },
      { x: 4, y: 1 },
      { x: 2, y: 1 }, // внутри, не на ребре
      { x: 4, y: 0 }, // совпадает с вершиной
    ])
    expect(ring).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 3, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 1 },
      { x: 4, y: 2 },
      { x: 0, y: 2 },
    ])
  })
})

describe('материалы: торцы уступов стены', () => {
  /** перегородка с уступом: толщина 0.2 м при x 0…2 и 0.4 м при x 2…6, торец уступа (2, 2.2)–(2, 2.4) */
  function jog() {
    const doc = createEmptyProject('p', 'Тест')
    cmd.createRoom(doc, 1, rect(-0.1, -0.1, 6.2, 5.2))
    cmd.createRoom(doc, 1, rect(0, 0, 6, 2))
    const low = cmd.createRoom(doc, 1, [
      { x: 0, y: 2.2 },
      { x: 2, y: 2.2 },
      { x: 2, y: 2.4 },
      { x: 6, y: 2.4 },
      { x: 6, y: 5 },
      { x: 0, y: 5 },
    ])
    const i = low.vertices.findIndex((v, k) => v.x === 2 && low.vertices[(k + 1) % low.vertices.length].x === 2)
    const n = low.vertices.length
    const step = { roomId: low.id, v1: low.vertices[i].id, v2: low.vertices[(i + 1) % n].id }
    const materialsOf = () => {
      const segments = wallSegments(doc, 1)
      return edgeMaterials(doc, 1, segments, wallMasses(doc, 1, segments))
    }
    return { doc, low, step, stepMaterial: () => materialsOf().get(wallEdgeKey(step)) }
  }

  it('торец уступа — не сторона участка и не грань массива', () => {
    const { doc, step } = jog()
    const key = wallEdgeKey(step)
    const segments = wallSegments(doc, 1)
    expect(segments.some((s) => wallEdgeKey(s.a) === key || wallEdgeKey(s.b) === key)).toBe(false)
    expect(wallMasses(doc, 1, segments).some((m) => m.edges.some((e) => wallEdgeKey(e) === key))).toBe(false)
  })

  it('берёт материал соседних стен комнаты; при разных — более длинной', () => {
    const { doc, stepMaterial } = jog()
    expect(stepMaterial()).toBeUndefined()
    cmd.paintWall(doc, 1, { x: 1, y: 2.15 }, 'brick')
    expect(stepMaterial()).toBe('brick')
    cmd.paintWall(doc, 1, { x: 4, y: 2.35 }, 'timber')
    // соседи: 2 м кирпича и 4 м дерева
    expect(stepMaterial()).toBe('timber')
  })

  it('свой материал торца главнее соседей', () => {
    const { doc, low, step, stepMaterial } = jog()
    cmd.paintWall(doc, 1, { x: 4, y: 2.35 }, 'timber')
    low.wallMaterials = { ...low.wallMaterials, [edgeKey(step.v1, step.v2)]: 'concrete' }
    expect(stepMaterial()).toBe('concrete')
  })
})
