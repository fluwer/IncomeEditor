<script setup lang="ts">
import { computed } from 'vue'
import Button from 'primevue/button'
import Slider from 'primevue/slider'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import * as cmd from '../core/commands'
import { liveEdit } from './liveEdit'
import { notify } from './notify'
import { importPlan } from './planImport'

/**
 * План этажа в палитре: всегда видно, что план загружен, даже если он скрыт.
 * Прозрачность не опускается до нуля — скрывают план «глазом», и это видно по иконке.
 */
const emit = defineEmits<{ loaded: [] }>()

const editor = useEditorStore()
const project = useProjectStore()

const plan = computed(() => project.doc.floors[editor.floor]?.plan ?? null)
const thumb = computed(() => (plan.value ? project.assets[plan.value.assetId] : undefined))
const isSelected = computed(() => editor.selection?.kind === 'plan' && editor.selection.floor === editor.floor)

async function load() {
  if (await importPlan(editor.floor)) emit('loaded')
}

function toggleVisible() {
  const f = editor.floor
  project.run((d) => {
    const p = d.floors[f].plan
    if (p) p.visible = !p.visible
  })
}

function setOpacity(v: number | number[]) {
  const f = editor.floor
  const value = Array.isArray(v) ? v[0] : v
  liveEdit((d) => {
    const p = d.floors[f].plan
    if (p) p.opacity = value
  })
}

function configure() {
  editor.layers.plans = true
  if (plan.value && !plan.value.visible) toggleVisible()
  editor.select({ kind: 'plan', floor: editor.floor })
}

function remove() {
  const f = editor.floor
  project.run((d) => {
    d.floors[f].plan = null
  })
  if (editor.selection?.kind === 'plan') editor.select(null)
}

/** скопировать картинку плана — вставляется на другом этаже этого же проекта */
function copy() {
  if (!plan.value) return
  editor.clipboardPlan = { plan: JSON.parse(JSON.stringify(plan.value)), floor: editor.floor, projectId: project.doc.id }
  notify.success('План скопирован — вставьте его на другом этаже')
}

/** что можно вставить на этот этаж: буфер из этого проекта, картинка на месте */
const pasteSource = computed(() => {
  const clip = editor.clipboardPlan
  if (!clip || clip.projectId !== project.doc.id || !project.assets[clip.plan.assetId]) return null
  return clip
})

function paste() {
  const clip = pasteSource.value
  if (!clip) return
  const f = editor.floor
  project.run((d) => cmd.pasteFloorPlan(d, f, clip.plan))
  emit('loaded')
}
</script>

<template>
  <template v-if="!plan">
    <Button label="Загрузить план" icon="pi pi-image" severity="secondary" size="small" fluid @click="load" />
    <Button
      v-if="pasteSource"
      :label="`Вставить план с этажа ${pasteSource.floor}`"
      icon="pi pi-clipboard"
      severity="secondary"
      size="small"
      fluid
      @click="paste"
    />
  </template>

  <div v-else class="plan-card v2-nested" :class="{ 'plan-card--hidden': !plan.visible, 'plan-card--on': isSelected }">
    <div class="head">
      <div class="thumb">
        <img v-if="thumb" :src="thumb" alt="" />
      </div>
      <div class="text">
        <span class="name" :title="plan.name">{{ plan.name }}</span>
        <span class="status" :class="plan.calibrated ? 'ok' : 'warn'">
          {{ plan.calibrated ? 'откалиброван' : 'не откалиброван' }}
        </span>
      </div>
      <Button
        v-tooltip.top="plan.visible ? 'Скрыть план' : 'Показать план'"
        :icon="plan.visible ? 'pi pi-eye' : 'pi pi-eye-slash'"
        severity="secondary"
        text
        rounded
        size="small"
        :aria-label="plan.visible ? 'Скрыть план' : 'Показать план'"
        @click="toggleVisible"
      />
    </div>

    <div class="opacity">
      <span class="kit-label">Прозрачность</span>
      <span class="kit-label">{{ Math.round(plan.opacity * 100) }}%</span>
    </div>
    <Slider
      :model-value="plan.opacity"
      :min="0.05"
      :max="1"
      :step="0.01"
      :disabled="!plan.visible"
      class="slider"
      @update:model-value="setOpacity"
    />

    <div class="actions">
      <Button
        v-tooltip.top="'Поворот, ширина, калибровка'"
        label="Настроить"
        icon="pi pi-sliders-h"
        severity="secondary"
        size="small"
        @click="configure"
      />
      <Button
        v-tooltip.top="'Заменить картинку'"
        icon="pi pi-refresh"
        severity="secondary"
        size="small"
        aria-label="Заменить план"
        @click="load"
      />
      <Button
        v-tooltip.top="'Скопировать план на другой этаж'"
        icon="pi pi-copy"
        severity="secondary"
        size="small"
        aria-label="Скопировать план"
        @click="copy"
      />
      <Button
        v-tooltip.top="'Удалить план'"
        icon="pi pi-trash"
        severity="danger"
        text
        size="small"
        aria-label="Удалить план"
        @click="remove"
      />
    </div>
  </div>
</template>

<style scoped>
.plan-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  transition: border-color 0.15s, opacity 0.15s;
}
.plan-card--on {
  border-color: var(--accent);
}
.plan-card--hidden .thumb,
.plan-card--hidden .text {
  opacity: 0.45;
}
.head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.thumb {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
  background: var(--surface-mid);
  overflow: hidden;
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.text {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.name {
  font-size: var(--font-size-sm);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.status {
  font-size: var(--font-size-xs);
}
.opacity {
  display: flex;
  justify-content: space-between;
}
.slider {
  margin: 4px 6px 6px;
}
.actions {
  display: flex;
  gap: 6px;
}
.actions > :first-child {
  flex: 1;
}
</style>
