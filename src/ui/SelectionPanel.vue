<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NButton, NColorPicker, NInput, NInputNumber, NSlider } from 'naive-ui'
import * as cmd from '../core/commands'
import { edgePoints } from '../core/geometry/doors'
import { centroid } from '../core/geometry/polygon'
import { dist } from '../core/geometry/vec'
import { findRoom, roomArea } from '../core/queries'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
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
  if (r) liveEdit((d) => (findRoom(d, r.id)!.color = color))
}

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
    <div class="panel-title">{{ room.kind === 'outline' ? 'Холст этажа' : 'Свойства помещения' }}</div>
    <template v-if="room.kind === 'room'">
      <div class="field col">
        <span>Имя помещения</span>
        <n-input v-model:value="nameDraft" size="tiny" @blur="applyName" @keyup.enter="applyName" />
      </div>
      <div class="field">
        <span>Площадь, м²</span>
        <n-input-number v-model:value="areaDraft" size="tiny" :min="0.1" :precision="2" :show-button="false" />
        <n-button size="tiny" title="Пересчитать масштаб этажа по площади" @click="applyArea">✓</n-button>
      </div>
      <div class="hint-text">Ввод площади меняет масштаб всего этажа — так калибруется план.</div>
      <div class="field">
        <span>Цвет</span>
        <n-color-picker
          size="small"
          :value="room.color"
          :show-alpha="false"
          :modes="['hex']"
          style="width: 110px"
          @update:value="setColor"
        />
      </div>
    </template>
    <div v-else class="field">
      <span>Площадь холста</span>
      <b>{{ roomArea(room).toFixed(2) }} м²</b>
    </div>
    <div class="buttons">
      <n-button size="tiny" @click="editor.startEditRoom(room.id)">Редактировать контур</n-button>
      <n-button size="tiny" type="error" ghost @click="deleteRoom">Удалить</n-button>
    </div>
  </section>

  <section v-else-if="door" class="panel">
    <div class="panel-title">Свойства дверного проёма</div>
    <div class="field">
      <span>Ширина, см</span>
      <n-input-number
        size="tiny"
        :value="Math.round(door.width * 100)"
        :min="40"
        :max="doorMaxCm"
        :step="5"
        @update:value="setDoorWidth"
      />
    </div>
    <div class="buttons">
      <n-button size="tiny" type="error" ghost @click="deleteDoor">Удалить проём</n-button>
    </div>
  </section>

  <section v-else-if="plan" class="panel">
    <div class="panel-title">Свойства плана</div>
    <div class="field col">
      <span>Прозрачность</span>
      <n-slider :value="plan.opacity" :min="0" :max="1" :step="0.01" @update:value="(v: number) => planEdit((p) => (p.opacity = v))" />
    </div>
    <div class="field">
      <span>Поворот, °</span>
      <n-input-number
        size="tiny"
        :value="plan.rotation"
        :step="0.5"
        :precision="1"
        @update:value="(v: number | null) => planEdit((p) => (p.rotation = v ?? 0))"
      />
    </div>
    <div class="field">
      <span>Ширина плана, м</span>
      <n-input-number
        size="tiny"
        :value="Number(planWidth.toFixed(3))"
        :min="0.5"
        :step="0.1"
        :precision="3"
        @update:value="(v: number | null) => v && v > 0 && planEdit((p) => (p.metersPerPixel = v / p.widthPx))"
      />
    </div>
    <div class="buttons">
      <n-button size="tiny" @click="planEdit((p) => (p.calibrated = false))">Откалибровать заново</n-button>
      <n-button size="tiny" type="error" ghost @click="deletePlan">Удалить план</n-button>
    </div>
  </section>

  <ItemPanel v-else-if="itemId" :item-id="itemId" />

  <section v-else-if="editor.multi.length" class="panel">
    <div class="panel-title">Выделено комнат: {{ editor.multi.length }}</div>
    <div class="hint-text">Тяните любую из выделенных комнат, чтобы переместить группу.</div>
  </section>
</template>
