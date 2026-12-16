<script setup lang="ts">
import { computed } from 'vue'
import { CATALOG } from '../core/catalog'
import { materialsFor, type Material } from '../core/materials'
import { ERASER, useEditorStore, type Placing } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { notify } from './notify'
import PlanCard from './PlanCard.vue'
import { itemIconUrl, publicUrl } from './itemIcons'
import KeyButton from './KeyButton.vue'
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

/** кисть материала: повторный клик по той же плитке выключает её */
function toggleBrush(key: string) {
  if (editor.view === '3d') return notify.warning('Материалы накладываются в 2D-режиме')
  editor.brush = editor.brush === key ? null : key
}

const wallMaterials = materialsFor('wall')
const floorMaterials = materialsFor('floor')
const materialTip = (m: Material) => `${m.name}, λ = ${m.conductivity} Вт/(м·К)`
const swatchStyle = (m: Material) => ({
  backgroundColor: tokenVar(m.colorToken),
  backgroundImage: `url(${publicUrl(m.texture)})`,
})

const TITLES = { markup: 'Разметка', water: 'Водоснабжение', textures: 'Текстуры' } as const

const stubs = [
  { label: 'Радиатор', icon: 'pi pi-bars' },
  { label: 'Конвектор', icon: 'pi pi-minus' },
]
</script>

<template>
  <aside class="palette">
    <div class="palette-head">{{ TITLES[editor.tab] }}</div>

    <div class="palette-body">
      <template v-if="editor.tab === 'markup'">
        <div class="section-label">План этажа</div>
        <PlanCard @loaded="emit('planLoaded')" />

        <div class="section-label">Контуры</div>
        <KeyButton
          v-tooltip.right="
            hasOutline ? 'Нарисовать помещение по точкам' : 'Первый контур этажа станет холстом: внешний контур со стенами'
          "
          label="По точкам"
          icon="pi pi-pencil"
          action="drawPolygon"
          :severity="editor.mode === 'drawPolygon' ? undefined : 'secondary'"
          size="small"
          fluid
          @click="editor.startDrawing('drawPolygon')"
        />
        <KeyButton
          label="Прямоугольником"
          icon="pi pi-stop"
          action="drawRect"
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

      <template v-else-if="editor.tab === 'textures'">
        <div class="section-label">Стены — клик по стене</div>
        <div class="tiles">
          <button
            v-for="m in wallMaterials"
            :key="m.key"
            v-tooltip.bottom="materialTip(m)"
            type="button"
            class="tile tile--brush"
            :class="{ 'tile--active': editor.brush === m.key }"
            :aria-pressed="editor.brush === m.key"
            @click="toggleBrush(m.key)"
          >
            <span class="tile-swatch" :style="swatchStyle(m)" />
            <span>{{ m.name }}</span>
          </button>
        </div>

        <div class="section-label">Полы — клик в помещении</div>
        <div class="tiles">
          <button
            v-for="m in floorMaterials"
            :key="m.key"
            v-tooltip.bottom="materialTip(m)"
            type="button"
            class="tile tile--brush"
            :class="{ 'tile--active': editor.brush === m.key }"
            :aria-pressed="editor.brush === m.key"
            @click="toggleBrush(m.key)"
          >
            <span class="tile-swatch" :style="swatchStyle(m)" />
            <span>{{ m.name }}</span>
          </button>
          <button
            v-tooltip.bottom="'Снять материал со стены или пола'"
            type="button"
            class="tile tile--brush"
            :class="{ 'tile--active': editor.brush === ERASER }"
            :aria-pressed="editor.brush === ERASER"
            @click="toggleBrush(ERASER)"
          >
            <span class="tile-swatch tile-swatch--none pi pi-eraser" />
            <span>Без материала</span>
          </button>
        </div>
      </template>

      <template v-else>
        <div class="section-label">Перетащите прибор в помещение</div>
        <div class="tiles">
          <div
            v-for="e in CATALOG"
            :key="e.key"
            v-tooltip.bottom="`${e.name}, ${Math.round(e.width * 100)}×${Math.round(e.depth * 100)}×${Math.round(e.height * 100)} см`"
            class="tile"
            @pointerdown="startPlacing($event, { kind: 'item', type: e.key })"
          >
            <span class="tile-item-icon" :style="{ '--icon': `url(${itemIconUrl(e.key)})` }" />
            <span class="tile-caption">
              <span class="tile-dot" :style="{ background: tokenVar(e.colorToken) }" />
              {{ e.short }}
            </span>
          </div>
        </div>
      </template>
    </div>
  </aside>
</template>

<style scoped>
/* палитра лежит поверх сцены: своего фона нет, «стеклянные» только заголовок, плитки и кнопки;
   в промежутки между ними клики проходят в сцену */
.palette {
  width: 256px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
}
.palette-head {
  padding: 10px 14px;
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text-primary);
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-inset-glow);
}
.palette .palette-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  scrollbar-width: none;
  pointer-events: none;
}
.palette-body > * {
  pointer-events: auto;
}
/* подпись секции прямо над сценой — с тенью, чтобы читалась на светлых стенах */
.section-label {
  margin-top: 4px;
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: var(--text-secondary);
  text-shadow:
    0 0 3px var(--surface-darkest),
    0 1px 2px var(--surface-darkest);
}
.palette-body > .tiles {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  pointer-events: none;
}
.tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px 4px 8px;
  pointer-events: auto;
  background: var(--glass-bg-strong);
  backdrop-filter: var(--glass-blur);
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
  background: var(--glass-bg-strong);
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
.tile-item-icon {
  width: 34px;
  height: 34px;
  background: var(--text-primary);
  mask: var(--icon) center / contain no-repeat;
}
.tile-caption {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.tile-dot {
  width: 7px;
  height: 7px;
  flex-shrink: 0;
  border-radius: 50%;
}
.tile--brush {
  cursor: pointer;
  font-family: inherit;
}
.tile--active,
.tile--active:hover {
  border-color: var(--accent);
  color: var(--text-primary);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
}
.tile-swatch {
  width: 44px;
  height: 30px;
  border-radius: 4px;
  border: 1px solid var(--border-subtle);
  background-size: cover;
  background-position: center;
}
.tile-swatch--none {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-lg);
  color: var(--text-muted);
}
.tile-icon {
  height: 18px;
  font-size: var(--font-size-lg);
  color: var(--text-muted);
}
</style>
