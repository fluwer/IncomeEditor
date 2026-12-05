<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import ColorPicker from 'primevue/colorpicker'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Slider from 'primevue/slider'
import * as cmd from '../core/commands'
import { edgePoints, isExteriorDoor, minOpeningWidth } from '../core/geometry/doors'
import { applyDoorDraft, cancelDoorDraft, setDoorDraftWidth } from '../editor2d/doorDraft'
import { centroid } from '../core/geometry/polygon'
import { dist } from '../core/geometry/vec'
import { findRoom, roomArea } from '../core/queries'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import CountBadge from './CountBadge.vue'
import ItemPanel from './ItemPanel.vue'
import KeyButton from './KeyButton.vue'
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
const minCm = (kind: 'door' | 'window') => Math.round(minOpeningWidth(kind) * 100)

/** проём не может быть шире более короткой из двух стен, в которые он врезан */
function maxWidthCm(refs: (Parameters<typeof edgePoints>[1] | null)[], minWidthCm: number): number {
  const lengths = refs.map((r) => {
    const e = r ? edgePoints(doc.value, r) : null
    return e ? dist(e[0], e[1]) : Infinity
  })
  const min = Math.min(...lengths)
  return Number.isFinite(min) ? Math.max(minWidthCm, Math.floor(min * 100)) : 300
}

const doorMaxCm = computed(() => (door.value ? maxWidthCm([door.value.a, door.value.b], minCm(door.value.kind)) : 300))
const doorExterior = computed(() => (door.value ? isExteriorDoor(doc.value, door.value) : false))

// черновик проёма: ещё не в документе, применяется кнопкой
const draft = computed(() => (editor.doorDraft?.floor === editor.floor ? editor.doorDraft : null))
const draftMaxCm = computed(() =>
  draft.value ? maxWidthCm([draft.value.placement.a, draft.value.placement.b], minCm(draft.value.opening)) : 300,
)

/** подпись типа проёма: у двери — куда ведёт, у окна — наружу или во внутреннее помещение */
const openingType = (kind: 'door' | 'window', exterior: boolean) =>
  kind === 'window' ? (exterior ? 'Наружное' : 'Внутреннее') : exterior ? 'Входной' : 'Межкомнатный'

/** высота потолков этажа проёма, см — предел для высоты и подоконника */
const ceilingCm = computed(() => Math.round((doc.value.floors[door.value?.floor ?? editor.floor]?.ceilingHeight ?? 2.5) * 100))

function setOpeningHeights(patch: { height?: number | null; sill?: number | null }) {
  const d0 = door.value
  if (!d0) return
  const height = patch.height != null ? patch.height / 100 : undefined
  const sill = patch.sill != null ? patch.sill / 100 : undefined
  project.run((d) => cmd.setOpeningHeights(d, d0.id, { height, sill }))
}

function setDraftWidth(cm: number | null) {
  if (cm) setDoorDraftWidth(cm / 100)
}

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
  <section v-if="draft" class="panel">
    <div class="panel-title">{{ draft.opening === 'window' ? 'Новое окно' : 'Новый проём' }}</div>
    <div class="field">
      <label for="draft-width">Ширина, см</label>
      <InputNumber
        input-id="draft-width"
        :model-value="Math.round(draft.width * 100)"
        :min="minCm(draft.opening)"
        :max="draftMaxCm"
        :step="5"
        show-buttons
        size="small"
        @update:model-value="setDraftWidth"
      />
    </div>
    <div v-if="draft.placement.valid" class="field">
      <span>Тип</span>
      <span>{{ openingType(draft.opening, draft.placement.exterior) }}</span>
    </div>
    <div v-else class="draft-error">{{ draft.placement.reason }}</div>
    <span class="hint-text">Тяните проём на плане вдоль стены или на другую стену, за края — ширина.</span>
    <div class="buttons">
      <KeyButton
        label="Применить"
        icon="pi pi-check"
        action="apply"
        size="small"
        :disabled="!draft.placement.valid"
        @click="applyDoorDraft"
      />
      <KeyButton label="Отмена" action="cancel" severity="secondary" size="small" @click="cancelDoorDraft" />
    </div>
  </section>

  <section v-else-if="room" class="panel">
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
      <KeyButton
        label="Редактировать контур"
        icon="pi pi-pencil"
        action="edit"
        severity="secondary"
        size="small"
        @click="editor.startEditRoom(room.id)"
      />
      <KeyButton label="Удалить" icon="pi pi-trash" action="delete" severity="danger" text size="small" @click="deleteRoom" />
    </div>
  </section>

  <section v-else-if="door" class="panel">
    <div class="panel-title">{{ door.kind === 'window' ? 'Окно' : 'Дверной проём' }}</div>
    <div class="field">
      <label for="door-width">Ширина, см</label>
      <InputNumber
        input-id="door-width"
        :model-value="Math.round(door.width * 100)"
        :min="minCm(door.kind)"
        :max="doorMaxCm"
        :step="5"
        show-buttons
        size="small"
        @update:model-value="setDoorWidth"
      />
    </div>
    <div class="field">
      <label for="door-height">Высота, см</label>
      <InputNumber
        input-id="door-height"
        :model-value="Math.round(door.height * 100)"
        :min="30"
        :max="ceilingCm - Math.round(door.sill * 100)"
        :step="5"
        show-buttons
        size="small"
        @update:model-value="(v: number | null) => setOpeningHeights({ height: v })"
      />
    </div>
    <div v-if="door.kind === 'window'" class="field">
      <label for="door-sill">Подоконник, см</label>
      <InputNumber
        input-id="door-sill"
        :model-value="Math.round(door.sill * 100)"
        :min="0"
        :max="ceilingCm - Math.round(door.height * 100)"
        :step="5"
        show-buttons
        size="small"
        @update:model-value="(v: number | null) => setOpeningHeights({ sill: v })"
      />
    </div>
    <div class="field">
      <span>Тип</span>
      <span>{{ openingType(door.kind, doorExterior) }}</span>
    </div>
    <span class="hint-text">Тяните проём на плане вдоль стены или на другую стену, за края — ширина.</span>
    <div class="buttons">
      <KeyButton
        :label="door.kind === 'window' ? 'Удалить окно' : 'Удалить проём'"
        icon="pi pi-trash"
        action="delete"
        severity="danger"
        text
        size="small"
        @click="deleteDoor"
      />
    </div>
  </section>

  <section v-else-if="plan" class="panel">
    <div class="panel-title">План</div>
    <label class="check">
      <Checkbox
        :model-value="plan.visible"
        binary
        @update:model-value="(v: boolean) => planEdit((p) => (p.visible = v))"
      />
      Показывать план
    </label>
    <div class="kit-field">
      <span class="kit-label">Прозрачность</span>
      <Slider
        :model-value="plan.opacity"
        :min="0.05"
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
.draft-error {
  font-size: var(--font-size-sm);
  color: var(--status-danger);
}
.slider {
  margin: 8px 6px;
}
</style>
