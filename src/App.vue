<script setup lang="ts">
import { defineAsyncComponent, onMounted, ref, watch } from 'vue'
import { darkTheme, dateRuRU, NConfigProvider, ruRU, type GlobalThemeOverrides } from 'naive-ui'
import { clearDraft, stashDraft, takeDraft } from './api/draftBuffer'
import { localRepository } from './api/localRepository'
import { newId } from './core/ids'
import { createEmptyProject } from './core/model'
import { parseProjectFile, type ProjectFile } from './core/schema'
import PlanCanvas from './editor2d/PlanCanvas.vue'
import { useEditorStore } from './stores/editor'
import { useProjectStore } from './stores/project'
import FloorPanel from './ui/FloorPanel.vue'
import { notify } from './ui/notify'
import Overlays from './ui/Overlays.vue'
import Palette from './ui/Palette.vue'
import { pickFile } from './ui/planImport'
import SelectionPanel from './ui/SelectionPanel.vue'
import StartScreen from './ui/StartScreen.vue'
import StatusBar from './ui/StatusBar.vue'
import TopBar from './ui/TopBar.vue'

// three.js грузится только при первом переходе в 3D
const Viewer3D = defineAsyncComponent(() => import('./viewer3d/Viewer3D.vue'))

const project = useProjectStore()
const editor = useEditorStore()
const opened = ref(false)
const canvas = ref<InstanceType<typeof PlanCanvas> | null>(null)

const theme: GlobalThemeOverrides = {
  common: {
    primaryColor: '#0f9d8a',
    primaryColorHover: '#14b8a0',
    primaryColorPressed: '#0c7f70',
    primaryColorSuppl: '#0f9d8a',
    fontSize: '13px',
  },
}

// ─── Проекты ───────────────────────────────────────────────────────────────

function toFile(): ProjectFile {
  return { format: 'income-editor-project', doc: JSON.parse(JSON.stringify(project.doc)), assets: project.usedAssets() }
}

function openFile(file: ProjectFile) {
  project.load(file.doc, file.assets)
  editor.setFloor(1)
  editor.setView('2d')
  opened.value = true
  setUrlProject(file.doc.id)
  setTimeout(() => canvas.value?.fitFloor(), 50)
}

async function openProject(id: string) {
  try {
    const file = await localRepository.load(id)
    // правки, не успевшие попасть в IndexedDB перед закрытием страницы
    const draft = takeDraft(id)
    if (file && draft) {
      file.doc = draft
      await localRepository.save(file)
    }
    if (file) return openFile(file)
    // ключ пришёл извне (например, от бэкенда) — создаём проект с этим ключом
    await createProject('', id)
  } catch (e) {
    notify.error(`Не удалось открыть проект: ${(e as Error).message}`)
  }
}

async function createProject(name: string, id = newId()) {
  const doc = createEmptyProject(id, name.trim() || `Проект от ${new Date().toLocaleDateString('ru-RU')}`)
  const file: ProjectFile = { format: 'income-editor-project', doc, assets: {} }
  await localRepository.save(file)
  openFile(file)
}

async function importProject() {
  const f = await pickFile('.json,application/json')
  if (!f) return
  try {
    const file = parseProjectFile(JSON.parse(await f.text()))
    await localRepository.save(file)
    openFile(file)
    notify.success('Проект импортирован')
  } catch {
    notify.error('Файл не похож на проект редактора')
  }
}

function exportProject() {
  const blob = new Blob([JSON.stringify(toFile())], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${project.doc.name || 'project'}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}

function setUrlProject(id: string | null) {
  const url = new URL(location.href)
  if (id) url.searchParams.set('project_id', id)
  else url.searchParams.delete('project_id')
  history.replaceState(null, '', url)
}

async function onMenu(key: string) {
  if (key === 'projects') {
    await save()
    opened.value = false
    setUrlProject(null)
  } else if (key === 'export') exportProject()
  else if (key === 'import') await importProject()
}

// автосохранение
let saveTimer: ReturnType<typeof setTimeout> | undefined
async function save() {
  clearTimeout(saveTimer)
  if (!opened.value) return
  try {
    const file = toFile()
    await localRepository.save(file)
    // буфер больше не нужен, если с тех пор документ не менялся
    if (JSON.stringify(project.doc) === JSON.stringify(file.doc)) clearDraft(file.doc.id)
  } catch (e) {
    notify.error(`Не удалось сохранить проект: ${(e as Error).message}`)
  }
}
watch(
  () => [project.doc, project.assets],
  () => {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(save, 300)
  },
  { deep: true },
)
// при уходе со страницы: синхронно в аварийный буфер и сразу же в IndexedDB
function flush() {
  if (!opened.value) return
  stashDraft(project.doc)
  void save()
}
window.addEventListener('pagehide', flush)
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush())

onMounted(() => {
  const params = new URLSearchParams(location.search || location.hash.replace(/^#/, ''))
  const id = params.get('project_id') ?? params.get('projectId')
  if (id) void openProject(id)
})
</script>

<template>
  <n-config-provider
    :theme="darkTheme"
    :theme-overrides="theme"
    :locale="ruRU"
    :date-locale="dateRuRU"
    class="app"
  >
    <StartScreen v-if="!opened" @open="openProject" @create="createProject" @import="importProject" />
    <template v-else>
      <TopBar @menu="onMenu" />
      <div class="main">
        <Palette @plan-loaded="canvas?.fitFloor()" />
        <div class="stage">
          <PlanCanvas v-if="editor.view === '2d'" ref="canvas" />
          <Viewer3D v-else />
          <StatusBar @fit="canvas?.fitFloor()" />
        </div>
        <aside class="props">
          <FloorPanel />
          <SelectionPanel />
        </aside>
      </div>
    </template>
    <Overlays />
  </n-config-provider>
</template>

<style>
html,
body,
#app {
  margin: 0;
  height: 100%;
  background: #1b1c1f;
  color: #e5e7eb;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  overflow: hidden;
}
.app {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.main {
  flex: 1;
  display: flex;
  min-height: 0;
}
.stage {
  position: relative;
  flex: 1;
  min-width: 0;
}
.props {
  width: 280px;
  padding: 8px;
  background: #1f2125;
  border-left: 1px solid #2f3237;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  background: #232529;
  border: 1px solid #2f3237;
  border-radius: 6px;
  font-size: 12px;
}
.panel-title {
  font-weight: 600;
  font-size: 12px;
  color: #fff;
  padding-bottom: 4px;
  border-bottom: 1px solid #2f3237;
}
.field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.field > span:first-child {
  color: #9ca3af;
  flex-shrink: 0;
}
.field.col {
  flex-direction: column;
  align-items: stretch;
  gap: 3px;
}
.field .n-input-number {
  width: 110px;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}
.hint-text {
  font-size: 11px;
  color: #6b7280;
}
.ok {
  color: #34d399;
}
.warn {
  color: #fbbf24;
}
</style>
