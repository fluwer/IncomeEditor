<script setup lang="ts">
import { ref } from 'vue'
import Checkbox from 'primevue/checkbox'
import Menu from 'primevue/menu'
import Popover from 'primevue/popover'
import SelectButton from 'primevue/selectbutton'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'

/**
 * Шапка редактора по образцу верхней панели CRM (AppShell.vue):
 * 52px, --header-bg, путь «Проекты › Проект», кнопки-иконки справа.
 */
const editor = useEditorStore()
const project = useProjectStore()
const emit = defineEmits<{ menu: [key: string] }>()

const logo = `${import.meta.env.BASE_URL}brand/logo.svg`

const viewOptions = [
  { label: '2D план', value: '2d' },
  { label: '3D', value: '3d' },
]

const projectMenu = ref<InstanceType<typeof Menu> | null>(null)
const projectMenuItems = [
  { label: 'Мои проекты', icon: 'pi pi-folder', command: () => emit('menu', 'projects') },
  { separator: true },
  { label: 'Экспорт в файл', icon: 'pi pi-download', command: () => emit('menu', 'export') },
  { label: 'Импорт из файла', icon: 'pi pi-upload', command: () => emit('menu', 'import') },
]

const displayPopover = ref<InstanceType<typeof Popover> | null>(null)

function rename(e: Event) {
  const name = (e.target as HTMLInputElement).value.trim()
  if (name) project.run((d) => (d.name = name))
}

function setView(v: '2d' | '3d' | null) {
  if (v && v !== editor.view) editor.setView(v)
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen()
}
</script>

<template>
  <header class="topbar">
    <div class="topbar-start">
      <button type="button" class="brand" aria-label="Мои проекты" @click="emit('menu', 'projects')">
        <img class="brand-mark" :src="logo" alt="" />
        <span class="brand-text">
          <span class="brand-name">Income</span>
          <span class="brand-sub">Редактор планировок</span>
        </span>
      </button>
      <nav class="crumbs" aria-label="Путь">
        <button type="button" class="crumb" @click="emit('menu', 'projects')">Проекты</button>
        <span class="pi pi-angle-right crumb-sep" />
        <input
          class="crumb crumb--current"
          :value="project.doc.name"
          aria-label="Название проекта"
          @change="rename"
        />
      </nav>
    </div>

    <div class="topbar-end">
      <button
        v-tooltip.bottom="'Отменить (Ctrl+Z)'"
        type="button"
        class="icon-btn"
        aria-label="Отменить"
        :disabled="!project.canUndo"
        @click="project.undo()"
      >
        <span class="pi pi-undo" />
      </button>
      <button
        v-tooltip.bottom="'Повторить (Ctrl+Shift+Z)'"
        type="button"
        class="icon-btn"
        aria-label="Повторить"
        :disabled="!project.canRedo"
        @click="project.redo()"
      >
        <!-- в primeicons нет «повторить» — зеркальная «отменить» -->
        <span class="pi pi-undo flip" />
      </button>

      <SelectButton
        :model-value="editor.view"
        :options="viewOptions"
        option-label="label"
        option-value="value"
        :allow-empty="false"
        size="small"
        @update:model-value="setView"
      />

      <button
        v-tooltip.bottom="'Отображение'"
        type="button"
        class="icon-btn"
        aria-label="Отображение"
        @click="displayPopover?.toggle($event)"
      >
        <span class="pi pi-eye" />
      </button>
      <Popover ref="displayPopover">
        <div class="display-options">
          <label class="check"><Checkbox v-model="editor.layers.roomNames" binary />Подписи помещений</label>
          <label class="check"><Checkbox v-model="editor.layers.roomSizes" binary />Размеры помещений</label>
          <label class="check"><Checkbox v-model="editor.layers.pipes" binary />Трубы</label>
          <label class="check"><Checkbox v-model="editor.layers.plans" binary />Планы</label>
          <label class="check"><Checkbox v-model="editor.seeOnlyCurrentFloor" binary />В 3D только текущий этаж</label>
          <label class="check"><Checkbox v-model="editor.wallCutaway" binary />Высота стен с обрезкой</label>
          <label class="check"><Checkbox v-model="editor.snap.enabled" binary />Привязка к сетке 5 см</label>
        </div>
      </Popover>

      <button
        v-tooltip.bottom="'Полный экран'"
        type="button"
        class="icon-btn"
        aria-label="Полный экран"
        @click="toggleFullscreen"
      >
        <span class="pi pi-window-maximize" />
      </button>
      <button
        type="button"
        class="icon-btn"
        aria-label="Меню проекта"
        aria-haspopup="true"
        @click="projectMenu?.toggle($event)"
      >
        <span class="pi pi-ellipsis-v" />
      </button>
      <Menu ref="projectMenu" :model="projectMenuItems" popup />
    </div>
  </header>
</template>

<style scoped>
.topbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: 52px;
  padding: 0 16px 0 12px;
  background: var(--header-bg);
  border-bottom: 1px solid var(--header-border);
}
.topbar-start {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
}
.brand {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 40px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.brand-mark {
  display: block;
  width: 32px;
  height: 32px;
  object-fit: contain;
}
.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.15;
}
.brand-name {
  font-weight: 700;
  font-size: var(--font-size-base);
  white-space: nowrap;
}
.brand-sub {
  font-size: var(--font-size-2xs);
  color: var(--text-muted);
  white-space: nowrap;
}
.crumbs {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.crumb {
  flex-shrink: 0;
  padding: 4px 6px;
  border: 1px solid transparent;
  border-radius: var(--radius-field);
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: var(--font-size-sm);
  white-space: nowrap;
  cursor: pointer;
}
.crumb:hover {
  background: var(--surface-mid);
  color: var(--text-primary);
}
.crumb--current {
  flex-shrink: 1;
  min-width: 0;
  width: 280px;
  color: var(--text-primary);
  font-weight: 600;
  cursor: text;
}
.crumb--current:hover {
  background: transparent;
  border-color: var(--border-subtle);
}
.crumb--current:focus {
  outline: none;
  border-color: var(--accent);
  background: var(--surface-dark);
}
.crumb-sep {
  font-size: var(--font-size-xs);
  color: var(--text-muted);
}
.topbar-end {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 4px;
}
.topbar-end .p-selectbutton {
  margin: 0 8px;
}
.icon-btn {
  position: relative;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: var(--radius-field);
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}
.icon-btn:hover:not(:disabled) {
  background: var(--surface-mid);
  color: var(--text-primary);
}
.icon-btn:disabled {
  color: var(--text-muted);
  opacity: 0.5;
  cursor: default;
}
.flip {
  transform: scaleX(-1);
}
.display-options {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
</style>
