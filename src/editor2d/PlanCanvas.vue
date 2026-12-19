<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { CATALOG, catalogEntry, WATER_KIND_COLOR } from '../core/catalog'
import { doorGeometry, openingClearances } from '../core/geometry/doors'
import { wallPolygons } from '../core/geometry/walls'
import { edgeMaterial, massMaterial, segmentSides, wallMasses, wallSegments } from '../core/geometry/wallSegments'
import type { PolygonWithHoles } from '../core/geometry/walls'
import { findMaterial, MATERIALS } from '../core/materials'
import { itemClearances } from '../core/geometry/itemClearances'
import { centroid, outwardNormal, signedArea } from '../core/geometry/polygon'
import { add, dist, lerp, mul, norm, perp, rotate, sub } from '../core/geometry/vec'
import type { OpeningKind, Room, Vec2 } from '../core/model'
import { pipeEnds, pipePath, pipeRunFloor, riserPoint } from '../core/pipes/routing'
import { roomArea, roomAt } from '../core/queries'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { useCanvasController } from './controller'
import DimLine from './DimLine.vue'
import { applyDoorDraft, cancelDoorDraft } from './doorDraft'
import { drawnPipePath } from './pipeOffset'
import { itemIconUrl, publicUrl } from '../ui/itemIcons'
import KeyButton from '../ui/KeyButton.vue'
import { clearPerfSource, setPerfSource, type PerfSource } from '../ui/perf'
import { tokenVar } from '../ui/tokens'

const editor = useEditorStore()
const project = useProjectStore()
const svg = ref<SVGSVGElement | null>(null)
const host = ref<HTMLDivElement | null>(null)
const size = ref({ w: 800, h: 600 })
const ctl = useCanvasController(svg)
const overlay = ctl.overlay

/** счётчик производительности: на плане главная нагрузка — число элементов SVG */
const perfSource: PerfSource = () => [
  {
    label: 'Элементов SVG',
    value: (svg.value?.querySelectorAll('*').length ?? 0).toLocaleString('ru-RU'),
    hint: 'Сколько элементов сейчас нарисовано на плане',
  },
  { label: 'Масштаб', value: `${Math.round(editor.camera.zoom)} px/м` },
]

let ro: ResizeObserver | null = null
onMounted(() => {
  setPerfSource(perfSource)
  ro = new ResizeObserver(([entry]) => {
    size.value = { w: entry.contentRect.width, h: entry.contentRect.height }
  })
  ro.observe(host.value!)
})
onBeforeUnmount(() => {
  ro?.disconnect()
  clearPerfSource(perfSource)
})

defineExpose({ fitFloor: ctl.fitFloor })

const doc = computed(() => project.doc)
/** размер одного экранного пикселя в метрах */
const k = computed(() => 1 / editor.camera.zoom)
const view = computed(() => {
  const { x, y, zoom } = editor.camera
  const w = size.value.w / zoom
  const h = size.value.h / zoom
  return { x: x - w / 2, y: y - h / 2, w, h }
})
const viewBox = computed(() => `${view.value.x} ${view.value.y} ${view.value.w} ${view.value.h}`)

// ─── Сетка ───────────────────────────────────────────────────────────────
const GRID_STEPS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10]
const gridMinor = computed(() => GRID_STEPS.find((s) => s * editor.camera.zoom >= 14) ?? 10)
const gridMajor = computed(() => (gridMinor.value < 1 ? 1 : gridMinor.value * 5))

// ─── Данные этажа ────────────────────────────────────────────────────────
const pts = (vs: Vec2[]) => vs.map((p) => `${p.x},${p.y}`).join(' ')

const floorRooms = computed(() =>
  doc.value.rooms
    .filter((r) => r.floor === editor.floor)
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'outline' ? -1 : 1)),
)
const ghostRooms = computed(() => doc.value.rooms.filter((r) => r.floor === editor.floor - 1))
const floorItems = computed(() => doc.value.items.filter((i) => i.floor === editor.floor))
const ghostItems = computed(() => doc.value.items.filter((i) => i.floor === editor.floor - 1))
const plan = computed(() => {
  const p = doc.value.floors[editor.floor]?.plan ?? null
  return p && p.visible && editor.layers.plans ? p : null
})
const planHref = computed(() => (plan.value ? project.assets[plan.value.assetId] : undefined))

const doors = computed(() =>
  doc.value.doors
    .filter((d) => d.floor === editor.floor)
    .map((d) => {
      const g = doorGeometry(doc.value, d, 0)
      // у окна — линия стекла по середине толщины стены
      const glass = g && d.kind === 'window' ? [lerp(g.quad[0], g.quad[3], 0.5), lerp(g.quad[1], g.quad[2], 0.5)] : null
      return { door: d, g, glass }
    })
    .filter((x) => x.g),
)

/** Стены над планом полупрозрачные, при рисовании контуров — почти прозрачные: план должен читаться */
const wallsOpacity = computed(() => {
  if (editor.mode === 'drawPolygon' || editor.mode === 'drawRect' || editor.mode === 'editRoom') return 0.12
  return plan.value ? 0.45 : 1
})

function isRoomSelected(room: Room): boolean {
  const sel = editor.selection
  return (sel?.kind === 'room' && sel.id === room.id) || editor.multi.includes(room.id)
}

const hasRooms = computed(() => floorRooms.value.some((r) => r.kind === 'room'))

/** холст под стенами — прозрачная область попадания; пустой холст — светлая заливка */
function roomFill(room: Room): number {
  if (room.kind === 'room') return 0.3
  return hasRooms.value ? 0 : 0.15
}

/** Стены = холст минус помещения и проёмы (как в 3D). Пока помещений нет, стены не рисуем. */
const wallPath = computed(() => {
  if (!hasRooms.value) return ''
  return wallPolygons(doc.value, editor.floor)
    .flatMap((poly) => poly.map((ring) => 'M' + ring.map((p) => `${p.x},${p.y}`).join('L') + 'Z'))
    .join(' ')
})

// ─── Материалы ───────────────────────────────────────────────────────────
const wallMaterials = MATERIALS.filter((m) => m.surfaces.includes('wall'))
const floorMaterials = MATERIALS.filter((m) => m.surfaces.includes('floor'))

/** полигон с дырками → путь SVG (рисуется с fill-rule="evenodd") */
const ringsPath = (poly: PolygonWithHoles) => poly.map((ring) => 'M' + ring.map((p) => `${p.x},${p.y}`).join('L') + 'Z').join(' ')

