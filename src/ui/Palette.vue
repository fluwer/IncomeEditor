<script setup lang="ts">
import { computed } from 'vue'
import Button from 'primevue/button'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import Tabs from 'primevue/tabs'
import { CATALOG } from '../core/catalog'
import { useEditorStore, type Placing, type Tab as EditorTab } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { notify } from './notify'
import PlanCard from './PlanCard.vue'
import { tokenVar } from './tokens'

const editor = useEditorStore()
const project = useProjectStore()

const emit = defineEmits<{ planLoaded: [] }>()

const hasOutline = computed(() => project.doc.rooms.some((r) => r.floor === editor.floor && r.kind === 'outline'))

function startPlacing(e: PointerEvent, placing: Placing) {
  if (e.button !== 0) return
  e.preventDefault()
  if (editor.view === '3d') return notify.warning('Расстановка доступна в 2D-режиме')
  if (editor.mode === 'drawPolygon' || editor.mode === 'drawRect' || editor.mode === 'editRoom') editor.resetModes()
  editor.placing = placing
}


const stubs = [
  { label: 'Радиатор', icon: 'pi pi-bars' },
  { label: 'Конвектор', icon: 'pi pi-minus' },
]
</script>

<template>
  <aside class="palette">
    <Tabs :value="editor.tab" @update:value="(v) => (editor.tab = v as EditorTab)">
      <TabList>
        <Tab value="markup">Разметка</Tab>
        <Tab value="water">Водоснабжение</Tab>
      </TabList>
    </Tabs>

    <div class="palette-body">
      <template v-if="editor.tab === 'markup'">
        <div class="section-label">План этажа</div>
        <PlanCard @loaded="emit('planLoaded')" />

        <div class="section-label">Контуры</div>
        <Button
          v-tooltip.right="
            hasOutline ? 'Нарисовать помещение по точкам' : 'Первый контур этажа станет холстом: внешний контур со стенами'
          "
          label="По точкам"
          icon="pi pi-pencil"
          :severity="editor.mode === 'drawPolygon' ? undefined : 'secondary'"
          size="small"
          fluid
          @click="editor.startDrawing('drawPolygon')"
        />
        <Button
          label="Прямоугольником"
          icon="pi pi-stop"
          :severity="editor.mode === 'drawRect' ? undefined : 'secondary'"
          size="small"
          fluid
          @click="editor.startDrawing('drawRect')"
        />

        <div class="section-label">Элементы</div>
        <div class="tiles">
          <div class="tile" @pointerdown="startPlacing($event, { kind: 'door', opening: 'door' })">
            <span class="tile-mark tile-mark--door" />
            <span>Дверь</span>
          </div>
          <div class="tile" @pointerdown="startPlacing($event, { kind: 'door', opening: 'window' })">
            <span class="tile-mark tile-mark--window" />
            <span>Окно</span>
          </div>
          <div v-for="s in stubs" :key="s.label" v-tooltip.bottom="'В разработке'" class="tile tile--disabled">
            <span :class="s.icon" class="tile-icon" />
            <span>{{ s.label }}</span>
          </div>
        </div>
      </template>

      <template v-else>
        <div class="section-label">Перетащите прибор в помещение</div>
        <div class="tiles">
          <div
            v-for="e in CATALOG"
            :key="e.key"
            v-tooltip.bottom="`${e.name}, ${e.width}×${e.depth} м`"
            class="tile"
            @pointerdown="startPlacing($event, { kind: 'item', type: e.key })"
          >
            <span class="tile-mark" :style="{ background: tokenVar(e.colorToken) }" />
            <span>{{ e.short }}</span>
          </div>
        </div>
      </template>
    </div>
  </aside>
</template>

<style scoped>
.palette {
  width: 256px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--surface-dark);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-inset-glow);
  overflow: hidden;
}
.palette-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  overflow-y: auto;
}
.section-label {
  margin-top: 4px;
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: var(--text-secondary);
}
.tiles {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px 4px 8px;
  background: var(--surface-darkest);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-field);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  text-align: center;
  cursor: grab;
  user-select: none;
  touch-action: none;
  transition: border-color 0.15s, color 0.15s, background 0.15s;
}
.tile:hover {
  border-color: var(--accent);
  color: var(--text-primary);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}
.tile--disabled,
.tile--disabled:hover {
  opacity: 0.45;
  cursor: not-allowed;
  border-color: var(--border-subtle);
  background: var(--surface-darkest);
  color: var(--text-secondary);
}
.tile-mark {
  width: 28px;
  height: 18px;
  border-radius: 4px;
}
.tile-mark--door {
  height: 6px;
  margin: 6px 0;
  background: var(--plan-door);
}
.tile-mark--window {
  width: 30px;
  height: 8px;
  margin: 5px 0;
  background: var(--plan-window-fill);
  border: 1px solid var(--plan-window);
  border-radius: 2px;
  background-image: linear-gradient(var(--plan-window), var(--plan-window));
  background-size: 100% 1px;
  background-position: center;
  background-repeat: no-repeat;
}
.tile-icon {
  height: 18px;
  font-size: var(--font-size-lg);
  color: var(--text-muted);
}
</style>
