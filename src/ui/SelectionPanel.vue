<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import ColorPicker from 'primevue/colorpicker'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Slider from 'primevue/slider'
import * as cmd from '../core/commands'
import { edgePoints } from '../core/geometry/doors'
import { centroid } from '../core/geometry/polygon'
import { dist } from '../core/geometry/vec'
import { findRoom, roomArea } from '../core/queries'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import CountBadge from './CountBadge.vue'
import ItemPanel from './ItemPanel.vue'
import { liveEdit } from './liveEdit'
import { notify } from './notify'

const editor = useEditorStore()
const project = useProjectStore()
const doc = computed(() => project.doc)

const room = computed(() => (editor.selection?.kind === 'room' ? findRoom(doc.value, editor.selection.id) : undefined))
const door = computed(() => {
  const sel = editor.selection
  return sel?.kind === 'door' ? doc.value.doors.find((d) => d.id === sel.id) : undefined
})
const planFloor = computed(() => (editor.selection?.kind === 'plan' ? editor.selection.floor : null))
const plan = computed(() => (planFloor.value !== null ? doc.value.floors[planFloor.value].plan : null))
const itemId = computed(() => (editor.selection?.kind === 'item' ? editor.selection.id : null))

// ─── Помещение ───────────────────────────────────────────────────────────
const nameDraft = ref('')
const areaDraft = ref<number | null>(null)
watch(
  room,
  (r) => {
    nameDraft.value = r?.name ?? ''
    areaDraft.value = r ? Number(roomArea(r).toFixed(2)) : null
  },
  { immediate: true },
)
watch(
  () => (room.value ? roomArea(room.value) : null),
  (a) => {
    if (a !== null) areaDraft.value = Number(a.toFixed(2))
  },
)

function applyName() {
  const r = room.value
  if (r && nameDraft.value !== r.name) project.run((d) => cmd.renameRoom(d, r.id, nameDraft.value))
}

function setColor(color: string) {
  const r = room.value
  if (!r) return
  const hex = color.startsWith('#') ? color : `#${color}`
  liveEdit((d) => (findRoom(d, r.id)!.color = hex))
}

/** быстрый выбор — палитра помещений по умолчанию (--contour-group-* из CRM) */
const swatches = cmd.ROOM_COLORS

/** Порт Room.SetArea: площадь комнаты задаёт масштаб всего этажа */
function applyArea() {
  const r = room.value
  const target = areaDraft.value
  if (!r || !target || target <= 0) return
  const current = roomArea(r)
  if (Math.abs(current - target) < 1e-4) return
  const f = Math.sqrt(target / current)
  const floor = r.floor
  const p = doc.value.floors[floor].plan
  const origin = p ? { x: p.x, y: p.y } : centroid(r.vertices)
  project.run((d) => {
    cmd.scaleFloor(d, floor, origin, f, f)
    if (d.floors[floor].plan) d.floors[floor].plan!.calibrated = true
  })
  notify.success('Масштаб этажа пересчитан по площади помещения')
}

function deleteRoom() {
  const r = room.value
  if (r && project.run((d) => cmd.deleteRoom(d, r.id)) !== undefined) editor.select(null)
}

// ─── Проём ───────────────────────────────────────────────────────────────
/** проём не может быть шире более короткой из двух стен, в которые он врезан */
const doorMaxCm = computed(() => {
  const d0 = door.value
  if (!d0) return 300
  const lengths = [edgePoints(doc.value, d0.a), edgePoints(doc.value, d0.b)].map((e) => (e ? dist(e[0], e[1]) : 0))
  return Math.max(40, Math.floor(Math.min(...lengths) * 100))
})

function setDoorWidth(cm: number | null) {
  const d0 = door.value
  if (!d0 || !cm) return
  project.run((d) => cmd.setDoorWidth(d, d0.id, cm / 100))
}

function deleteDoor() {
  const d0 = door.value
  if (!d0) return
  project.run((d) => cmd.deleteDoor(d, d0.id))
  editor.select(null)
}

// ─── План ────────────────────────────────────────────────────────────────
function planEdit(fn: (p: NonNullable<typeof plan.value>) => void) {
  const f = planFloor.value
  if (f === null) return
  liveEdit((d) => {
    const p = d.floors[f].plan
    if (p) fn(p)
  })
}

const planWidth = computed(() => (plan.value ? plan.value.widthPx * plan.value.metersPerPixel : 0))

function deletePlan() {
  const f = planFloor.value
  if (f === null) return
  project.run((d) => {
    d.floors[f].plan = null
  })
  editor.select(null)
}
</script>

