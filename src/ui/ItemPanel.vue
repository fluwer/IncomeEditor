<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NButton, NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui'
import * as cmd from '../core/commands'
import { catalogEntry, CONNECTOR_FOR_KIND, RECIRC_DIAMETER, WATER_KIND_COLOR, WATER_KIND_LABEL } from '../core/catalog'
import type { Item, WaterKind } from '../core/model'
import { pipeEnds, pipeLength, isInterFloor } from '../core/pipes/routing'
import { findItem, itemsOfType, outgoingPipe } from '../core/queries'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { liveEdit } from './liveEdit'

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

const label = (it: Item) => `${it.name} | ${it.floor} этаж`

/** куда можно подключить прибор по данному типу воды */
function targetOptions(kind: WaterKind) {
  const type = entry.value?.category === 'collector' ? CONNECTOR_FOR_KIND[kind] : 'collector'
  return [
    { label: 'Не задано', value: '' },
    ...itemsOfType(doc.value, type)
      .filter((i) => i.id !== props.itemId)
      .map((i) => ({ label: label(i), value: i.id })),
  ]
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
      color: WATER_KIND_COLOR[kind],
      target: pipe?.to ?? '',
      diameter: kind === 'recirc' ? RECIRC_DIAMETER : (it.diameters[kind] ?? e.diameters[0]),
      length: pipe ? pipeLength(doc.value, pipe) : null,
    }
  })
})

const collectorRowTitle: Record<WaterKind, string> = {
  cold: 'У.В.В. (холодная)',
  hot: 'Подключение к ГВС',
  recirc: 'Подключение к рециркуляции',
}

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
  project.run((d) => (findItem(d, props.itemId)![flag] = value))
}

function setHeight(v: number | null) {
  if (v === null) return
  liveEdit((d) => (findItem(d, props.itemId)!.heightCm = Math.round(v)))
}

function remove() {
  project.run((d) => cmd.deleteItem(d, props.itemId))
  editor.select(null)
}

function togglePipeEdit() {
  editor.pipeEditItemId = editor.pipeEditItemId === props.itemId ? null : props.itemId
}
</script>

<template>
  <section v-if="item && entry" class="panel">
    <div class="panel-title">
      {{ entry.category === 'collector' ? 'Свойства коллектора' : `Свойства объекта: ${entry.name}` }}
    </div>
    <div class="field col">
      <span>Имя</span>
      <n-input v-model:value="nameDraft" size="tiny" @blur="applyName" @keyup.enter="applyName" />
    </div>
    <div class="field">
      <span>Габариты, м</span>
      <b>{{ entry.width }} × {{ entry.depth }}</b>
    </div>
    <div class="field">
      <span>Высота над полом, см</span>
      <n-input-number size="tiny" :value="item.heightCm" :min="0" :max="300" :step="5" @update:value="setHeight" />
    </div>

    <div v-for="row in rows" :key="row.kind" class="water">
      <div class="water-title" :style="{ borderColor: row.color }">{{ row.title }}</div>
      <n-select
        size="tiny"
        :value="row.target"
        :options="targetOptions(row.kind)"
        @update:value="(v: string) => connect(row.kind, v)"
      />
      <div class="field">
        <span>Диаметр, мм</span>
        <n-select
          size="tiny"
          style="width: 80px"
          :disabled="row.kind === 'recirc'"
          :value="row.diameter"
          :options="(row.kind === 'recirc' ? [RECIRC_DIAMETER] : entry.diameters).map((d) => ({ label: String(d), value: d }))"
          @update:value="(v: number) => setDiameter(row.kind, v)"
        />
      </div>
      <div v-if="entry.category === 'collector'" class="field">
        <span>Тип обвязки</span>
        <span class="muted">N1 (в разработке)</span>
      </div>
      <div v-if="row.length" class="field">
        <span>Метраж трубы</span>
        <b>
          {{ row.length.total.toFixed(2) }} м
          <span v-if="row.length.vertical" class="muted">(в т.ч. по вертикали {{ row.length.vertical.toFixed(2) }})</span>
        </b>
      </div>
    </div>

    <div v-if="incoming.length" class="water">
      <div class="water-title">Подключено: {{ incoming.length }}</div>
      <div v-for="x in incoming" :key="x.pipe.id" class="field">
        <span :style="{ color: WATER_KIND_COLOR[x.pipe.kind] }">● {{ x.from!.name }}</span>
        <span>{{ pipeLength(doc, x.pipe).total.toFixed(2) }} м</span>
      </div>
    </div>

    <template v-if="entry.category === 'consumer'">
      <n-checkbox :checked="item.builtIn" @update:checked="(v: boolean) => setFlag('builtIn', v)">Встройка</n-checkbox>
      <n-checkbox
        v-if="entry.installation"
        :checked="item.installation"
        @update:checked="(v: boolean) => setFlag('installation', v)"
      >
        Инсталляция
      </n-checkbox>
      <n-checkbox
        v-if="entry.sharedRoute"
        :checked="item.sharedRoute"
        @update:checked="(v: boolean) => setFlag('sharedRoute', v)"
      >
        Общий маршрут труб
      </n-checkbox>
    </template>

    <div v-if="hasPipes" class="buttons">
      <n-button size="tiny" :type="editor.pipeEditItemId === item.id ? 'primary' : 'default'" @click="togglePipeEdit">
        {{ editor.pipeEditItemId === item.id ? 'Зафиксировать трассы' : 'Редактировать трассы' }}
      </n-button>
      <n-button size="tiny" @click="project.run((d) => cmd.resetPipeRoutes(d, item!.id))">Сбросить трассы</n-button>
      <n-button v-if="hasInterFloor" size="tiny" @click="project.run((d) => cmd.flipRiser(d, item!.id))">
        Изменить направление спуска
      </n-button>
    </div>
    <div class="buttons">
      <n-button size="tiny" @click="project.run((d) => cmd.rotateItem(d, item!.id, 45))">↻ 45°</n-button>
      <n-button size="tiny" @click="project.run((d) => cmd.rotateItem(d, item!.id, 90))">↻ 90°</n-button>
      <n-button size="tiny" type="error" ghost @click="remove">Удалить</n-button>
    </div>
  </section>
</template>

<style scoped>
.water {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
  background: #25272b;
  border-radius: 4px;
}
.water-title {
  font-size: 12px;
  font-weight: 600;
  border-left: 3px solid #6b7280;
  padding-left: 6px;
}
.muted {
  color: #9ca3af;
  font-weight: normal;
}
</style>
