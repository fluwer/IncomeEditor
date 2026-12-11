<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import * as cmd from '../core/commands'
import { catalogEntry, CONNECTOR_FOR_KIND, defaultSize, type ItemSize, RECIRC_DIAMETER, WATER_KIND_COLOR, WATER_KIND_LABEL } from '../core/catalog'
import type { WaterKind } from '../core/model'
import { pipeEnds, pipeLength, isInterFloor } from '../core/pipes/routing'
import { findItem, itemsOfType, outgoingPipe } from '../core/queries'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import CountBadge from './CountBadge.vue'
import KeyButton from './KeyButton.vue'
import { liveEdit } from './liveEdit'
import { tokenVar } from './tokens'

const props = defineProps<{ itemId: string }>()

const editor = useEditorStore()
const project = useProjectStore()
const doc = computed(() => project.doc)

const item = computed(() => findItem(doc.value, props.itemId))
const entry = computed(() => (item.value ? catalogEntry(item.value.type) : null))

const nameDraft = ref('')
watch(
  () => item.value?.id,
  () => (nameDraft.value = item.value?.name ?? ''),
  { immediate: true },
)

interface TargetOption {
  label: string
  floor: number | null
  value: string
}

/** куда можно подключить прибор по данному типу воды; этаж показывается отдельно, приглушённым */
function targetOptions(kind: WaterKind): TargetOption[] {
  const type = entry.value?.category === 'collector' ? CONNECTOR_FOR_KIND[kind] : 'collector'
  return [
    { label: 'Не задано', floor: null, value: '' },
    ...itemsOfType(doc.value, type)
      .filter((i) => i.id !== props.itemId)
      .map((i) => ({ label: i.name, floor: i.floor, value: i.id })),
  ]
}

const collectorRowTitle: Record<WaterKind, string> = {
  cold: 'У.В.В. (холодная)',
  hot: 'Подключение к ГВС',
  recirc: 'Подключение к рециркуляции',
}

const rows = computed(() => {
  const it = item.value
  const e = entry.value
  if (!it || !e) return []
  return e.kinds.map((kind) => {
    const pipe = outgoingPipe(doc.value, it.id, kind)
    return {
      kind,
      title: e.category === 'collector' ? collectorRowTitle[kind] : WATER_KIND_LABEL[kind],
      color: tokenVar(WATER_KIND_COLOR[kind]),
      target: pipe?.to ?? '',
      diameter: kind === 'recirc' ? RECIRC_DIAMETER : (it.diameters[kind] ?? e.diameters[0]),
      length: pipe ? pipeLength(doc.value, pipe) : null,
    }
  })
})

/** для точек подключения и коллекторов: кто к ним подключён */
const incoming = computed(() =>
  doc.value.pipes
    .filter((p) => p.to === props.itemId)
    .map((p) => ({ pipe: p, from: findItem(doc.value, p.from) }))
    .filter((x) => x.from),
)

const hasInterFloor = computed(() =>
  doc.value.pipes.some((p) => {
    if (p.from !== props.itemId && p.to !== props.itemId) return false
    const ends = pipeEnds(doc.value, p)
    return ends && isInterFloor(ends)
  }),
)
const hasPipes = computed(() => doc.value.pipes.some((p) => p.from === props.itemId || p.to === props.itemId))

function applyName() {
  const it = item.value
  if (!it || !nameDraft.value.trim()) return
  project.run((d) => (findItem(d, it.id)!.name = nameDraft.value.trim()))
}

function connect(kind: WaterKind, target: string) {
  project.run((d) => cmd.connect(d, props.itemId, kind, target || null))
}

function setDiameter(kind: WaterKind, value: number) {
  project.run((d) => cmd.setItemDiameter(d, props.itemId, kind, value))
}

function setFlag(flag: 'builtIn' | 'installation' | 'sharedRoute', value: boolean) {
  // общий маршрут при включении ещё и выравнивает трассы прибора
  if (flag === 'sharedRoute') project.run((d) => cmd.setSharedRoute(d, props.itemId, value))
  else project.run((d) => (findItem(d, props.itemId)![flag] = value))
}

function setHeight(v: number | null) {
  if (v === null) return
  liveEdit((d) => (findItem(d, props.itemId)!.heightCm = Math.round(v)))
}

