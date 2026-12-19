// Обработка ввода в 2D-редакторе: инструменты, режимы, перетаскивания, контекстные меню.
// Порт логики GeneralController / CameraUser / Endpoint / SelectTool из Unity-версии.

import { onBeforeUnmount, onMounted, reactive, toRaw, type Ref } from 'vue'
import * as cmd from '../core/commands'
import { findDoorPlacement, minOpeningWidth, resizeDoorFromEnd, type DoorPlacement } from '../core/geometry/doors'
import { bbox, centroid } from '../core/geometry/polygon'
import { alignToPoints, snapToGrid } from '../core/geometry/snap'
import { inWall, wallMasses, wallSegments, wallSideAt } from '../core/geometry/wallSegments'
import type { PolygonWithHoles } from '../core/geometry/walls'
import { closestOnSegment, dist, sub } from '../core/geometry/vec'
import { FLOOR_COUNT, type Id, type Vec2 } from '../core/model'
import { materialFits } from '../core/materials'
import { pipePath } from '../core/pipes/routing'
import { findItem, findPipe, findRoom, outlineOf, roomAt, roomsOnFloor } from '../core/queries'
import { edgeKey, wallMaterialOf } from '../core/roomMaterials'
import { ERASER, useEditorStore, type Tool } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { notify } from '../ui/notify'
import { closeMenu, openMenu, promptNumber, promptState, type MenuOption } from '../ui/services'
import {
  applyDoorDraft,
  cancelDoorDraft,
  DOOR_SNAP_PX,
  moveDoorDraft,
  previewDoor,
  resizeDoorDraft,
  startDoorDraft,
} from './doorDraft'
import { unshiftPipeInsert, unshiftPipeVertex } from './pipeOffset'

/** порог выравнивания вершин по осям, px */
const ALIGN_PX = 8
/** минимальная сторона прямоугольной комнаты, м */
const MIN_RECT = 0.3
const PAN_KEYS_SPEED = 600 // px/с
/** прилипание поворота прибора к кратным 45°, градусы */
const ROTATE_SNAP_DEG = 4
/** кисть материала попадает в стену и чуть мимо неё, px */
const BRUSH_WALL_PX = 4

type Hit =
  | { kind: 'room'; id: Id }
  | { kind: 'item'; id: Id }
  /** ручка поворота выделенного прибора */
  | { kind: 'itemRotate'; id: Id }
  | { kind: 'door'; id: Id }
  | { kind: 'plan'; floor: number }
  | { kind: 'pipe'; id: Id }
  | { kind: 'pipePoint'; id: Id; index: number }
  | { kind: 'vertex'; room: Id; vid: Id }
  | { kind: 'midpoint'; room: Id; index: number }
  | { kind: 'edge'; room: Id; index: number }
  | { kind: 'drawStart' }
  /** тело и торцевые ручки черновика проёма (id = null) или выделенного проёма */
  | { kind: 'doorBody'; id: Id | null }
  | { kind: 'doorEnd'; id: Id | null; end: -1 | 1 }
  | null

type Drag =
  | { kind: 'pan'; lastX: number; lastY: number }
  | { kind: 'vertex'; room: Id; vid: Id }
  | { kind: 'edge'; room: Id; ids: [Id, Id]; orig: [Vec2, Vec2]; start: Vec2 }
  | { kind: 'rooms'; ids: Id[]; start: Vec2; applied: Vec2 }
  | { kind: 'item'; id: Id; offset: Vec2 }
  | { kind: 'itemRotate'; id: Id }
  | { kind: 'pipePoint'; id: Id; index: number }
  | { kind: 'marquee'; start: Vec2 }
  | { kind: 'rect'; start: Vec2 }
  /** id = null — черновик; width — ширина на начало перетаскивания (к ней возвращаемся на длинной стене) */
  | { kind: 'doorMove'; id: Id | null; width: number }
  | { kind: 'doorResize'; id: Id | null; end: -1 | 1 }
  /** мазок кистью: last — последняя покрашенная цель (сторона стены или пол), painted — было ли что красить */
  | { kind: 'brush'; last: string | null; painted: boolean }

/**
 * Что покрасит кисть под курсором: сторона стены у комнаты или пол. key — цель (мазок не красит её дважды),
 * same — там уже этот материал; joint — угол или стык, он красится по соседним стенам.
 */
export type BrushTarget =
  | { kind: 'wall'; key: string; polygons: PolygonWithHoles[]; same: boolean }
  | { kind: 'joint'; polygons: PolygonWithHoles[]; same: true }
  | { kind: 'floor'; key: string; roomId: Id; same: boolean }
  | null

export interface ItemPreview {
  type: string
  p: Vec2
  valid: boolean
}

