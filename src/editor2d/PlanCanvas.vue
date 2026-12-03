<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import { catalogEntry, WATER_KIND_COLOR } from '../core/catalog'
import { doorGeometry } from '../core/geometry/doors'
import { centroid, outwardNormal } from '../core/geometry/polygon'
import { add, dist, lerp, mul } from '../core/geometry/vec'
import type { Room, Vec2 } from '../core/model'
import { pipeEnds, pipePath, pipeRunFloor, riserPoint } from '../core/pipes/routing'
import { roomArea } from '../core/queries'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { useCanvasController } from './controller'
import { pipeDrawOffset } from './pipeOffset'
import { tokenVar } from '../ui/tokens'

const editor = useEditorStore()
const project = useProjectStore()
const svg = ref<SVGSVGElement | null>(null)
const host = ref<HTMLDivElement | null>(null)
const size = ref({ w: 800, h: 600 })
const ctl = useCanvasController(svg)
const overlay = ctl.overlay

let ro: ResizeObserver | null = null
onMounted(() => {
  ro = new ResizeObserver(([entry]) => {
    size.value = { w: entry.contentRect.width, h: entry.contentRect.height }
  })
  ro.observe(host.value!)
})
onBeforeUnmount(() => ro?.disconnect())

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
const plan = computed(() => doc.value.floors[editor.floor]?.plan ?? null)
const planHref = computed(() => (plan.value ? project.assets[plan.value.assetId] : undefined))

const doors = computed(() =>
  doc.value.doors
    .filter((d) => d.floor === editor.floor)
    .map((d) => ({ door: d, g: doorGeometry(doc.value, d, 0) }))
    .filter((x) => x.g),
)

function isRoomSelected(room: Room): boolean {
  const sel = editor.selection
  return (sel?.kind === 'room' && sel.id === room.id) || editor.multi.includes(room.id)
}

function roomFill(room: Room): number {
  return room.kind === 'outline' ? 0.12 : 0.3
}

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
    const o = pipeDrawOffset(pipe.kind, k.value)
    const path = pipePath(doc.value, pipe).map((p) => ({ x: p.x + o, y: p.y + o }))
    const editing = editor.pipeEditItemId === pipe.from || editor.pipeEditItemId === pipe.to
    out.push({
      pipe,
      path,
      color: tokenVar(WATER_KIND_COLOR[pipe.kind]),
      faded: runFloor !== editor.floor,
      riser: riserPoint(doc.value, pipe),
      editing,
      points: editing ? pipe.points.map((p) => ({ x: p.x + o, y: p.y + o })) : [],
    })
  }
  return out
})

// ─── Приборы ─────────────────────────────────────────────────────────────
const itemView = (type: string) => {
  const e = catalogEntry(type)
  return { w: e.width, d: e.depth, color: tokenVar(e.colorToken), short: e.short }
}
const isItemSelected = (id: string) => editor.selection?.kind === 'item' && editor.selection.id === id

const itemPreview = computed(() => {
  const it = overlay.item
  if (!it) return null
  return { ...it, ...itemView(it.type) }
})

// ─── Рисование ───────────────────────────────────────────────────────────
const drawPreview = computed(() => {
  const ps = editor.drawPoints
  const c = overlay.cursor
  if (editor.mode !== 'drawPolygon' || !ps.length) return null
  const last = ps[ps.length - 1]
  return { line: c ? [...ps, c] : ps, last, cursor: c, len: c ? dist(last, c) : 0 }
})

const rectPreview = computed(() => {
  const r = overlay.rect
  if (!r) return null
  return {
    x: Math.min(r.a.x, r.b.x),
    y: Math.min(r.a.y, r.b.y),
    w: Math.abs(r.b.x - r.a.x),
    h: Math.abs(r.b.y - r.a.y),
  }
})

const marquee = computed(() => {
  const m = overlay.marquee
  if (!m) return null
  return { x: Math.min(m.a.x, m.b.x), y: Math.min(m.a.y, m.b.y), w: Math.abs(m.b.x - m.a.x), h: Math.abs(m.b.y - m.a.y) }
})

const hint = computed(() => {
  if (editor.mode === 'drawPolygon')
    return 'ЛКМ — поставить точку, ПКМ — убрать последнюю, клик по первой точке или Enter — сомкнуть контур'
  if (editor.mode === 'drawRect') return 'Растяните прямоугольник ЛКМ. ПКМ — удалить последний созданный'
  if (editor.mode === 'editRoom')
    return 'Тяните вершины и середины стен. Клик по стене — новая точка, ПКМ по точке — удалить'
  if (editor.pipeEditItemId) return 'Клик по трубе — новая точка трассы, тяните точки, ПКМ по точке — удалить'
  return ''
})

