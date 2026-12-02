<script setup lang="ts">
import { computed } from 'vue'
import { NButton, NTooltip } from 'naive-ui'
import { CATALOG } from '../core/catalog'
import { DEFAULT_DOOR_WIDTH, useEditorStore, type Placing } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { notify } from './notify'
import { importPlan } from './planImport'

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

async function loadPlan() {
  if (await importPlan(editor.floor)) emit('planLoaded')
}

const stubs = ['Окна', 'Радиатор', 'Конвектор']
</script>

<template>
  <aside class="palette">
    <template v-if="editor.tab === 'markup'">
      <div class="group-title">План</div>
      <n-button size="small" block @click="loadPlan">Загрузить план</n-button>

      <div class="group-title">Контуры</div>
      <n-tooltip placement="right">
        <template #trigger>
          <n-button
            size="small"
            block
            :type="editor.mode === 'drawPolygon' ? 'primary' : 'default'"
            @click="editor.startDrawing('drawPolygon')"
          >
            ✎ По точкам
          </n-button>
        </template>
        {{ hasOutline ? 'Нарисовать помещение по точкам' : 'Первый контур этажа станет холстом (внешний контур со стенами)' }}
      </n-tooltip>
      <n-button
        size="small"
        block
        :type="editor.mode === 'drawRect' ? 'primary' : 'default'"
        @click="editor.startDrawing('drawRect')"
      >
        ▭ Прямоугольником
      </n-button>

      <div class="group-title">Элементы</div>
      <div class="tiles">
        <div class="tile" @pointerdown="startPlacing($event, { kind: 'door', width: DEFAULT_DOOR_WIDTH })">
          <div class="swatch door" />
          <span>Дверь</span>
        </div>
        <div v-for="s in stubs" :key="s" class="tile disabled" title="В разработке">
          <div class="swatch" />
          <span>{{ s }}</span>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="group-title">Приборы — перетащите в помещение</div>
      <div class="tiles">
        <div
          v-for="e in CATALOG"
          :key="e.key"
          class="tile"
          :title="`${e.name}, ${e.width}×${e.depth} м`"
          @pointerdown="startPlacing($event, { kind: 'item', type: e.key })"
        >
          <div class="swatch" :style="{ background: e.color }" />
          <span>{{ e.short }}</span>
        </div>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.palette {
  width: 190px;
  padding: 8px;
  background: #1f2125;
  border-right: 1px solid #2f3237;
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
}
.group-title {
  margin-top: 6px;
  font-size: 11px;
  color: #9ca3af;
  text-transform: uppercase;
  letter-spacing: 0.04em;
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
  gap: 4px;
  padding: 6px 4px;
  background: #2a2c31;
  border: 1px solid #34373d;
  border-radius: 4px;
  font-size: 11px;
  color: #e5e7eb;
  text-align: center;
  cursor: grab;
  user-select: none;
  touch-action: none;
}
.tile:hover {
  border-color: #0f9d8a;
}
.tile.disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.swatch {
  width: 28px;
  height: 18px;
  border-radius: 3px;
  background: #4b5563;
}
.swatch.door {
  background: #d6c7a1;
  width: 28px;
  height: 6px;
  margin: 6px 0;
}
</style>
