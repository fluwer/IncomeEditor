<script setup lang="ts">
import { defineAsyncComponent, onMounted, ref, watch } from 'vue'
import Toast from 'primevue/toast'
import { useToast } from 'primevue/usetoast'
import { clearDraft, stashDraft, takeDraft } from './api/draftBuffer'
import { localRepository } from './api/localRepository'
import { newId } from './core/ids'
import { createEmptyProject } from './core/model'
import { parseProjectFile, type ProjectFile } from './core/schema'
import PlanCanvas from './editor2d/PlanCanvas.vue'
import { useEditorStore } from './stores/editor'
import { useProjectStore } from './stores/project'
import AppConfirmDialog from './ui/AppConfirmDialog.vue'
import FloorPanel from './ui/FloorPanel.vue'
import { bindToast, notify } from './ui/notify'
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

bindToast(useToast())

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
  <div class="app">
    <StartScreen v-if="!opened" @open="openProject" @create="createProject" @import="importProject" />
    <template v-else>
      <TopBar @menu="onMenu" />
      <div class="editor-body">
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
    <AppConfirmDialog />
    <Toast position="top-right" />
  </div>
</template>

<style>
/* Раскладка редактора — по образцу EstimateEditorView из CRM:
   колонка на --surface-darkest, панели-карточки с рамкой. */
html,
body,
#app {
  height: 100%;
  overflow: hidden;
}
.app {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.editor-body {
  flex: 1;
  display: flex;
  gap: 8px;
  min-height: 0;
  padding: 8px 10px;
}
.stage {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
}
.props {
  width: 300px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
}

/* Панель свойств: карточка CRM, заголовок секции — как подписи секций в редакторе сметы */
.panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background: var(--surface-dark);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-inset-glow);
}
.panel-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: var(--text-secondary);
}
.field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: var(--font-size-sm);
}
.field > span:first-child,
.field > label:first-child {
  color: var(--text-muted);
  flex-shrink: 0;
}
.field .p-inputnumber {
  width: 120px;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.hint-text {
  font-size: var(--font-size-xs);
  color: var(--text-muted);
}
.ok {
  color: var(--status-success);
}
.warn {
  color: var(--status-warn);
}
.check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  cursor: pointer;
}
</style>