/**
 * Стены с материалом — штриховка материала поверх общей, обрезанная по стенам (проёмы остаются).
 * У наружной стены полоса целиком по стороне комнаты, у перегородки — по половине на каждую комнату;
 * углы и стыки берут материал соседей.
 */
const wallFills = computed(() => {
  if (!editor.layers.textures || !hasRooms.value) return []
  const segments = wallSegments(doc.value, editor.floor)
  const fills = [
    ...segments.flatMap((seg, i) =>
      segmentSides(seg).map((side, j) => ({
        key: `s${i}-${j}`,
        d: ringsPath([side.polygon]),
        material: findMaterial(edgeMaterial(doc.value, side.edge)),
      })),
    ),
    ...wallMasses(doc.value, editor.floor, segments).map((mass, i) => ({
      key: `m${i}`,
      d: ringsPath(mass.polygon),
      material: findMaterial(massMaterial(doc.value, mass, segments)),
    })),
  ]
  return fills.filter((x) => x.material?.surfaces.includes('wall'))
})

/** полы с материалом: текстура в настоящем масштабе поверх цвета помещения */
const floorFills = computed(() =>
  editor.layers.textures
    ? floorRooms.value.filter((r) => r.kind === 'room' && findMaterial(r.floorMaterial)?.surfaces.includes('floor'))
    : [],
)

/** подсветка того, что покрасит кисть */
const brushRoom = computed(() => {
  const t = overlay.brush
  return t?.kind === 'floor' ? floorRooms.value.find((r) => r.id === t.roomId) : undefined
})

const emptyOutline = computed(() => {
  if (hasRooms.value) return null
  const o = floorRooms.value.find((r) => r.kind === 'outline')
  return o ? centroid(o.vertices) : null
})

const roomLabels = computed(() =>
  floorRooms.value
    .filter((r) => r.kind === 'room')
    .map((r) => ({ id: r.id, c: centroid(r.vertices), name: r.name, area: roomArea(r) })),
)

/** подписи длин стен: у обычных комнат всегда, у холста — когда выделен */
const edgeLabels = computed(() => {
  const out: { key: string; x: number; y: number; text: string; angle: number }[] = []
  for (const r of floorRooms.value) {
    if (r.kind === 'outline' && !isRoomSelected(r) && editor.editRoomId !== r.id) continue
    const n = r.vertices.length
    for (let i = 0; i < n; i++) {
      const a = r.vertices[i]
      const b = r.vertices[(i + 1) % n]
      const l = dist(a, b)
      if (l * editor.camera.zoom < 40) continue
      const mid = lerp(a, b, 0.5)
      const nrm = outwardNormal(r.vertices, i)
      // подпись внутри комнаты, у холста — снаружи
      const off = mul(nrm, (r.kind === 'outline' ? 10 : -10) * k.value)
      let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
      if (angle > 90) angle -= 180
      if (angle < -90) angle += 180
      out.push({ key: `${r.id}-${i}`, ...add(mid, off), text: `${l.toFixed(2)} м`, angle })
    }
  }
  return out
})

// ─── Проём: черновик и выделенный ────────────────────────────────────────
interface DoorEdit {
  /** null — черновик */
  id: string | null
  quad: Vec2[]
  ends: { end: -1 | 1; p: Vec2 }[]
  label: Vec2
  width: number
  valid: boolean
  reason?: string
  exterior: boolean
  /** «120 см, окно», «90 см, входной» */
  caption: string
}

const doorEdit = computed<DoorEdit | null>(() => {
  const draft = editor.doorDraft
  if (draft && draft.floor === editor.floor) {
    const pl = draft.placement
    const g = pl.valid && pl.b ? doorGeometry(doc.value, { a: pl.a, b: pl.b, width: pl.width }, 0) : null
    const centerB = g?.centerB ?? pl.center
    // без парного ребра превью — отрезок на стене; рисуем его тонким прямоугольником
    const quad = g ? g.quad : thinQuad(pl.quad[0], pl.quad[1])
    return frame(null, pl.center, centerB, pl.along, pl.width, quad, pl.valid, pl.reason, pl.exterior, draft.opening)
  }
  const sel = editor.selection
  if (sel?.kind !== 'door') return null
  const door = doc.value.doors.find((d) => d.id === sel.id)
  const g = door ? doorGeometry(doc.value, door, 0) : null
  if (!door || !g) return null
  const exterior = doc.value.rooms.find((r) => r.id === door.b.roomId)?.kind === 'outline'
  return frame(door.id, g.centerA, g.centerB, g.along, door.width, g.quad, true, undefined, exterior, door.kind)
})

function thinQuad(a: Vec2, b: Vec2): Vec2[] {
  const n = mul(norm(perp(sub(b, a))), 4 * k.value)
  return [add(a, n), add(b, n), sub(b, n), sub(a, n)]
}

function frame(
  id: string | null,
  centerA: Vec2,
  centerB: Vec2,
  along: Vec2,
  width: number,
  quad: Vec2[],
  valid: boolean,
  reason: string | undefined,
  exterior: boolean,
  kind: OpeningKind,
): DoorEdit {
  const mid = lerp(centerA, centerB, 0.5)
  const half = mul(along, width / 2)
  const across = norm(perp(along))
  return {
    id,
    quad,
    ends: [
      { end: -1, p: sub(mid, half) },
      { end: 1, p: add(mid, half) },
    ],
    // подпись — за стеной, со стороны ребра b: внутри помещения она налезала бы на размер стены
    label: add(centerB, mul(dist(centerA, centerB) > 1e-6 ? norm(sub(centerB, centerA)) : across, 14 * k.value)),
    width,
    valid,
    reason,
    exterior,
    caption: `${Math.round(width * 100)} см${kind === 'window' ? ', окно' : exterior ? ', входной' : ''}`,
  }
}

/** размерная линия на плане (рисует DimLine.vue) */
interface Dim {
  key: string
  from: Vec2
  to: Vec2
  side: Vec2
  text: string
  /** сдвиг линии от измеряемого места, px (по умолчанию 6) */
  offsetPx?: number
}
const cm = (m: number) => `${Math.round(m * 100)} см`
const meters = (m: number) => `${m.toFixed(2)} м`

