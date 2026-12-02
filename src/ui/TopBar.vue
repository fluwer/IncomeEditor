<script setup lang="ts">
import { NButton, NCheckbox, NDropdown, NPopover, NTooltip } from 'naive-ui'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'

const editor = useEditorStore()
const project = useProjectStore()

const emit = defineEmits<{ menu: [key: string] }>()

const menuOptions = [
  { label: 'Мои проекты', key: 'projects' },
  { type: 'divider', key: 'd1' },
  { label: 'Экспорт в файл (.json)', key: 'export' },
  { label: 'Импорт из файла', key: 'import' },
]

function rename(e: Event) {
  const name = (e.target as HTMLInputElement).value.trim()
  if (name) project.run((d) => (d.name = name))
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen()
}
</script>

<template>
  <header class="topbar">
    <div class="row">
      <n-dropdown trigger="click" :options="menuOptions" @select="(k: string) => emit('menu', k)">
        <n-button quaternary size="small">Меню</n-button>
      </n-dropdown>
      <n-popover trigger="click" placement="bottom-start">
        <template #trigger>
          <n-button quaternary size="small">Отображение</n-button>
        </template>
        <div class="checks">
          <n-checkbox v-model:checked="editor.layers.labels">Подписи помещений</n-checkbox>
          <n-checkbox v-model:checked="editor.layers.pipes">Трубы</n-checkbox>
          <n-checkbox v-model:checked="editor.layers.plans">Планы</n-checkbox>
          <n-checkbox v-model:checked="editor.seeOnlyCurrentFloor">В 3D — только текущий этаж</n-checkbox>
          <n-checkbox v-model:checked="editor.snap.enabled">Привязка к сетке (5 см)</n-checkbox>
        </div>
      </n-popover>
      <input class="title" :value="project.doc.name" title="Название проекта" @change="rename" />
      <div class="spacer" />
      <n-tooltip>
        <template #trigger>
          <n-button size="small" quaternary :disabled="!project.canUndo" @click="project.undo()">↶</n-button>
        </template>
        Отменить (Ctrl+Z)
      </n-tooltip>
      <n-tooltip>
        <template #trigger>
          <n-button size="small" quaternary :disabled="!project.canRedo" @click="project.redo()">↷</n-button>
        </template>
        Повторить (Ctrl+Shift+Z)
      </n-tooltip>
      <n-button
        size="small"
        :type="editor.view === '3d' ? 'primary' : 'default'"
        @click="editor.setView(editor.view === '3d' ? '2d' : '3d')"
      >
        {{ editor.view === '3d' ? '2D план' : 'Проекция 3D' }}
      </n-button>
      <n-button size="small" quaternary @click="toggleFullscreen">⛶</n-button>
    </div>
    <div class="tabs">
      <button :class="{ active: editor.tab === 'markup' }" @click="editor.tab = 'markup'">Разметка плана</button>
      <button :class="{ active: editor.tab === 'water' }" @click="editor.tab = 'water'">Водоснабжение</button>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  background: #1b1c1f;
  border-bottom: 1px solid #2f3237;
}
.row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
}
.title {
  margin-left: 12px;
  color: #9ca3af;
  font-size: 13px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 3px;
  padding: 2px 6px;
  width: 260px;
}
.title:hover,
.title:focus {
  border-color: #3a3d43;
  outline: none;
  color: #e5e7eb;
}
.spacer {
  flex: 1;
}
.checks {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tabs {
  display: flex;
}
.tabs button {
  background: #25272b;
  color: #cbd5e1;
  border: none;
  padding: 5px 16px;
  font-size: 12px;
  cursor: pointer;
}
.tabs button.active {
  background: #0f9d8a;
  color: #fff;
}
</style>