export function useCanvasController(svg: Ref<SVGSVGElement | null>) {
  const editor = useEditorStore()
  const project = useProjectStore()

  /** временные элементы поверх плана */
  const overlay = reactive({
    cursor: null as Vec2 | null,
    guideX: null as number | null,
    guideY: null as number | null,
    marquee: null as { a: Vec2; b: Vec2 } | null,
    rect: null as { a: Vec2; b: Vec2 } | null,
    door: null as DoorPlacement | null,
    item: null as ItemPreview | null,
    /** прибор, который сейчас поворачивают за ручку (у ручки показывается угол) */
    rotating: null as Id | null,
    /** стена или пол под кистью материала */
    brush: null as BrushTarget,
  })

  let drag: Drag | null = null
  let downScreen = { x: 0, y: 0 }
  /** комнаты, нарисованные в текущем сеансе прямоугольника (ПКМ удаляет последнюю) */
  let sessionRooms: Id[] = []
  /** первая стена откалибрована, на третьей точке спросим длину второй */
  let awaitingSecondWall = false

  const doc = () => project.doc
  const px = () => 1 / editor.camera.zoom

  function toWorld(e: { clientX: number; clientY: number }): Vec2 {
    const rect = svg.value!.getBoundingClientRect()
    const { x, y, zoom } = editor.camera
    return { x: (e.clientX - rect.left - rect.width / 2) / zoom + x, y: (e.clientY - rect.top - rect.height / 2) / zoom + y }
  }

  const snap = (p: Vec2): Vec2 => (editor.snap.enabled ? snapToGrid(p, editor.snap.step) : p)
  const snapDelta = (d: Vec2): Vec2 => snap(d)

  function hitOf(target: EventTarget | null): Hit {
    const el = (target as Element | null)?.closest?.('[data-hit]') as HTMLElement | SVGElement | null
    if (!el) return null
    const d = el.dataset
    switch (d.hit) {
      case 'room':
      case 'item':
      case 'itemRotate':
      case 'door':
      case 'pipe':
        return { kind: d.hit, id: d.id! }
      case 'plan':
        return { kind: 'plan', floor: Number(d.floor) }
      case 'pipePoint':
        return { kind: 'pipePoint', id: d.id!, index: Number(d.index) }
      case 'vertex':
        return { kind: 'vertex', room: d.room!, vid: d.vid! }
      case 'midpoint':
      case 'edge':
        return { kind: d.hit, room: d.room!, index: Number(d.index) }
      case 'drawStart':
        return { kind: 'drawStart' }
      case 'doorBody':
        return { kind: 'doorBody', id: d.id || null }
      case 'doorEnd':
        return { kind: 'doorEnd', id: d.id || null, end: Number(d.end) < 0 ? -1 : 1 }
    }
    return null
  }

  // ─── Кисть материала ───────────────────────────────────────────────────

  const brushMaterial = (): string | null => (editor.brush === ERASER ? null : editor.brush)
  const brushTolerance = () => Math.max(cmd.WALL_PICK_TOLERANCE, BRUSH_WALL_PX * px())

  /** стена приоритетнее пола: ластик у стены снимает материал со стены */
  function brushTarget(p: Vec2): BrushTarget {
    const brush = editor.brush
    if (!brush) return null
    const material = brushMaterial()
    // сырой документ: геометрия стен по прокси Vue в разы медленнее, а считается на каждом движении
    const raw = toRaw(doc())
    if (brush === ERASER || materialFits(brush, 'wall')) {
      const segments = wallSegments(raw, editor.floor)
      const masses = wallMasses(raw, editor.floor, segments)
      const side = wallSideAt(raw, editor.floor, p, brushTolerance(), segments, masses)
      if (side) {
        const room = findRoom(raw, side.edge.roomId)
        const same = !!room && (wallMaterialOf(room, side.edge.v1, side.edge.v2) ?? null) === material
        const key = `wall|${side.edge.roomId}|${edgeKey(side.edge.v1, side.edge.v2)}`
        return { kind: 'wall', key, polygons: side.polygons, same }
      }
      if (inWall(p, segments, masses, brushTolerance())) return { kind: 'joint', polygons: [], same: true }
    }
    if (brush === ERASER || materialFits(brush, 'floor')) {
      const room = roomAt(raw, editor.floor, p)
      if (room?.kind === 'room') {
        return { kind: 'floor', key: `floor|${room.id}`, roomId: room.id, same: (room.floorMaterial ?? null) === material }
      }
    }
    return null
  }

  /** почему клик кистью ничего не покрасил */
  function brushMiss(target: BrushTarget) {
    const brush = editor.brush
    if (!brush) return
    if (target?.kind === 'joint') return notify.info('Угол окрашивается по соседним стенам')
    const wall = brush === ERASER || materialFits(brush, 'wall')
    const floor = brush === ERASER || materialFits(brush, 'floor')
    notify.warning(
      wall && floor ? 'Кликните по стене или внутри помещения' : wall ? 'Кликните по стене' : 'Кликните внутри помещения',
    )
  }

  /**
   * Шаг мазка: красит цель под точкой, если мазок её ещё не красил. Весь мазок — одна запись в истории
   * (begin в onPointerDown, commit в onPointerUp).
   */
  function strokeAt(d: Extract<Drag, { kind: 'brush' }>, p: Vec2) {
    const target = brushTarget(p)
    overlay.brush = target
    if (!target || target.kind === 'joint' || target.key === d.last) return
    d.last = target.key
    d.painted = true
    if (target.same) return
    const material = brushMaterial()
    const floor = editor.floor
    if (target.kind === 'wall') project.live((doc) => cmd.paintWall(doc, floor, p, material, brushTolerance()))
    else project.live((doc) => cmd.setFloorMaterial(doc, target.roomId, material))
    overlay.brush = brushTarget(p)
  }

  function stopBrush() {
    editor.brush = null
    overlay.brush = null
  }

  // ─── Рисование ─────────────────────────────────────────────────────────

  async function addDrawPoint(p: Vec2) {
    const pts = editor.drawPoints
    if (pts.length && dist(pts[pts.length - 1], p) < 1e-6) return
    pts.push(p)
    const plan = doc().floors[editor.floor].plan
    if (!plan) return
    if (pts.length === 2 && !plan.calibrated) await calibrate(1)
    else if (pts.length === 3 && awaitingSecondWall) {
      awaitingSecondWall = false
      await calibrate(2)
    }
  }

  /** Калибровка масштаба по стене, как в Unity: первая стена — общий масштаб, вторая — поправка по Y */
  async function calibrate(wallIndex: number) {
    const floor = editor.floor
    const pts = editor.drawPoints
    const a = pts[wallIndex - 1]
    const b = pts[wallIndex]
    const measured = dist(a, b)
    if (measured < 1e-6) return
    const plan = doc().floors[floor].plan!
    const origin = { x: plan.x, y: plan.y }

    if (wallIndex === 1) {
      const real = await promptNumber('Ввод масштаба', 'Укажите фактическую длину первой стены, м', null)
      project.run((d) => {
        if (real && real > 0) {
          const f = real / measured
          cmd.scaleFloor(d, floor, origin, f, f)
          scalePoints(pts, origin, f, f)
        }
        d.floors[floor].plan!.calibrated = true
      })
      if (real && real > 0) {
        // вторая стена (на третьей точке) уточняет масштаб по Y
        awaitingSecondWall = true
        notify.success('Масштаб плана установлен')
      }
      return
    }

    const dy = Math.abs(b.y - a.y)
    if (Math.abs(plan.rotation) > 0.01 || dy < 3 * Math.abs(b.x - a.x)) return
    const real = await promptNumber('Ввод масштаба', 'Длина второй (вертикальной) стены, м — для поправки по Y', null)
    if (!real || real <= 0) return
    const fy = real / dy
    project.run((d) => cmd.scaleFloor(d, floor, origin, 1, fy))
    scalePoints(pts, origin, 1, fy)
  }

  function scalePoints(pts: Vec2[], o: Vec2, fx: number, fy: number) {
    for (const p of pts) {
      p.x = o.x + (p.x - o.x) * fx
      p.y = o.y + (p.y - o.y) * fy
    }
  }

  function closeContour() {
    if (editor.drawPoints.length < 3) {
      notify.warning('Для контура нужно минимум 3 точки')
      return
    }
    const floor = editor.floor
    const pts = [...editor.drawPoints]
    const room = project.run((d) => cmd.createRoom(d, floor, pts))
    if (!room) return
    awaitingSecondWall = false
    editor.drawPoints = []
    editor.selection = { kind: 'room', id: room.id }
    if (room.kind === 'outline') notify.info('Первый контур этажа стал холстом — внешним контуром со стенами')
  }

  function finishRect(a: Vec2, b: Vec2) {
    const w = Math.abs(b.x - a.x)
    const h = Math.abs(b.y - a.y)
    if (w < MIN_RECT || h < MIN_RECT) {
      if (w > 0 || h > 0) notify.error('Слишком маленький прямоугольник!')
      return
    }
    const x0 = Math.min(a.x, b.x)
    const y0 = Math.min(a.y, b.y)
    const pts = [
      { x: x0, y: y0 },
      { x: x0 + w, y: y0 },
      { x: x0 + w, y: y0 + h },
      { x: x0, y: y0 + h },
    ]
    const floor = editor.floor
    const room = project.run((d) => cmd.createRoom(d, floor, pts))
    if (room) {
      sessionRooms.push(room.id)
      editor.selection = { kind: 'room', id: room.id }
    }
  }

  function deleteLastSessionRoom() {
    const id = sessionRooms.pop()
    if (id) project.run((d) => cmd.deleteRoom(d, id))
  }

  function cancelDrawing() {
    awaitingSecondWall = false
    editor.resetModes()
    sessionRooms = []
  }

  // ─── Выделение и удаление ──────────────────────────────────────────────

  function deleteSelection() {
    const sel = editor.selection
    if (!sel) return
    if (sel.kind === 'room') project.run((d) => cmd.deleteRoom(d, sel.id))
    else if (sel.kind === 'item') project.run((d) => cmd.deleteItem(d, sel.id))
    else if (sel.kind === 'door') project.run((d) => cmd.deleteDoor(d, sel.id))
    else if (sel.kind === 'plan') deletePlan(sel.floor)
    else return
    if (!isSelectionAlive()) editor.select(null)
  }

  /** после отмены/повтора убираем из выделения то, чего больше нет; мультивыделение сохраняем */
  function pruneSelection() {
    if (editor.selection && !isSelectionAlive()) editor.selection = null
    editor.multi = editor.multi.filter((id) => findRoom(doc(), id))
  }

  function isSelectionAlive(): boolean {
    const sel = editor.selection
    if (!sel) return false
    if (sel.kind === 'room') return !!findRoom(doc(), sel.id)
    if (sel.kind === 'item') return !!findItem(doc(), sel.id)
    if (sel.kind === 'door') return doc().doors.some((d) => d.id === sel.id)
    return !!doc().floors[sel.floor]?.plan
  }

  function deletePlan(floor: number) {
    project.run((d) => {
      d.floors[floor].plan = null
    })
  }

  function marqueeSelect(a: Vec2, b: Vec2) {
    const minX = Math.min(a.x, b.x)
    const maxX = Math.max(a.x, b.x)
    const minY = Math.min(a.y, b.y)
    const maxY = Math.max(a.y, b.y)
    const inside = (p: Vec2) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY
    const ids = roomsOnFloor(doc(), editor.floor)
      .filter((r) => r.kind === 'room' && (r.vertices.some(inside) || inside(centroid(r.vertices))))
      .map((r) => r.id)
    editor.selection = null
    editor.multi = ids
  }

  // ─── Контекстные меню ──────────────────────────────────────────────────

  /** событие contextmenu приходит после отпускания кнопки, поэтому меню не закрывается сразу же */
  function onContextMenu(e: MouseEvent) {
    e.preventDefault()
    if (editor.mode !== 'idle' || editor.placing || editor.doorDraft) return
    // ПКМ с кистью — убрать кисть
    if (editor.brush) return stopBrush()
    contextMenu(hitOf(e.target), e)
  }

  function contextMenu(hit: Hit, e: MouseEvent) {
    const options: MenuOption[] = []
    const floor = editor.floor
    if (hit?.kind === 'room') {
      const room = findRoom(doc(), hit.id)!
      editor.select({ kind: 'room', id: room.id })
      options.push({ label: 'Редактировать', icon: 'pi pi-pencil', action: () => editor.startEditRoom(room.id) })
      if (room.kind === 'outline') {
        options.push({
          label: 'Скопировать холст',
          icon: 'pi pi-copy',
          action: () => {
            editor.clipboardOutline = JSON.parse(JSON.stringify(room))
            notify.success('Холст скопирован. Вставьте его на другом этаже через ПКМ.')
          },
        })
      }
      options.push({
        label: room.kind === 'outline' ? 'Удалить холст' : 'Удалить помещение',
        icon: 'pi pi-trash',
        danger: true,
        action: deleteSelection,
      })
    } else if (hit?.kind === 'item') {
      editor.select({ kind: 'item', id: hit.id })
      options.push(
        { label: 'Повернуть на 45°', icon: 'pi pi-refresh', action: () => project.run((d) => cmd.rotateItem(d, hit.id, 45)) },
        { label: 'Повернуть на 90°', icon: 'pi pi-replay', action: () => project.run((d) => cmd.rotateItem(d, hit.id, 90)) },
        { label: 'Удалить объект', icon: 'pi pi-trash', danger: true, action: deleteSelection },
      )
    } else if (hit?.kind === 'door') {
      editor.select({ kind: 'door', id: hit.id })
      const isWindow = doc().doors.find((d) => d.id === hit.id)?.kind === 'window'
      options.push({
        label: isWindow ? 'Удалить окно' : 'Удалить проём',
        icon: 'pi pi-trash',
        danger: true,
        action: deleteSelection,
      })
    } else if (hit?.kind === 'pipePoint') {
      project.run((d) => cmd.removePipePoint(d, hit.id, hit.index))
      return
    } else if (hit?.kind === 'plan') {
      editor.select({ kind: 'plan', floor: hit.floor })
      options.push(
        {
          label: 'Скопировать план',
          icon: 'pi pi-copy',
          action: () => {
            const plan = doc().floors[hit.floor].plan
            if (!plan) return
            editor.clipboardPlan = { plan: JSON.parse(JSON.stringify(plan)), floor: hit.floor, projectId: doc().id }
            notify.success('План скопирован — вставьте его на другом этаже')
          },
        },
        { label: 'Удалить план', icon: 'pi pi-trash', danger: true, action: () => deletePlan(hit.floor) },
      )
    } else {
      const clip = editor.clipboardOutline
      if (clip && !outlineOf(doc(), floor)) {
        options.push({
          label: 'Вставить холст',
          icon: 'pi pi-clipboard',
          action: () => {
            const room = project.run((d) => cmd.pasteOutline(d, floor, clip))
            if (room) editor.select({ kind: 'room', id: room.id })
          },
        })
      }
      const planClip = editor.clipboardPlan
      if (planClip && planClip.projectId === doc().id && project.assets[planClip.plan.assetId] && !doc().floors[floor].plan) {
        options.push({
          label: `Вставить план с этажа ${planClip.floor}`,
          icon: 'pi pi-clipboard',
          action: () => project.run((d) => cmd.pasteFloorPlan(d, floor, planClip.plan)),
        })
      }
      if (!options.length) return
    }
    openMenu(e, options)
  }

  // ─── Указатель ─────────────────────────────────────────────────────────

  function onPointerDown(e: PointerEvent) {
    closeMenu()
    if (editor.placing) return
    const p = toWorld(e)
    const hit = hitOf(e.target)
    downScreen = { x: e.clientX, y: e.clientY }
    svg.value?.setPointerCapture(e.pointerId)

    if (e.button === 1) {
      drag = { kind: 'pan', lastX: e.clientX, lastY: e.clientY }
      return
    }

    // черновик проёма перехватывает ввод, пока его не применили или не отменили
    if (editor.doorDraft) {
      if (e.button !== 0) return
      if (hit?.kind === 'doorBody' && hit.id === null)
        drag = { kind: 'doorMove', id: null, width: editor.doorDraft.width }
      else if (hit?.kind === 'doorEnd' && hit.id === null) drag = { kind: 'doorResize', id: null, end: hit.end }
      else drag = { kind: 'pan', lastX: e.clientX, lastY: e.clientY }
      return
    }

    // кисть материала: клик или протягивание красит всё, над чем прошёл курсор; план — средней кнопкой
    if (editor.brush) {
      if (e.button !== 0) return
      project.begin()
      const stroke: Drag = { kind: 'brush', last: null, painted: false }
      drag = stroke
      strokeAt(stroke, p)
      return
    }

    switch (editor.mode) {
      case 'drawPolygon':
        if (e.button === 0) {
          if (hit?.kind === 'drawStart' && editor.drawPoints.length >= 3) closeContour()
          else void addDrawPoint(snap(p))
        } else if (e.button === 2) editor.drawPoints.pop()
        return
      case 'drawRect':
        if (e.button === 0) {
          const a = snap(p)
          drag = { kind: 'rect', start: a }
          overlay.rect = { a, b: a }
        } else if (e.button === 2) deleteLastSessionRoom()
        return
      case 'editRoom':
        return downEditRoom(e, hit, p)
    }

    // ПКМ в обычном режиме — контекстное меню, оно открывается в onContextMenu
    if (e.button !== 0) return

    switch (hit?.kind) {
      case 'pipePoint':
        project.begin()
        drag = { kind: 'pipePoint', id: hit.id, index: hit.index }
        return
      case 'pipe': {
        const pipe = findPipe(doc(), hit.id)!
        if (editor.pipeEditItemId && (pipe.from === editor.pipeEditItemId || pipe.to === editor.pipeEditItemId)) {
          const { index, point: at } = unshiftPipeInsert(pathOf(hit.id), pipe.kind, p, px())
          project.begin()
          project.live((d) => cmd.insertPipePoint(d, hit.id, index, snap(at)))
          drag = { kind: 'pipePoint', id: hit.id, index }
        } else {
          editor.select({ kind: 'item', id: pipe.from })
        }
        return
      }
      case 'itemRotate':
        project.begin()
        drag = { kind: 'itemRotate', id: hit.id }
        overlay.rotating = hit.id
        return
      case 'item': {
        if (editor.selection?.kind !== 'item' || editor.selection.id !== hit.id) editor.select({ kind: 'item', id: hit.id })
        if (editor.tool !== 'multiselect') {
          const item = findItem(doc(), hit.id)!
          project.begin()
          drag = { kind: 'item', id: hit.id, offset: sub(p, item) }
        }
        return
      }
      case 'door': {
        // выделенный проём тянется за тело: скользит по стене или переходит на другую
        const sel = editor.selection
        if (sel?.kind === 'door' && sel.id === hit.id) {
          const door = doc().doors.find((d) => d.id === hit.id)
          if (door) {
            project.begin()
            drag = { kind: 'doorMove', id: hit.id, width: door.width }
          }
        } else editor.select({ kind: 'door', id: hit.id })
        return
      }
      case 'doorEnd':
        if (hit.id) {
          project.begin()
          drag = { kind: 'doorResize', id: hit.id, end: hit.end }
        }
        return
      case 'room':
        if (editor.tool === 'multiselect') {
          if (editor.multi.includes(hit.id)) {
            project.begin()
            drag = { kind: 'rooms', ids: [...editor.multi], start: p, applied: { x: 0, y: 0 } }
          } else {
            startMarquee(p)
          }
          return
        }
        editor.select({ kind: 'room', id: hit.id })
        if (editor.tool === 'move') {
          project.begin()
          drag = { kind: 'rooms', ids: [hit.id], start: p, applied: { x: 0, y: 0 } }
        } else {
          drag = { kind: 'pan', lastX: e.clientX, lastY: e.clientY }
        }
        return
      case 'plan':
        editor.select({ kind: 'plan', floor: hit.floor })
        drag = { kind: 'pan', lastX: e.clientX, lastY: e.clientY }
        return
    }
    editor.select(null)
    if (editor.tool === 'multiselect') startMarquee(p)
    else drag = { kind: 'pan', lastX: e.clientX, lastY: e.clientY }
  }

  function startMarquee(p: Vec2) {
    drag = { kind: 'marquee', start: p }
    overlay.marquee = { a: p, b: p }
  }

  function downEditRoom(e: PointerEvent, hit: Hit, p: Vec2) {
    const roomId = editor.editRoomId!
    const room = findRoom(doc(), roomId)
    if (!room) return editor.resetModes()
    if (hit?.kind === 'vertex' && hit.room === roomId) {
      if (e.button === 2) {
        project.run((d) => {
          cmd.removeVertex(d, roomId, hit.vid)
          cmd.finalizeGeometry(d, [roomId])
        })
        return
      }
      if (e.button === 0) {
        project.begin()
        drag = { kind: 'vertex', room: roomId, vid: hit.vid }
      }
      return
    }
    if (hit?.kind === 'midpoint' && hit.room === roomId && e.button === 0) {
      const n = room.vertices.length
      const a = room.vertices[hit.index]
      const b = room.vertices[(hit.index + 1) % n]
      project.begin()
      drag = { kind: 'edge', room: roomId, ids: [a.id, b.id], orig: [{ ...a }, { ...b }], start: p }
      return
    }
    if (hit?.kind === 'edge' && hit.room === roomId && e.button === 0) {
      const n = room.vertices.length
      const onEdge = closestOnSegment(p, room.vertices[hit.index], room.vertices[(hit.index + 1) % n]).point
      project.begin()
      const vid = project.live((d) => cmd.insertVertex(d, roomId, hit.index, onEdge))
        ? room.vertices[hit.index + 1]?.id
        : null
      if (vid) drag = { kind: 'vertex', room: roomId, vid }
      else {
        project.cancel()
        notify.warning('Нельзя добавить точку на стену с проёмом')
      }
      return
    }
    if (e.button === 0 || e.button === 1) drag = { kind: 'pan', lastX: e.clientX, lastY: e.clientY }
  }

  function pathOf(pipeId: Id): Vec2[] {
    const pipe = findPipe(doc(), pipeId)
    return pipe ? pipePath(doc(), pipe) : []
  }

  function onPointerMove(e: PointerEvent) {
    const p = toWorld(e)
    overlay.cursor = editor.mode === 'drawPolygon' ? snap(p) : p
    overlay.brush = editor.brush && !drag ? brushTarget(p) : null
    if (!drag) return
    const d = drag
    switch (d.kind) {
      case 'brush':
        strokeAt(d, p)
        return
      case 'pan':
        editor.camera.x -= (e.clientX - d.lastX) / editor.camera.zoom
        editor.camera.y -= (e.clientY - d.lastY) / editor.camera.zoom
        d.lastX = e.clientX
        d.lastY = e.clientY
        return
      case 'vertex': {
        const others = roomsOnFloor(doc(), editor.floor).flatMap((r) => r.vertices.filter((v) => v.id !== d.vid))
        const aligned = alignToPoints(snap(p), others, ALIGN_PX * px())
        overlay.guideX = aligned.guideX
        overlay.guideY = aligned.guideY
        project.live((doc) => cmd.setVertex(doc, d.room, d.vid, aligned.point))
        return
      }
      case 'edge': {
        const delta = snapDelta(sub(p, d.start))
        project.live((doc) => {
          cmd.setVertex(doc, d.room, d.ids[0], { x: d.orig[0].x + delta.x, y: d.orig[0].y + delta.y })
          cmd.setVertex(doc, d.room, d.ids[1], { x: d.orig[1].x + delta.x, y: d.orig[1].y + delta.y })
        })
        return
      }
      case 'rooms': {
        const delta = snapDelta(sub(p, d.start))
        const step = sub(delta, d.applied)
        if (step.x || step.y) {
          project.live((doc) => cmd.moveRooms(doc, d.ids, step))
          d.applied = delta
        }
        return
      }
      case 'item':
        project.live((doc) => cmd.moveItem(doc, d.id, snap(sub(p, d.offset))))
        return
      case 'itemRotate': {
        const item = findItem(doc(), d.id)
        if (!item) return
        const angle = rotationToward(item, p, e.shiftKey)
        project.live((doc) => cmd.setItemRotation(doc, d.id, angle))
        return
      }
      case 'pipePoint':
        project.live((doc) => {
          const pipe = findPipe(doc, d.id)
          // вершина трассы index — это вершина index + 1 пути (концы пути — приборы)
          const at = pipe && unshiftPipeVertex(pipePath(doc, pipe), d.index + 1, pipe.kind, p, px())
          if (at) cmd.movePipePoint(doc, d.id, d.index, snap(at))
        })
        return
      case 'marquee':
        overlay.marquee = { a: d.start, b: p }
        return
      case 'rect':
        overlay.rect = { a: d.start, b: snap(p) }
        return
      case 'doorMove':
        if (d.id === null) return moveDoorDraft(p, DOOR_SNAP_PX * px())
        return moveDoor(d.id, d.width, p)
      case 'doorResize':
        if (d.id === null) return resizeDoorDraft(d.end, p)
        return resizeDoor(d.id, d.end, p)
    }
  }

  /** поставленный проём: невалидные промежуточные положения пропускаем — дверь стоит в последнем валидном */
  function moveDoor(id: Id, width: number, p: Vec2) {
    const kind = doc().doors.find((d) => d.id === id)?.kind ?? 'door'
    const pl = findDoorPlacement(doc(), editor.floor, p, width, DOOR_SNAP_PX * px(), {
      autoFit: true,
      ignoreDoorId: id,
      minWidth: minOpeningWidth(kind),
    })
    if (pl?.valid && pl.b) project.live((d) => cmd.updateDoor(d, id, { a: pl.a, b: pl.b!, width: pl.width }))
  }

  function resizeDoor(id: Id, end: -1 | 1, p: Vec2) {
    const door = doc().doors.find((d) => d.id === id)
    if (!door) return
    const r = resizeDoorFromEnd(doc(), door, end, p, minOpeningWidth(door.kind))
    if (r) project.live((d) => cmd.updateDoor(d, id, { a: { ...door.a, t: r.t }, width: r.width }))
  }

  function onPointerUp(e: PointerEvent) {
    const d = drag
    drag = null
    overlay.guideX = overlay.guideY = null
    if (svg.value?.hasPointerCapture(e.pointerId)) svg.value.releasePointerCapture(e.pointerId)
    if (!d) return
    switch (d.kind) {
      case 'brush':
        project.commit()
        // одиночный клик мимо цели — подсказать, куда кликать; при протягивании пропуски молчат
        if (!d.painted && Math.hypot(e.clientX - downScreen.x, e.clientY - downScreen.y) <= 3) brushMiss(brushTarget(toWorld(e)))
        return
      case 'vertex':
      case 'edge':
      case 'rooms':
        project.commit((doc) => {
          const removed = cmd.finalizeGeometry(doc, d.kind === 'rooms' ? d.ids : [d.room])
          if (removed) notify.warning(`Удалено проёмов, которые перестали помещаться: ${removed}`)
        })
        return
      case 'item':
      case 'itemRotate':
      case 'pipePoint':
        overlay.rotating = null
        project.commit()
        return
      case 'doorMove':
      case 'doorResize':
        if (d.id !== null) project.commit()
        return
      case 'marquee': {
        overlay.marquee = null
        const moved = Math.hypot(e.clientX - downScreen.x, e.clientY - downScreen.y) > 3
        if (moved) marqueeSelect(d.start, toWorld(e))
        else editor.multi = []
        return
      }
      case 'rect':
        overlay.rect = null
        finishRect(d.start, snap(toWorld(e)))
        return
    }
  }

  function onWheel(e: WheelEvent) {
    const before = toWorld(e)
    const factor = Math.exp(-e.deltaY * 0.0015)
    editor.camera.zoom = Math.min(2000, Math.max(5, editor.camera.zoom * factor))
    const after = toWorld(e)
    editor.camera.x += before.x - after.x
    editor.camera.y += before.y - after.y
  }

  // ─── Перетаскивание из палитры ─────────────────────────────────────────

  function overCanvas(e: PointerEvent): boolean {
    const r = svg.value?.getBoundingClientRect()
    return !!r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
  }

  function onPlacingMove(e: PointerEvent) {
    const placing = editor.placing
    if (!placing) return
    if (!overCanvas(e)) {
      overlay.door = null
      overlay.item = null
      return
    }
    const p = toWorld(e)
    if (placing.kind === 'door') {
      overlay.door = previewDoor(p, DOOR_SNAP_PX * px(), placing.opening)
    } else {
      const sp = snap(p)
      overlay.item = { type: placing.type, p: sp, valid: !!roomAt(doc(), editor.floor, sp) }
    }
  }

  function onPlacingUp(e: PointerEvent) {
    const placing = editor.placing
    if (!placing) return
    editor.placing = null
    const door = overlay.door
    const item = overlay.item
    overlay.door = null
    overlay.item = null
    if (!overCanvas(e)) return
    const floor = editor.floor
    if (placing.kind === 'door') {
      // на стене появляется черновик: его можно подвинуть и подогнать, в документ — по «Применить»
      if (!door) return notify.warning('Проём ставится на стену помещения')
      startDoorDraft(door, placing.opening)
    } else if (item) {
      const created = project.run((d) => cmd.placeItem(d, placing.type, floor, item.p))
      if (created) editor.select({ kind: 'item', id: created.id })
    }
  }

  // ─── Клавиатура ────────────────────────────────────────────────────────

  const pressed = new Set<string>()
  let raf = 0
  let lastFrame = 0

  function isTyping(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
  }

  function onKeyDown(e: KeyboardEvent) {
    // пока открыт диалог, горячие клавиши холста не работают (Enter в диалоге ≠ «сомкнуть контур»)
    if (isTyping(e) || promptState.open || document.querySelector('.p-dialog-mask') || editor.view !== '2d') return
    const ctrl = e.ctrlKey || e.metaKey
    const code = e.code
    if (ctrl && code === 'KeyZ') {
      e.preventDefault()
      if (e.shiftKey) project.redo()
      else project.undo()
      pruneSelection()
      return
    }
    if (ctrl && code === 'KeyY') {
      e.preventDefault()
      project.redo()
      pruneSelection()
      return
    }
    if (editor.doorDraft) {
      if (code === 'Enter') return applyDoorDraft()
      if (code === 'Escape' || code === 'Delete' || code === 'Backspace') return cancelDoorDraft()
    }
    if (code === 'Escape') {
      if (editor.pipeEditItemId) editor.pipeEditItemId = null
      else if (editor.placing) {
        editor.placing = null
        overlay.door = overlay.item = null
      } else if (editor.mode !== 'idle') cancelDrawing()
      else if (editor.brush) stopBrush()
      else editor.select(null)
      return
    }
    if (code === 'Enter') {
      if (editor.mode === 'drawPolygon') return closeContour()
      // «Готово» в правке контура, «Зафиксировать» в правке трасс
      if (editor.mode === 'editRoom') return cancelDrawing()
      if (editor.pipeEditItemId) return void (editor.pipeEditItemId = null)
      return
    }
    if (code === 'Delete' || code === 'Backspace') return deleteSelection()
    if (!ctrl && !e.altKey && shortcut(code, e.shiftKey)) {
      e.preventDefault()
      return
    }
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code) && !ctrl) {
      pressed.add(code)
      if (!raf) {
        lastFrame = performance.now()
        raf = requestAnimationFrame(panFrame)
      }
    }
  }

  /**
   * Угол прибора, при котором его передняя сторона смотрит на курсор.
   * Перед — локальная +Y; после rotate(θ) по часовой она указывает в (−sin θ, cos θ).
   * Рядом с кратными 45° угол прилипает, с Shift — шаг 15°.
   */
  function rotationToward(center: Vec2, p: Vec2, shift: boolean): number {
    const deg = (Math.atan2(-(p.x - center.x), p.y - center.y) * 180) / Math.PI
    if (shift) return Math.round(deg / 15) * 15
    const near = Math.round(deg / 45) * 45
    return Math.abs(deg - near) <= ROTATE_SNAP_DEG ? near : Math.round(deg)
  }

  /** одиночные клавиши (подписи — ui/hotkeys.ts); true — клавиша обработана */
  function shortcut(code: string, shift: boolean): boolean {
    // во время перетаскивания, рисования и расстановки буквы не перехватываем
    if (drag || editor.mode !== 'idle' || editor.placing || editor.doorDraft) return false
    const sel = editor.selection
    const tools: Record<string, Tool> = { KeyV: 'select', KeyG: 'multiselect', KeyM: 'move' }
    if (tools[code]) {
      editor.setTool(tools[code])
      return true
    }
    const digit = /^Digit(\d)$/.exec(code)?.[1]
    if (digit !== undefined && Number(digit) < FLOOR_COUNT) {
      editor.setFloor(Number(digit))
      fitFloor()
      return true
    }
    switch (code) {
      case 'KeyF':
        fitFloor()
        return true
      case 'KeyP':
        editor.startDrawing('drawPolygon')
        return true
      case 'KeyB':
        editor.startDrawing('drawRect')
        return true
      case 'KeyR':
        if (sel?.kind !== 'item') return false
        project.run((d) => cmd.rotateItem(d, sel.id, shift ? -90 : 90))
        return true
      case 'KeyE':
        if (sel?.kind === 'room') editor.startEditRoom(sel.id)
        else if (sel?.kind === 'item' && doc().pipes.some((p) => p.from === sel.id || p.to === sel.id))
          editor.pipeEditItemId = sel.id
        else return false
        return true
    }
    return false
  }

  function onKeyUp(e: KeyboardEvent) {
    pressed.delete(e.code)
  }

  function panFrame(t: number) {
    const dt = (t - lastFrame) / 1000
    lastFrame = t
    const k = (PAN_KEYS_SPEED * dt) / editor.camera.zoom
    if (pressed.has('KeyW') || pressed.has('ArrowUp')) editor.camera.y -= k
    if (pressed.has('KeyS') || pressed.has('ArrowDown')) editor.camera.y += k
    if (pressed.has('KeyA') || pressed.has('ArrowLeft')) editor.camera.x -= k
    if (pressed.has('KeyD') || pressed.has('ArrowRight')) editor.camera.x += k
    raf = pressed.size ? requestAnimationFrame(panFrame) : 0
  }

  /** показать весь этаж — в свободной области между панелями, которые лежат поверх плана */
  function fitFloor() {
    const rooms = roomsOnFloor(doc(), editor.floor)
    const rect = svg.value?.getBoundingClientRect()
    if (!rooms.length || !rect) return
    const { left, right } = editor.stageInsets
    const freeW = Math.max(100, rect.width - left - right)
    const b = bbox(rooms.flatMap((r) => r.vertices))
    const w = Math.max(1, b.maxX - b.minX)
    const h = Math.max(1, b.maxY - b.minY)
    const zoom = Math.min(2000, Math.max(5, 0.8 * Math.min(freeW / w, rect.height / h)))
    editor.camera.zoom = zoom
    // центр камеры — середина svg; сдвигаем, чтобы середина этажа пришлась на середину свободной области
    editor.camera.x = (b.minX + b.maxX) / 2 - (left - right) / 2 / zoom
    editor.camera.y = (b.minY + b.maxY) / 2
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('pointermove', onPlacingMove)
    window.addEventListener('pointerup', onPlacingUp)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('pointermove', onPlacingMove)
    window.removeEventListener('pointerup', onPlacingUp)
    cancelAnimationFrame(raf)
  })

  return {
    overlay,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onContextMenu,
    onWheel,
    closeContour,
    cancelDrawing,
    stopBrush,
    fitFloor,
  }
}