/** расстояния от краёв проёма до углов стены или соседних проёмов — пока проём ставят или двигают */
const doorClearances = computed(() => {
  const draft = editor.doorDraft
  const sel = editor.selection
  const preview = overlay.door
  let cs: ReturnType<typeof openingClearances> = []
  if (draft && draft.floor === editor.floor) {
    const pl = draft.placement
    if (pl.valid && pl.b) cs = openingClearances(doc.value, { a: pl.a, b: pl.b, width: pl.width })
  } else if (preview) {
    if (preview.valid && preview.b) cs = openingClearances(doc.value, { a: preview.a, b: preview.b, width: preview.width })
  } else if (sel?.kind === 'door') {
    const door = doc.value.doors.find((d) => d.id === sel.id)
    if (door) cs = openingClearances(doc.value, door, door.id)
  }
  return cs.map((c, i): Dim => ({ key: `door${i}`, ...c, text: cm(c.length) }))
})

const editRoom = computed(() => floorRooms.value.find((r) => r.id === editor.editRoomId) ?? null)
const editMidpoints = computed(() => {
  const r = editRoom.value
  if (!r) return []
  const n = r.vertices.length
  return r.vertices.map((a, i) => lerp(a, r.vertices[(i + 1) % n], 0.5))
})

// ─── Трубы ───────────────────────────────────────────────────────────────
const pipes = computed(() => {
  if (!editor.layers.pipes) return []
  const out = []
  for (const pipe of doc.value.pipes) {
    const ends = pipeEnds(doc.value, pipe)
    if (!ends) continue
    const runFloor = pipeRunFloor(doc.value, pipe)
    const touches = ends.from.floor === editor.floor || ends.to.floor === editor.floor
    if (runFloor !== editor.floor && !touches) continue
    // параллельные трубы разных типов рисуем рядом
    const path = drawnPipePath(pipePath(doc.value, pipe), pipe.kind, k.value)
    const editing = editor.pipeEditItemId === pipe.from || editor.pipeEditItemId === pipe.to
    const sel = editor.selection
    out.push({
      pipe,
      path,
      color: tokenVar(WATER_KIND_COLOR[pipe.kind]),
      faded: runFloor !== editor.floor,
      riser: riserPoint(doc.value, pipe),
      editing,
      // труба выделенного прибора — поверх приборов бежит пунктир по ходу воды
      flowing: sel?.kind === 'item' && (sel.id === pipe.from || sel.id === pipe.to),
      // ручки — на нарисованной линии: вершины трассы без концов пути (приборов)
      points: editing ? path.slice(1, -1) : [],
    })
  }
  return out
})

// ─── Приборы ─────────────────────────────────────────────────────────────
/** вид прибора на плане: габарит — свой у прибора, у превью из палитры — стандартный */
const itemView = (it: { type: string; width?: number; depth?: number }) => {
  const e = catalogEntry(it.type)
  const w = it.width ?? e.width
  const d = it.depth ?? e.depth
  return { w, d, color: tokenVar(e.colorToken), short: e.short, icon: 0.7 * Math.min(w, d) }
}
const isItemSelected = (id: string) => editor.selection?.kind === 'item' && editor.selection.id === id
/** ручка поворота — на таком расстоянии от передней стороны, px */
const ROTATE_HANDLE_PX = 24
/** стрелка направления у передней стороны (локальные координаты прибора: перед — +Y) */
function frontArrow(d: number): Vec2[] {
  const a = 5 * k.value
  const y = d / 2 + 1.5 * k.value
  return [
    { x: -a, y },
    { x: a, y },
    { x: 0, y: y + 1.2 * a },
  ]
}
/** точка впереди прибора на расстоянии dist от центра — по направлению его передней стороны */
function frontPoint(rotation: number, dist: number): { x: number; y: number } {
  const r = (rotation * Math.PI) / 180
  return { x: -Math.sin(r) * dist, y: Math.cos(r) * dist }
}

const itemPreview = computed(() => {
  const it = overlay.item
  if (!it) return null
  return { ...it, ...itemView(it) }
})

/**
 * Размерные линии прибора — у превью из палитры и у выделенного:
 * расстояния от сторон до стен помещения и габарит (ширина — у спинки, глубина — справа;
 * у переда стоят стрелка и ручка поворота).
 */
const itemDims = computed<Dim[]>(() => {
  const preview = overlay.item
  const sel = editor.selection
  let src: { type: string; x: number; y: number; rotation: number; width?: number; depth?: number } | null = null
  let room: Room | undefined
  if (preview) {
    src = { type: preview.type, x: preview.p.x, y: preview.p.y, rotation: 0 }
    room = roomAt(doc.value, editor.floor, preview.p)
  } else if (sel?.kind === 'item') {
    const it = floorItems.value.find((i) => i.id === sel.id)
    if (it) {
      src = it
      room = doc.value.rooms.find((r) => r.id === it.roomId)
    }
  }
  if (!src) return []
  const { w, d } = itemView(src)
  const c = { x: src.x, y: src.y }
  const rot = src.rotation
  const dims: Dim[] = []
  // до стен — только внутри помещения (над холстом стены считать не от чего)
  if (room?.kind === 'room') {
    itemClearances(room.vertices, c, rot, w, d).forEach((cl, i) =>
      dims.push({ key: `wall${i}`, ...cl, text: cm(cl.length), offsetPx: 0 }),
    )
  }
  const at = (p: Vec2) => add(c, rotate(p, rot))
  dims.push({
    key: 'width',
    from: at({ x: -w / 2, y: -d / 2 }),
    to: at({ x: w / 2, y: -d / 2 }),
    side: rotate({ x: 0, y: -1 }, rot),
    text: cm(w),
    offsetPx: 10,
  })
  dims.push({
    key: 'depth',
    from: at({ x: w / 2, y: -d / 2 }),
    to: at({ x: w / 2, y: d / 2 }),
    side: rotate({ x: 1, y: 0 }, rot),
    text: cm(d),
    offsetPx: 10,
  })
  return dims
})

// ─── Рисование ───────────────────────────────────────────────────────────
const drawPreview = computed(() => {
  const ps = editor.drawPoints
  const c = overlay.cursor
  if (editor.mode !== 'drawPolygon' || !ps.length) return null
  const line = c ? [...ps, c] : ps
  // размеры — снаружи будущего контура: сторону берём по направлению обхода
  const outward = line.length >= 3 && signedArea(line) > 0 ? -1 : 1
  const dims: Dim[] = []
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const len = dist(a, b)
    if (len < 1e-3) continue
    dims.push({ key: `seg${i}`, from: a, to: b, side: mul(norm(perp(sub(b, a))), outward), text: meters(len), offsetPx: 10 })
  }
  return { line, last: ps[ps.length - 1], cursor: c, dims }
})