/** поля габарита: ширина и глубина — на плане, высота — в 3D */
const SIZE_FIELDS = [
  { key: 'width', label: 'Ш', title: 'Ширина, см' },
  { key: 'depth', label: 'Г', title: 'Глубина, см' },
  { key: 'height', label: 'В', title: 'Высота, см' },
] as const

/** метры → сантиметры для полей (без хвостов плавающей точки) */
const cm = (m: number) => Math.round(m * 1000) / 10
const sizeText = (s: ItemSize) => `${cm(s.width)}×${cm(s.depth)}×${cm(s.height)}, низ ${cm(s.elevation)}`

const isStandardSize = computed(() => {
  const it = item.value
  if (!it) return true
  const std = defaultSize(it.type)
  return (['width', 'depth', 'height', 'elevation'] as const).every((k) => Math.abs(it[k] - std[k]) < 1e-6)
})

function setSize(key: keyof ItemSize, v: number | null) {
  if (v === null) return
  liveEdit((d) => cmd.setItemSize(d, props.itemId, { [key]: v / 100 }))
}

function setRotation(v: number | null) {
  if (v === null) return
  liveEdit((d) => cmd.setItemRotation(d, props.itemId, v))
}

function remove() {
  project.run((d) => cmd.deleteItem(d, props.itemId))
  editor.select(null)
}

function togglePipeEdit() {
  editor.pipeEditItemId = editor.pipeEditItemId === props.itemId ? null : props.itemId
}

const isPipeEdit = computed(() => editor.pipeEditItemId === props.itemId)
</script>