const cursorClass = computed(() => {
  if (editor.mode === 'drawPolygon' || editor.mode === 'drawRect') return 'crosshair'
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
            :x="-itemView(it.type).w / 2"
            :y="-itemView(it.type).d / 2"
            :width="itemView(it.type).w"
            :height="itemView(it.type).d"
            :style="{ fill: itemView(it.type).color }"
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
        :style="{ stroke: isRoomSelected(r) ? 'var(--accent)' : r.color }"
        class="room"
        :class="{ 'is-outline': r.kind === 'outline', selected: isRoomSelected(r) }"
        data-hit="room"
        :data-id="r.id"
      />

      <!-- проёмы -->
      <polygon
        v-for="{ door, g } in doors"
        :key="door.id"
        :points="pts(g!.quad)"
        class="door"
        :class="{ selected: editor.selection?.kind === 'door' && editor.selection.id === door.id }"
        data-hit="door"
        :data-id="door.id"
      />

      <!-- трубы -->
      <g v-for="p in pipes" :key="p.pipe.id" :opacity="p.faded ? 0.25 : 1">
        <polyline :points="pts(p.path)" class="pipe-hit" data-hit="pipe" :data-id="p.pipe.id" />
        <polyline
          :points="pts(p.path)"
          class="pipe"
          :style="{ stroke: p.color }"
          :stroke-dasharray="p.faded ? `${6 * k} ${4 * k}` : undefined"
          :stroke-width="p.editing ? 3 * k : 2 * k"
        />
        <circle v-if="p.riser" :cx="p.riser.x" :cy="p.riser.y" :r="6 * k" class="riser" :style="{ stroke: p.color }" />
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
      </g>

      <!-- приборы -->
      <g
        v-for="it in floorItems"
        :key="it.id"
        :transform="`translate(${it.x} ${it.y}) rotate(${it.rotation})`"
        data-hit="item"
        :data-id="it.id"
        class="item"
      >
        <rect
          :x="-itemView(it.type).w / 2"
          :y="-itemView(it.type).d / 2"
          :width="itemView(it.type).w"
          :height="itemView(it.type).d"
          :style="{ fill: itemView(it.type).color }"
          :class="{ selected: isItemSelected(it.id) }"
        />
        <!-- задняя сторона (к стене) -->
        <line
          :x1="-itemView(it.type).w / 2"
          :x2="itemView(it.type).w / 2"
          :y1="-itemView(it.type).d / 2"
          :y2="-itemView(it.type).d / 2"
          class="item-back"
        />
        <text
          v-if="editor.layers.labels && itemView(it.type).w * editor.camera.zoom > 30"
          class="label"
          :font-size="10 * k"
          text-anchor="middle"
          dominant-baseline="central"
        >
          {{ itemView(it.type).short }}
        </text>
      </g>

      <!-- подписи -->
      <g v-if="editor.layers.labels" class="labels">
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
        <text
          v-if="drawPreview.cursor && drawPreview.len > 0"
          :x="drawPreview.cursor.x + 10 * k"
          :y="drawPreview.cursor.y - 10 * k"
          :font-size="11 * k"
          class="label"
        >
          {{ drawPreview.len.toFixed(2) }} м
        </text>
      </g>
      <g v-if="rectPreview">
        <rect :x="rectPreview.x" :y="rectPreview.y" :width="rectPreview.w" :height="rectPreview.h" class="draw-rect" />
        <text :x="rectPreview.x + rectPreview.w / 2" :y="rectPreview.y - 6 * k" :font-size="11 * k" text-anchor="middle" class="label">
          {{ rectPreview.w.toFixed(2) }} × {{ rectPreview.h.toFixed(2) }} м
        </text>
      </g>

      <!-- рамка мультивыделения -->
      <rect v-if="marquee" :x="marquee.x" :y="marquee.y" :width="marquee.w" :height="marquee.h" class="marquee" />

      <!-- превью проёма -->
      <polygon v-if="overlay.door" :points="pts(overlay.door.quad)" class="door-preview" :class="{ invalid: !overlay.door.valid }" />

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
        <text :y="-itemPreview.d / 2 - 6 * k" :font-size="10 * k" text-anchor="middle" class="label">
          {{ itemPreview.w.toFixed(2) }} м
        </text>
        <text
          :transform="`translate(${itemPreview.w / 2 + 6 * k} 0) rotate(90)`"
          :font-size="10 * k"
          text-anchor="middle"
          class="label"
        >
          {{ itemPreview.d.toFixed(2) }} м
        </text>
      </g>
    </svg>

    <div v-if="hint" class="hint v2-card">
      <span class="hint-text">{{ hint }}</span>
      <div class="hint-actions">
        <Button
          v-if="editor.mode === 'drawPolygon'"
          size="small"
          label="Сомкнуть контур"
          icon="pi pi-check"
          @click="ctl.closeContour"
        />
        <Button
          v-if="editor.mode !== 'idle'"
          size="small"
          severity="secondary"
          :label="editor.mode === 'editRoom' ? 'Готово' : 'Закончить'"
          @click="ctl.cancelDrawing"
        />
        <Button
          v-if="editor.pipeEditItemId"
          size="small"
          severity="secondary"
          label="Зафиксировать"
          icon="pi pi-lock"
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
.room.is-outline {
  stroke-dasharray: 6 4;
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
.item rect {
  fill-opacity: 0.85;
  stroke: var(--plan-item-stroke);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}
.item rect.selected {
  stroke: var(--accent);
  stroke-width: 2.5;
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
.hint {
  position: absolute;
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px 12px;
  align-items: center;
  max-width: calc(100% - 40px);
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