const rectPreview = computed(() => {
  const r = overlay.rect
  if (!r) return null
  const x = Math.min(r.a.x, r.b.x)
  const y = Math.min(r.a.y, r.b.y)
  const w = Math.abs(r.b.x - r.a.x)
  const h = Math.abs(r.b.y - r.a.y)
  const dims: Dim[] = []
  if (w > 1e-3) dims.push({ key: 'w', from: { x, y }, to: { x: x + w, y }, side: { x: 0, y: -1 }, text: meters(w), offsetPx: 10 })
  if (h > 1e-3) dims.push({ key: 'h', from: { x, y }, to: { x, y: y + h }, side: { x: -1, y: 0 }, text: meters(h), offsetPx: 10 })
  // площадь — по центру, если помещается на экране
  const showArea = w * editor.camera.zoom > 70 && h * editor.camera.zoom > 24
  return { x, y, w, h, dims, area: showArea ? `${(w * h).toFixed(2)} м²` : null }
})

const marquee = computed(() => {
  const m = overlay.marquee
  if (!m) return null
  return { x: Math.min(m.a.x, m.b.x), y: Math.min(m.a.y, m.b.y), w: Math.abs(m.b.x - m.a.x), h: Math.abs(m.b.y - m.a.y) }
})

const hint = computed(() => {
  if (editor.brush)
    return 'Ведите кистью по стенам и полам: стена красится со стороны комнаты, пол — у помещения. Средняя кнопка — двигать план. ПКМ или Esc — убрать кисть'
  if (editor.mode === 'drawPolygon')
    return 'ЛКМ — поставить точку, ПКМ — убрать последнюю, клик по первой точке — сомкнуть контур'
  if (editor.mode === 'drawRect') return 'Растяните прямоугольник ЛКМ. ПКМ — удалить последний созданный'
  if (editor.mode === 'editRoom')
    return 'Тяните вершины и середины стен. Клик по стене — новая точка, ПКМ по точке — удалить'
  if (editor.pipeEditItemId) return 'Клик по трубе — новая точка трассы, тяните точки, ПКМ по точке — удалить'
  if (editor.doorDraft)
    return editor.doorDraft.placement.valid
      ? 'Тяните проём вдоль стены или на другую стену, за края — ширина'
      : `${editor.doorDraft.placement.reason ?? 'Здесь нельзя поставить проём'}. Перетащите проём на другую стену`
  if (doorEdit.value) return 'Тяните проём вдоль стены или на другую стену, за края — ширина'
  return ''
})

const cursorClass = computed(() => {
  if (editor.mode === 'drawPolygon' || editor.mode === 'drawRect' || editor.brush) return 'crosshair'
  if (editor.tool === 'move') return 'move'
  return ''
})
</script>