<template>
  <section v-if="item && entry" class="panel">
    <div class="panel-title">{{ entry.category === 'collector' ? 'Коллектор' : entry.name }}</div>
    <div class="kit-field">
      <label class="kit-label" for="item-name">Название</label>
      <InputText id="item-name" v-model="nameDraft" size="small" fluid @blur="applyName" @keydown.enter="applyName" />
    </div>
    <div class="kit-field">
      <div class="size-head">
        <span class="kit-label">Габариты, см</span>
        <Button
          v-if="!isStandardSize"
          v-tooltip.left="`Стандартные: ${sizeText(entry)}`"
          label="Стандартные"
          icon="pi pi-replay"
          severity="secondary"
          text
          size="small"
          @click="project.run((d) => cmd.resetItemSize(d, item!.id))"
        />
      </div>
      <div class="size-row">
        <label v-for="f in SIZE_FIELDS" :key="f.key" class="size-cell">
          <span>{{ f.label }}</span>
          <InputNumber
            :input-id="`item-${f.key}`"
            :model-value="cm(item[f.key])"
            :min="2"
            :max="400"
            size="small"
            fluid
            :aria-label="f.title"
            @update:model-value="(v: number | null) => setSize(f.key, v)"
          />
        </label>
      </div>
    </div>
    <div class="field">
      <label for="item-elevation">Низ от пола, см</label>
      <InputNumber
        input-id="item-elevation"
        :model-value="cm(item.elevation)"
        :min="0"
        :max="300"
        :step="5"
        show-buttons
        size="small"
        @update:model-value="(v: number | null) => setSize('elevation', v)"
      />
    </div>
    <div class="field">
      <label for="item-height">Высота подключения, см</label>
      <InputNumber
        input-id="item-height"
        :model-value="item.heightCm"
        :min="0"
        :max="300"
        :step="5"
        show-buttons
        size="small"
        @update:model-value="setHeight"
      />
    </div>
    <div class="field">
      <label for="item-rotation">Поворот, °</label>
      <InputNumber
        input-id="item-rotation"
        :model-value="item.rotation"
        :min="0"
        :max="359"
        :step="15"
        :max-fraction-digits="1"
        show-buttons
        size="small"
        @update:model-value="setRotation"
      />
    </div>

    <div v-for="row in rows" :key="row.kind" class="water v2-nested">
      <div class="water-title">
        <span class="water-dot" :style="{ background: row.color }" />
        {{ row.title }}
      </div>
      <Select
        :model-value="row.target"
        :options="targetOptions(row.kind)"
        option-label="label"
        option-value="value"
        placeholder="Не задано"
        size="small"
        fluid
        :aria-label="row.title"
        @update:model-value="(v: string) => connect(row.kind, v)"
      >
        <template #option="{ option }">
          <span class="option">
            <span>{{ option.label }}</span>
            <span v-if="option.floor !== null" class="option-floor">{{ option.floor }} этаж</span>
          </span>
        </template>
      </Select>
      <div class="field">
        <span>Диаметр, мм</span>
        <Select
          :model-value="row.diameter"
          :options="row.kind === 'recirc' ? [RECIRC_DIAMETER] : entry.diameters"
          :disabled="row.kind === 'recirc'"
          size="small"
          class="diameter"
          aria-label="Диаметр, мм"
          @update:model-value="(v: number) => setDiameter(row.kind, v)"
        />
      </div>
      <div v-if="entry.category === 'collector'" class="field">
        <span>Тип обвязки</span>
        <span class="muted">N1, в разработке</span>
      </div>
      <div v-if="row.length" class="field">
        <span>Метраж трубы</span>
        <span class="length">
          <b>{{ row.length.total.toFixed(2) }} м</b>
          <span v-if="row.length.vertical" class="muted">по вертикали {{ row.length.vertical.toFixed(2) }} м</span>
        </span>
      </div>
    </div>

    <div v-if="incoming.length" class="water v2-nested">
      <div class="water-title">Подключено <CountBadge :value="incoming.length" /></div>
      <div v-for="x in incoming" :key="x.pipe.id" class="field">
        <span class="incoming">
          <span class="water-dot" :style="{ background: tokenVar(WATER_KIND_COLOR[x.pipe.kind]) }" />
          {{ x.from!.name }}
        </span>
        <span>{{ pipeLength(doc, x.pipe).total.toFixed(2) }} м</span>
      </div>
    </div>

    <template v-if="entry.category === 'consumer'">
      <label class="check">
        <Checkbox :model-value="item.builtIn" binary @update:model-value="(v: boolean) => setFlag('builtIn', v)" />
        Встройка
      </label>
      <label v-if="entry.installation" class="check">
        <Checkbox
          :model-value="item.installation"
          binary
          @update:model-value="(v: boolean) => setFlag('installation', v)"
        />
        Инсталляция
      </label>
      <label v-if="entry.sharedRoute" class="check">
        <Checkbox
          :model-value="item.sharedRoute"
          binary
          @update:model-value="(v: boolean) => setFlag('sharedRoute', v)"
        />
        Общий маршрут труб
      </label>
    </template>

    <!-- трассы правятся только на плане (2D): правка, сброс, направление спуска -->
    <div v-if="hasPipes && editor.view === '2d'" class="buttons">
      <KeyButton
        :label="isPipeEdit ? 'Зафиксировать трассы' : 'Редактировать трассы'"
        :icon="isPipeEdit ? 'pi pi-lock' : 'pi pi-pencil'"
        :action="isPipeEdit ? 'apply' : 'edit'"
        :severity="isPipeEdit ? undefined : 'secondary'"
        size="small"
        @click="togglePipeEdit"
      />
      <Button
        label="Сбросить трассы"
        icon="pi pi-replay"
        severity="secondary"
        size="small"
        @click="project.run((d) => cmd.resetPipeRoutes(d, item!.id))"
      />
      <Button
        v-if="hasInterFloor"
        label="Изменить направление спуска"
        icon="pi pi-arrow-right-arrow-left"
        severity="secondary"
        size="small"
        @click="project.run((d) => cmd.flipRiser(d, item!.id))"
      />
    </div>
    <div class="buttons">
      <KeyButton
        label="90°"
        icon="pi pi-replay"
        action="rotateCcw"
        severity="secondary"
        size="small"
        aria-label="Повернуть на 90° против часовой"
        @click="project.run((d) => cmd.rotateItem(d, item!.id, -90))"
      />
      <KeyButton
        label="90°"
        icon="pi pi-refresh"
        action="rotateCw"
        severity="secondary"
        size="small"
        aria-label="Повернуть на 90° по часовой"
        @click="project.run((d) => cmd.rotateItem(d, item!.id, 90))"
      />
      <KeyButton label="Удалить" icon="pi pi-trash" action="delete" severity="danger" text size="small" @click="remove" />
    </div>
  </section>
</template>

<style scoped>
.size-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 24px;
}
.size-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}
.size-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  font-size: var(--font-size-xs);
  color: var(--text-muted);
}
.water {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
}
.water-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--font-size-sm);
  font-weight: 600;
}
.water-dot {
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.option {
  display: flex;
  align-items: baseline;
  gap: 12px;
}
.option-floor,
.muted {
  color: var(--text-muted);
  font-size: var(--font-size-xs);
}
.diameter {
  width: 96px;
}
.length {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}
.incoming {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--text-secondary);
}
</style>