<template>
  <section v-if="room" class="panel">
    <div class="panel-title">{{ room.kind === 'outline' ? 'Холст этажа' : 'Помещение' }}</div>
    <template v-if="room.kind === 'room'">
      <div class="kit-field">
        <label class="kit-label" for="room-name">Название</label>
        <InputText id="room-name" v-model="nameDraft" size="small" fluid @blur="applyName" @keydown.enter="applyName" />
      </div>
      <div class="kit-field">
        <label class="kit-label" for="room-area">Площадь, м²</label>
        <div class="row">
          <InputNumber
            v-model="areaDraft"
            input-id="room-area"
            :min="0.1"
            :min-fraction-digits="2"
            :max-fraction-digits="2"
            locale="ru-RU"
            size="small"
            fluid
            @keydown.enter="applyArea"
          />
          <Button
            v-tooltip.left="'Пересчитать масштаб этажа по площади'"
            icon="pi pi-check"
            severity="secondary"
            size="small"
            aria-label="Применить площадь"
            @click="applyArea"
          />
        </div>
        <span class="hint-text">Ввод площади меняет масштаб всего этажа: так калибруется план.</span>
      </div>
      <div class="kit-field">
        <span class="kit-label">Цвет</span>
        <div class="row">
          <ColorPicker :model-value="room.color.replace('#', '')" format="hex" @update:model-value="setColor" />
          <button
            v-for="c in swatches"
            :key="c"
            type="button"
            class="swatch"
            :class="{ 'swatch--on': room.color === c }"
            :style="{ background: c }"
            :aria-label="`Цвет ${c}`"
            @click="setColor(c)"
          />
        </div>
      </div>
    </template>
    <div v-else class="field">
      <span>Площадь холста</span>
      <b>{{ roomArea(room).toFixed(2) }} м²</b>
    </div>
    <div class="buttons">
      <Button label="Редактировать контур" icon="pi pi-pencil" severity="secondary" size="small" @click="editor.startEditRoom(room.id)" />
      <Button label="Удалить" icon="pi pi-trash" severity="danger" text size="small" @click="deleteRoom" />
    </div>
  </section>

  <section v-else-if="door" class="panel">
    <div class="panel-title">Дверной проём</div>
    <div class="field">
      <label for="door-width">Ширина, см</label>
      <InputNumber
        input-id="door-width"
        :model-value="Math.round(door.width * 100)"
        :min="40"
        :max="doorMaxCm"
        :step="5"
        show-buttons
        size="small"
        @update:model-value="setDoorWidth"
      />
    </div>
    <div class="buttons">
      <Button label="Удалить проём" icon="pi pi-trash" severity="danger" text size="small" @click="deleteDoor" />
    </div>
  </section>

  <section v-else-if="plan" class="panel">
    <div class="panel-title">План</div>
    <div class="kit-field">
      <span class="kit-label">Прозрачность</span>
      <Slider
        :model-value="plan.opacity"
        :min="0"
        :max="1"
        :step="0.01"
        class="slider"
        @update:model-value="(v) => planEdit((p) => (p.opacity = v as number))"
      />
    </div>
    <div class="field">
      <label for="plan-rotation">Поворот, °</label>
      <InputNumber
        input-id="plan-rotation"
        :model-value="plan.rotation"
        :step="0.5"
        :min-fraction-digits="1"
        :max-fraction-digits="1"
        locale="ru-RU"
        show-buttons
        size="small"
        @update:model-value="(v: number | null) => planEdit((p) => (p.rotation = v ?? 0))"
      />
    </div>
    <div class="field">
      <label for="plan-width">Ширина плана, м</label>
      <InputNumber
        input-id="plan-width"
        :model-value="Number(planWidth.toFixed(3))"
        :min="0.5"
        :step="0.1"
        :max-fraction-digits="3"
        locale="ru-RU"
        show-buttons
        size="small"
        @update:model-value="(v: number | null) => v && v > 0 && planEdit((p) => (p.metersPerPixel = v / p.widthPx))"
      />
    </div>
    <div class="buttons">
      <Button
        label="Откалибровать заново"
        icon="pi pi-replay"
        severity="secondary"
        size="small"
        @click="planEdit((p) => (p.calibrated = false))"
      />
      <Button label="Удалить план" icon="pi pi-trash" severity="danger" text size="small" @click="deletePlan" />
    </div>
  </section>

  <ItemPanel v-else-if="itemId" :item-id="itemId" />

  <section v-else-if="editor.multi.length" class="panel">
    <div class="panel-title">Выделено комнат <CountBadge :value="editor.multi.length" /></div>
    <div class="hint-text">Тяните любую из выделенных комнат, чтобы переместить группу.</div>
  </section>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.swatch {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 6px;
  cursor: pointer;
}
.swatch--on {
  border-color: var(--text-primary);
}
.slider {
  margin: 8px 6px;
}
</style>