<template>
  <div ref="host" class="host" @contextmenu.prevent>
    <svg
      ref="svg"
      class="svg"
      :class="cursorClass"
      :viewBox="viewBox"
      :style="{ '--k': k }"
      preserveAspectRatio="none"
      @pointerdown="ctl.onPointerDown"
      @pointermove="ctl.onPointerMove"
      @pointerup="ctl.onPointerUp"
      @contextmenu="ctl.onContextMenu"
      @wheel.prevent="ctl.onWheel"
    >
      <defs>
        <pattern id="grid-minor" :width="gridMinor" :height="gridMinor" patternUnits="userSpaceOnUse">
          <path :d="`M ${gridMinor} 0 L 0 0 0 ${gridMinor}`" class="grid-minor" />
        </pattern>
        <pattern id="grid-major" :width="gridMajor" :height="gridMajor" patternUnits="userSpaceOnUse">
          <rect :width="gridMajor" :height="gridMajor" fill="url(#grid-minor)" />
          <path :d="`M ${gridMajor} 0 L 0 0 0 ${gridMajor}`" class="grid-major" />
        </pattern>
        <!-- штриховка стен: шаг постоянный на экране -->
        <pattern
          id="wall-hatch"
          :width="7 * k"
          :height="7 * k"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect :width="7 * k" :height="7 * k" class="hatch-bg" />
          <line x1="0" y1="0" x2="0" :y2="7 * k" class="hatch-line" :stroke-width="1.5 * k" />
        </pattern>
        <!-- штриховка материалов стен (по мотивам ГОСТ 2.306): шаг постоянный на экране -->
        <pattern
          v-for="m in wallMaterials"
          :id="`mat-wall-${m.key}`"
          :key="m.key"
          :width="8 * k"
          :height="8 * k"
          patternUnits="userSpaceOnUse"
          :patternTransform="m.hatch === 'concrete' || m.hatch === 'aerated' ? undefined : 'rotate(45)'"
          :style="{ '--mat': tokenVar(m.colorToken) }"
        >
          <rect :width="8 * k" :height="8 * k" class="mat-bg" />
          <line v-if="m.hatch === 'brick'" x1="0" y1="0" x2="0" :y2="8 * k" class="mat-line" :stroke-width="1.2 * k" />
          <line
            v-if="m.hatch === 'brick'"
            :x1="4 * k"
            y1="0"
            :x2="4 * k"
            :y2="8 * k"
            class="mat-line"
            :stroke-width="1.2 * k"
          />
          <template v-if="m.hatch === 'concrete'">
            <circle :cx="2 * k" :cy="2 * k" :r="0.8 * k" class="mat-dot" />
            <path :d="`M ${5 * k} ${7 * k} l ${2 * k} 0 l ${-1 * k} ${-1.8 * k} Z`" class="mat-dot" />
          </template>
          <template v-if="m.hatch === 'aerated'">
            <circle :cx="2 * k" :cy="2 * k" :r="0.7 * k" class="mat-dot" />
            <circle :cx="6 * k" :cy="6 * k" :r="0.7 * k" class="mat-dot" />
          </template>
          <path
            v-if="m.hatch === 'timber'"
            :d="`M 0 ${4 * k} Q ${2 * k} ${1 * k} ${4 * k} ${4 * k} T ${8 * k} ${4 * k}`"
            class="mat-line"
            fill="none"
            :stroke-width="1 * k"
          />
        </pattern>
        <!-- текстура пола в настоящем масштабе; пока картинка грузится — цвет материала -->
        <pattern
          v-for="m in floorMaterials"
          :id="`mat-floor-${m.key}`"
          :key="m.key"
          :width="m.tileSize"
          :height="m.tileSize"
          patternUnits="userSpaceOnUse"
        >
          <rect :width="m.tileSize" :height="m.tileSize" :style="{ fill: tokenVar(m.colorToken) }" />
          <image :href="publicUrl(m.texture)" :width="m.tileSize" :height="m.tileSize" preserveAspectRatio="none" />
        </pattern>
        <clipPath id="walls-clip">
          <path :d="wallPath" clip-rule="evenodd" />
        </clipPath>
        <!-- иконки приборов: белый рисунок как маска, цвет задаёт заливка -->
        <mask v-for="e in CATALOG" :id="`item-icon-${e.key}`" :key="e.key" maskContentUnits="objectBoundingBox">
          <image :href="itemIconUrl(e.key)" width="1" height="1" preserveAspectRatio="xMidYMid meet" />
        </mask>
      </defs>
      <rect :x="view.x" :y="view.y" :width="view.w" :height="view.h" fill="url(#grid-major)" />
      <line :x1="view.x" :x2="view.x + view.w" y1="0" y2="0" class="axis" />
      <line :y1="view.y" :y2="view.y + view.h" x1="0" x2="0" class="axis" />

      <!-- план-подложка -->
      <g v-if="plan && planHref && editor.layers.plans" :transform="`translate(${plan.x} ${plan.y}) rotate(${plan.rotation})`">
        <image
          :href="planHref"
          :x="(-plan.widthPx * plan.metersPerPixel) / 2"
          :y="(-plan.heightPx * plan.metersPerPixel * plan.scaleY) / 2"
          :width="plan.widthPx * plan.metersPerPixel"
          :height="plan.heightPx * plan.metersPerPixel * plan.scaleY"
          :opacity="plan.opacity"
          preserveAspectRatio="none"
          data-hit="plan"
          :data-floor="editor.floor"
        />
        <rect
          v-if="editor.selection?.kind === 'plan'"
          :x="(-plan.widthPx * plan.metersPerPixel) / 2"
          :y="(-plan.heightPx * plan.metersPerPixel * plan.scaleY) / 2"
          :width="plan.widthPx * plan.metersPerPixel"
          :height="plan.heightPx * plan.metersPerPixel * plan.scaleY"
          class="selected-outline"
          fill="none"
        />
      </g>

      <!-- нижний этаж «призраком» -->
      <g class="ghost">
        <polygon v-for="r in ghostRooms" :key="r.id" :points="pts(r.vertices)" :fill="r.color" />
        <g v-for="it in ghostItems" :key="it.id" :transform="`translate(${it.x} ${it.y}) rotate(${it.rotation})`">
          <rect
            :x="-itemView(it).w / 2"
            :y="-itemView(it).d / 2"
            :width="itemView(it).w"
            :height="itemView(it).d"
            :style="{ fill: itemView(it).color }"
          />
        </g>
      </g>

      <!-- помещения -->
      <polygon
        v-for="r in floorRooms"
        :key="r.id"
        :points="pts(r.vertices)"
        :fill="r.color"
        :fill-opacity="roomFill(r)"
        :style="{ stroke: isRoomSelected(r) ? 'var(--accent)' : r.kind === 'outline' ? 'var(--plan-wall-stroke)' : r.color }"
        class="room"
        :class="{ 'is-outline': r.kind === 'outline', selected: isRoomSelected(r) }"
        data-hit="room"
        :data-id="r.id"
      />

      <!-- материал пола поверх цвета помещения; клики проходят к помещению -->
      <polygon
        v-for="r in floorFills"
        :key="`floor-${r.id}`"
        :points="pts(r.vertices)"
        :fill="`url(#mat-floor-${r.floorMaterial})`"
        class="floor-fill"
      />

      <!-- стены: холст минус помещения и проёмы; клики проходят к холсту под ними -->
      <path v-if="wallPath" :d="wallPath" class="walls" fill-rule="evenodd" :opacity="wallsOpacity" />
      <g v-if="wallFills.length && wallPath" clip-path="url(#walls-clip)" class="wall-fills" :opacity="wallsOpacity">
        <path
          v-for="w in wallFills"
          :key="w.key"
          :d="w.d"
          fill-rule="evenodd"
          :fill="`url(#mat-wall-${w.material!.key})`"
        />
      </g>

      <!-- что покрасит кисть -->
      <g v-if="editor.brush && overlay.brush" class="brush-target" :class="{ same: overlay.brush.same }">
        <template v-if="overlay.brush.kind === 'wall' || overlay.brush.kind === 'joint'">
          <path v-for="(poly, i) in overlay.brush.polygons" :key="i" :d="ringsPath(poly)" fill-rule="evenodd" />
        </template>
        <polygon v-else-if="brushRoom" :points="pts(brushRoom.vertices)" />
      </g>
      <text
        v-if="emptyOutline && editor.layers.roomNames"
        :x="emptyOutline.x"
        :y="emptyOutline.y"
        :font-size="12 * k"
        text-anchor="middle"
        class="label empty-hint"
      >
        Нарисуйте помещения внутри холста
      </text>

      <!-- проёмы -->
      <g v-for="{ door, g, glass } in doors" :key="door.id">
        <polygon
          :points="pts(g!.quad)"
          class="door"
          :class="{
            window: door.kind === 'window',
            selected: editor.selection?.kind === 'door' && editor.selection.id === door.id,
          }"
          :style="{ cursor: editor.selection?.kind === 'door' && editor.selection.id === door.id ? 'move' : undefined }"
          data-hit="door"
          :data-id="door.id"
        />
        <line
          v-if="glass"
          :x1="glass[0].x"
          :y1="glass[0].y"
          :x2="glass[1].x"
          :y2="glass[1].y"
          class="window-glass"
        />
      </g>

      <!-- черновик проёма и ручки выделенного проёма -->
      <g v-if="doorEdit" class="door-edit" :class="{ invalid: !doorEdit.valid }">
        <polygon
          v-if="doorEdit.id === null"
          :points="pts(doorEdit.quad)"
          class="door-draft"
          data-hit="doorBody"
          data-id=""
        />
        <rect
          v-for="e in doorEdit.ends"
          :key="e.end"
          :x="e.p.x - 5 * k"
          :y="e.p.y - 5 * k"
          :width="10 * k"
          :height="10 * k"
          :rx="2 * k"
          class="door-end"
          data-hit="doorEnd"
          :data-id="doorEdit.id ?? ''"
          :data-end="e.end"
        />
        <text
          :x="doorEdit.label.x"
          :y="doorEdit.label.y"
          :font-size="11 * k"
          text-anchor="middle"
          dominant-baseline="central"
          class="label door-label"
        >
          {{ doorEdit.caption }}
        </text>
      </g>

      <!-- трубы (редактируемые — в слое поверх приборов, ниже) -->
      <g v-for="p in pipes" :key="p.pipe.id" :opacity="p.faded ? 0.25 : 1">
        <polyline :points="pts(p.path)" class="pipe-hit" data-hit="pipe" :data-id="p.pipe.id" />
        <polyline
          v-if="!p.editing"
          :points="pts(p.path)"
          class="pipe"
          :style="{ stroke: p.color }"
          :stroke-dasharray="p.faded ? `${6 * k} ${4 * k}` : undefined"
          :stroke-width="2 * k"
        />
        <circle v-if="p.riser" :cx="p.riser.x" :cy="p.riser.y" :r="6 * k" class="riser" :style="{ stroke: p.color }" />
      </g>

      <!-- приборы: габарит поворачивается, иконка и название стоят ровно -->
      <g
        v-for="it in floorItems"
        :key="it.id"
        :transform="`translate(${it.x} ${it.y})`"
        data-hit="item"
        :data-id="it.id"
        class="item"
        :class="{ selected: isItemSelected(it.id) }"
      >
        <g :transform="`rotate(${it.rotation})`">
          <rect
            :x="-itemView(it).w / 2"
            :y="-itemView(it).d / 2"
            :width="itemView(it).w"
            :height="itemView(it).d"
            :style="{ fill: itemView(it).color }"
            class="item-body"
          />
          <!-- задняя сторона (к стене) -->
          <line
            :x1="-itemView(it).w / 2"
            :x2="itemView(it).w / 2"
            :y1="-itemView(it).d / 2"
            :y2="-itemView(it).d / 2"
            class="item-back"
          />
          <!-- направление: стрелка у передней стороны -->
          <polygon :points="pts(frontArrow(itemView(it).d))" class="item-dir" />
          <template v-if="isItemSelected(it.id) && editor.tool === 'select' && editor.mode === 'idle'">
            <line
              x1="0"
              :y1="itemView(it).d / 2 + 9 * k"
              x2="0"
              :y2="itemView(it).d / 2 + ROTATE_HANDLE_PX * k"
              class="item-rotate-stalk"
            />
            <circle
              cx="0"
              :cy="itemView(it).d / 2 + ROTATE_HANDLE_PX * k"
              :r="6 * k"
              class="item-rotate"
              data-hit="itemRotate"
              :data-id="it.id"
            />
          </template>
        </g>
        <rect
          :x="-itemView(it).icon / 2"
          :y="-itemView(it).icon / 2"
          :width="itemView(it).icon"
          :height="itemView(it).icon"
          :mask="`url(#item-icon-${it.type})`"
          class="item-icon"
        />
        <text
          v-if="itemView(it).w * editor.camera.zoom > 12"
          class="label item-label"
          :y="itemView(it).icon / 2 + 3 * k"
          :font-size="9 * k"
          text-anchor="middle"
          dominant-baseline="hanging"
        >
          {{ itemView(it).short }}
        </text>
        <!-- угол во время поворота за ручку -->
        <text
          v-if="overlay.rotating === it.id"
          v-bind="frontPoint(it.rotation, itemView(it).d / 2 + (ROTATE_HANDLE_PX + 16) * k)"
          :font-size="11 * k"
          text-anchor="middle"
          dominant-baseline="central"
          class="label"
        >
          {{ Math.round(it.rotation) }}°
        </text>
      </g>

      <!-- поверх приборов: трубы в правке трассы (клик по трубе и точкам под прибором достаётся трубе)
           и бегущий пунктир по трубам выделенного прибора -->
      <template v-for="p in pipes" :key="`top-${p.pipe.id}`">
        <g v-if="p.editing" :opacity="p.faded ? 0.25 : 1">
          <polyline :points="pts(p.path)" class="pipe-hit" data-hit="pipe" :data-id="p.pipe.id" />
          <polyline :points="pts(p.path)" class="pipe" :style="{ stroke: p.color }" :stroke-width="3 * k" />
        </g>
        <polyline
          v-if="p.flowing"
          :points="pts(p.path)"
          class="pipe-flow"
          :stroke-width="1.2 * k"
          :stroke-dasharray="`${6 * k} ${6 * k}`"
        />
        <circle
          v-for="(pt, i) in p.points"
          :key="i"
          :cx="pt.x"
          :cy="pt.y"
          :r="5 * k"
          class="pipe-point"
          :style="{ fill: p.color }"
          data-hit="pipePoint"
          :data-id="p.pipe.id"
          :data-index="i"
        />
      </template>

      <!-- подписи: названия и площади помещений -->
      <g v-if="editor.layers.roomNames" class="labels">
        <text
          v-for="l in roomLabels"
          :key="l.id"
          :x="l.c.x"
          :y="l.c.y"
          :font-size="13 * k"
          text-anchor="middle"
          class="label room-label"
        >
          <tspan :x="l.c.x" :dy="-0.2 * 13 * k">{{ l.name }}</tspan>
          <tspan :x="l.c.x" :dy="1.2 * 13 * k">{{ l.area.toFixed(2) }} м²</tspan>
        </text>
      </g>
      <!-- размеры помещений: длины стен -->
      <g v-if="editor.layers.roomSizes" class="labels">
        <text
          v-for="l in edgeLabels"
          :key="l.key"
          :transform="`translate(${l.x} ${l.y}) rotate(${l.angle})`"
          :font-size="10 * k"
          text-anchor="middle"
          dominant-baseline="central"
          class="label edge-label"
        >
          {{ l.text }}
        </text>
      </g>

      <!-- редактирование комнаты -->
      <g v-if="editRoom">
        <line
          v-for="(a, i) in editRoom.vertices"
          :key="'e' + a.id"
          :x1="a.x"
          :y1="a.y"
          :x2="editRoom.vertices[(i + 1) % editRoom.vertices.length].x"
          :y2="editRoom.vertices[(i + 1) % editRoom.vertices.length].y"
          class="edge-hit"
          :stroke-width="10 * k"
          data-hit="edge"
          :data-room="editRoom.id"
          :data-index="i"
        />
        <rect
          v-for="(m, i) in editMidpoints"
          :key="'m' + i"
          :x="m.x - 4 * k"
          :y="m.y - 4 * k"
          :width="8 * k"
          :height="8 * k"
          class="midpoint"
          data-hit="midpoint"
          :data-room="editRoom.id"
          :data-index="i"
        />
        <circle
          v-for="vtx in editRoom.vertices"
          :key="vtx.id"
          :cx="vtx.x"
          :cy="vtx.y"
          :r="5 * k"
          class="vertex"
          data-hit="vertex"
          :data-room="editRoom.id"
          :data-vid="vtx.id"
        />
      </g>

      <!-- направляющие выравнивания -->
      <line v-if="overlay.guideX !== null" :x1="overlay.guideX" :x2="overlay.guideX" :y1="view.y" :y2="view.y + view.h" class="guide" />
      <line v-if="overlay.guideY !== null" :y1="overlay.guideY" :y2="overlay.guideY" :x1="view.x" :x2="view.x + view.w" class="guide" />

      <!-- рисование полигона -->
      <g v-if="drawPreview">
        <polyline :points="pts(drawPreview.line)" class="draw-line" />
        <circle
          v-for="(p, i) in editor.drawPoints"
          :key="i"
          :cx="p.x"
          :cy="p.y"
          :r="(i === 0 ? 7 : 4) * k"
          :class="i === 0 ? 'draw-start' : 'draw-point'"
          :data-hit="i === 0 ? 'drawStart' : undefined"
        />
        <DimLine v-for="c in drawPreview.dims" :key="c.key" :from="c.from" :to="c.to" :side="c.side" :text="c.text" :offset-px="c.offsetPx" :k="k" />
      </g>
      <g v-if="rectPreview">
        <rect :x="rectPreview.x" :y="rectPreview.y" :width="rectPreview.w" :height="rectPreview.h" class="draw-rect" />
        <DimLine v-for="c in rectPreview.dims" :key="c.key" :from="c.from" :to="c.to" :side="c.side" :text="c.text" :offset-px="c.offsetPx" :k="k" />
        <text
          v-if="rectPreview.area"
          :x="rectPreview.x + rectPreview.w / 2"
          :y="rectPreview.y + rectPreview.h / 2"
          :font-size="13 * k"
          text-anchor="middle"
          dominant-baseline="central"
          class="label room-label"
        >
          {{ rectPreview.area }}
        </text>
      </g>

      <!-- рамка мультивыделения -->
      <rect v-if="marquee" :x="marquee.x" :y="marquee.y" :width="marquee.w" :height="marquee.h" class="marquee" />

      <!-- превью проёма при перетаскивании из палитры -->
      <g v-if="overlay.door">
        <polygon
          :points="pts(overlay.door.quad.length > 2 ? overlay.door.quad : thinQuad(overlay.door.quad[0], overlay.door.quad[1]))"
          class="door-preview"
          :class="{ invalid: !overlay.door.valid }"
        />
        <text
          :x="overlay.door.center.x"
          :y="overlay.door.center.y - 16 * k"
          :font-size="11 * k"
          text-anchor="middle"
          class="label door-label"
        >
          {{ overlay.door.valid ? `${Math.round(overlay.door.width * 100)} см` : overlay.door.reason }}
        </text>
      </g>

      <!-- расстояния от краёв проёма до углов стены -->
      <DimLine v-for="c in doorClearances" :key="c.key" :from="c.from" :to="c.to" :side="c.side" :text="c.text" :offset-px="c.offsetPx" :k="k" />
      <!-- прибор: расстояния до стен и габарит -->
      <DimLine v-for="c in itemDims" :key="c.key" :from="c.from" :to="c.to" :side="c.side" :text="c.text" :offset-px="c.offsetPx" :k="k" />

      <!-- превью прибора с габаритами -->
      <g v-if="itemPreview" :transform="`translate(${itemPreview.p.x} ${itemPreview.p.y})`" class="item-preview">
        <rect
          :x="-itemPreview.w / 2"
          :y="-itemPreview.d / 2"
          :width="itemPreview.w"
          :height="itemPreview.d"
          :style="{ fill: itemPreview.color }"
          :class="{ invalid: !itemPreview.valid }"
        />
        <rect
          :x="-itemPreview.icon / 2"
          :y="-itemPreview.icon / 2"
          :width="itemPreview.icon"
          :height="itemPreview.icon"
          :mask="`url(#item-icon-${itemPreview.type})`"
          class="item-icon"
        />
      </g>
    </svg>

    <div v-if="hint" class="hint v2-card">
      <span class="hint-text">{{ hint }}</span>
      <div class="hint-actions">
        <KeyButton
          v-if="editor.mode === 'drawPolygon'"
          size="small"
          label="Сомкнуть контур"
          icon="pi pi-check"
          action="apply"
          @click="ctl.closeContour"
        />
        <KeyButton
          v-if="editor.mode === 'editRoom'"
          size="small"
          severity="secondary"
          label="Готово"
          action="apply"
          @click="ctl.cancelDrawing"
        />
        <KeyButton
          v-else-if="editor.mode !== 'idle'"
          size="small"
          severity="secondary"
          label="Закончить"
          action="cancel"
          @click="ctl.cancelDrawing"
        />
        <template v-if="editor.doorDraft">
          <KeyButton
            size="small"
            label="Применить"
            icon="pi pi-check"
            action="apply"
            :disabled="!editor.doorDraft.placement.valid"
            @click="applyDoorDraft"
          />
          <KeyButton size="small" severity="secondary" label="Отмена" action="cancel" @click="cancelDoorDraft" />
        </template>
        <KeyButton
          v-if="editor.brush"
          size="small"
          severity="secondary"
          label="Готово"
          action="cancel"
          @click="ctl.stopBrush"
        />
        <KeyButton
          v-if="editor.pipeEditItemId"
          size="small"
          severity="secondary"
          label="Зафиксировать"
          icon="pi pi-lock"
          action="apply"
          @click="editor.pipeEditItemId = null"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.host {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--plan-bg);
}
.svg {
  width: 100%;
  height: 100%;
  display: block;
  touch-action: none;
  user-select: none;
  font-family: var(--sans);
}
.svg.crosshair {
  cursor: crosshair;
}
.svg.move .room:not(.is-outline),
.svg .item {
  cursor: move;
}
.grid-minor {
  fill: none;
  stroke: var(--plan-grid-minor);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}
.grid-major {
  fill: none;
  stroke: var(--plan-grid-major);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}
.axis {
  stroke: var(--plan-axis);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}
.ghost {
  opacity: 0.12;
  pointer-events: none;
}
.room {
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
  stroke-linejoin: round;
}
/* не .outline: в Tailwind это утилита (CSS-outline вокруг элемента) */
.walls {
  fill: url(#wall-hatch);
  pointer-events: none;
}
.floor-fill {
  opacity: 0.75;
  pointer-events: none;
}
.wall-fills {
  pointer-events: none;
}
.mat-bg {
  fill: color-mix(in srgb, var(--mat) 22%, var(--plan-wall));
}
.mat-line {
  stroke: var(--mat);
}
.mat-dot {
  fill: var(--mat);
}
.brush-target {
  pointer-events: none;
  fill: color-mix(in srgb, var(--accent) 22%, transparent);
  stroke: var(--accent);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  stroke-linejoin: round;
}
.brush-target polygon,
.brush-target path {
  vector-effect: non-scaling-stroke;
}
/* там уже этот материал — подсветка тише */
.brush-target.same {
  fill: none;
  stroke-dasharray: 4 3;
}
.hatch-bg {
  fill: var(--plan-wall);
}
.hatch-line {
  stroke: var(--plan-wall-hatch);
}
.label.empty-hint {
  fill: var(--text-muted);
}
.door-draft {
  fill: color-mix(in srgb, var(--accent) 35%, transparent);
  stroke: var(--accent);
  stroke-width: 2;
  stroke-dasharray: 5 3;
  vector-effect: non-scaling-stroke;
  cursor: move;
}
.door-edit.invalid .door-draft {
  fill: color-mix(in srgb, var(--status-danger) 35%, transparent);
  stroke: var(--status-danger);
}
.door-end {
  fill: var(--surface-dark);
  stroke: var(--accent);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
  cursor: col-resize;
}
.door-edit.invalid .door-end {
  display: none;
}
.door-label {
  font-weight: 600;
}
.door-edit.invalid .door-label {
  fill: var(--status-danger);
}
.room.is-outline {
  stroke-width: 2;
}
.room.selected {
  stroke-width: 2.5;
}
.selected-outline {
  stroke: var(--accent);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
}
.door {
  fill: var(--plan-door);
  stroke: var(--plan-door-stroke);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}
.door.window {
  fill: var(--plan-window-fill);
  stroke: var(--plan-window);
}
.window-glass {
  stroke: var(--plan-window);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}
.door.selected {
  stroke: var(--accent);
  stroke-width: 2;
}
.door-preview {
  fill: color-mix(in srgb, var(--status-success) 60%, transparent);
  stroke: var(--status-success);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}
.door-preview.invalid {
  fill: color-mix(in srgb, var(--status-danger) 60%, transparent);
  stroke: var(--status-danger);
}
.pipe {
  fill: none;
  stroke-linejoin: round;
  stroke-linecap: round;
  pointer-events: none;
}
.pipe-hit {
  fill: none;
  stroke: transparent;
  stroke-width: 10;
  vector-effect: non-scaling-stroke;
  cursor: pointer;
}
/* бегущий пунктир по трубам выделенного прибора: шаг пунктира 12 px на экране,
   смещение растёт — пунктир идёт от конца пути к началу, то есть по ходу воды
   (путь трубы: потребитель → коллектор → точка подключения) */
.pipe-flow {
  fill: none;
  stroke: var(--text-primary);
  stroke-linecap: round;
  pointer-events: none;
  animation: pipe-flow 0.8s linear infinite;
}
@keyframes pipe-flow {
  from {
    stroke-dashoffset: 0;
  }
  to {
    stroke-dashoffset: calc(var(--k) * 12);
  }
}
@media (prefers-reduced-motion: reduce) {
  .pipe-flow {
    animation: none;
  }
}
.riser {
  fill: var(--plan-bg);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}
.pipe-point {
  stroke: var(--text-primary);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
  cursor: grab;
}
.item-body {
  fill-opacity: 0.85;
  stroke: var(--plan-item-stroke);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}
.item.selected .item-body {
  stroke: var(--accent);
  stroke-width: 2.5;
}
.item-dir {
  fill: var(--plan-item-stroke);
}
.item.selected .item-dir {
  fill: var(--accent);
}
.item-rotate-stalk {
  stroke: var(--accent);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}
.item-rotate {
  fill: var(--surface-dark);
  stroke: var(--accent);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  cursor: grab;
}
.item-rotate:hover {
  fill: var(--accent);
}
.item-label {
  font-weight: 500;
}
.item-icon {
  fill: var(--plan-item-icon);
  pointer-events: none;
}
.item-back {
  stroke: var(--plan-item-stroke);
  stroke-width: 3;
  vector-effect: non-scaling-stroke;
}
.item-preview {
  pointer-events: none;
}
.item-preview rect {
  fill-opacity: 0.45;
  stroke: var(--status-success);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}
.item-preview rect.invalid {
  stroke: var(--status-danger);
}
.label {
  fill: var(--text-primary);
  paint-order: stroke;
  stroke: var(--plan-label-halo);
  /* обводка в мировых единицах: non-scaling-stroke на тексте Chrome рисует с артефактами */
  stroke-width: calc(var(--k) * 3px);
  stroke-linejoin: round;
  pointer-events: none;
}
.room-label {
  font-weight: 600;
}
.edge-label {
  fill: var(--text-secondary);
}
.edge-hit {
  stroke: transparent;
  cursor: copy;
}
.midpoint {
  fill: var(--surface-dark);
  stroke: var(--accent);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
  cursor: grab;
}
.vertex {
  fill: var(--accent);
  stroke: var(--plan-bg);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
  cursor: grab;
}
.guide {
  stroke: var(--status-help);
  stroke-width: 1;
  stroke-dasharray: 4 4;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}
.draw-line {
  fill: none;
  stroke: var(--accent);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}
.draw-point {
  fill: var(--accent);
  pointer-events: none;
}
.draw-start {
  fill: var(--accent);
  stroke: var(--text-primary);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  cursor: pointer;
}
.draw-rect {
  fill: color-mix(in srgb, var(--accent) 15%, transparent);
  stroke: var(--accent);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}
.marquee {
  fill: color-mix(in srgb, var(--accent) 12%, transparent);
  stroke: var(--accent);
  stroke-width: 1;
  stroke-dasharray: 4 3;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}
/* по центру свободной области: слева и справа сцену закрывают панели (--free-left/right из App.vue) */
.hint {
  position: absolute;
  top: 10px;
  left: calc(var(--free-left, 0px) + (100% - var(--free-left, 0px) - var(--free-right, 0px)) / 2);
  transform: translateX(-50%);
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px 12px;
  align-items: center;
  max-width: calc(100% - var(--free-left, 0px) - var(--free-right, 0px) - 40px);
  padding: 8px 12px;
}
.hint-text {
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}
.hint-actions {
  display: flex;
  gap: 6px;
}
</style>
