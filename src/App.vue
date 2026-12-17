<script setup lang="ts">
import { defineAsyncComponent, nextTick, onMounted, ref, watch } from 'vue'
import Toast from 'primevue/toast'
import { useToast } from 'primevue/usetoast'
import { clearDraft, stashDraft, takeDraft } from './api/draftBuffer'
import { localRepository } from './api/localRepository'
import { newId } from './core/ids'
import { createEmptyProject } from './core/model'
import type { ProjectFile } from './core/schema'
import PlanCanvas from './editor2d/PlanCanvas.vue'
import { useEditorStore } from './stores/editor'
import { useSettingsStore } from './stores/settings'
import { useProjectStore } from './stores/project'
import AppConfirmDialog from './ui/AppConfirmDialog.vue'
import FloorPanel from './ui/FloorPanel.vue'
import { bindToast, notify } from './ui/notify'
import Overlays from './ui/Overlays.vue'
import Palette from './ui/Palette.vue'
import { promptState } from './ui/services'
import SectionRail from './ui/SectionRail.vue'
import SelectionPanel from './ui/SelectionPanel.vue'
import SettingsDialog from './ui/SettingsDialog.vue'
import StartScreen from './ui/StartScreen.vue'
import PerfHud from './ui/PerfHud.vue'
import StatusBar from './ui/StatusBar.vue'
import TopBar from './ui/TopBar.vue'

// three.js грузится только при первом переходе в 3D
const Viewer3D = defineAsyncComponent(() => import('./viewer3d/Viewer3D.vue'))

const project = useProjectStore()
const editor = useEditorStore()
const settings = useSettingsStore()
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
  }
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

// Tab — переключение 2D / 3D. Общий обработчик: клавиши холста работают только в 2D, WASD — только в 3D
window.addEventListener('keydown', (e) => {
  if (!opened.value || e.code !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
  const t = e.target as HTMLElement | null
  // в полях Tab по-прежнему переходит к следующему полю
  if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable)) return
  // открыт диалог или всплывающее окно — Tab нужен им
  if (promptState.open || document.querySelector('.p-dialog-mask, .p-popover')) return
  // незавершённое действие (рисование, правка контура, черновик проёма, расстановка) смена вида сбросила бы
  if (editor.mode !== 'idle' || editor.doorDraft || editor.placing) return
  e.preventDefault()
  editor.setView(editor.view === '2d' ? '3d' : '2d')
})
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush())

// ─── Свободная область сцены ─────────────────────────────────────────────
// Сцена лежит под панелями; отступы свободной области между ними нужны, чтобы вписывать
// план (2D), центрировать 3D-камеру и подсказки там, где их не закрывают панели.
const stage = ref<HTMLDivElement | null>(null)
const free = ref<HTMLDivElement | null>(null)
function measureFree() {
  const s = stage.value?.getBoundingClientRect()
  const f = free.value?.getBoundingClientRect()
  if (!s || !f || !s.width) return
  editor.stageInsets.left = Math.max(0, Math.round(f.left - s.left))
  editor.stageInsets.right = Math.max(0, Math.round(s.right - f.right))
}
const freeObserver = new ResizeObserver(measureFree)
watch([stage, free], ([s, f], [oldS, oldF]) => {
  for (const el of [oldS, oldF]) if (el) freeObserver.unobserve(el)
  for (const el of [s, f]) if (el) freeObserver.observe(el)
  // сразу, не дожидаясь первого срабатывания наблюдателя
  void nextTick(measureFree)
})
// панели слева появились или исчезли (2D/3D, свёрнутая палитра) — пересчитать, не дожидаясь наблюдателя
watch([() => editor.view, () => editor.paletteCollapsed], () => void nextTick(measureFree))

onMounted(() => {
  const params = new URLSearchParams(location.search || location.hash.replace(/^#/, ''))
  const id = params.get('project_id') ?? params.get('projectId')
  if (id) void openProject(id)
})
</script>

<template>
  <div class="app">
    <StartScreen v-if="!opened" @open="openProject" @create="createProject" />
    <template v-else>
      <TopBar @menu="onMenu" />
      <!-- сцена на всю ширину, панели поверх неё; свободная область между ними — .stage-free -->
      <div
        class="editor-body"
        :style="{ '--free-left': `${editor.stageInsets.left}px`, '--free-right': `${editor.stageInsets.right}px` }"
      >
        <div ref="stage" class="stage">
          <PlanCanvas v-if="editor.view === '2d'" ref="canvas" />
          <Viewer3D v-else />
        </div>
        <!-- разделы и палитра — разметка и расстановка, они только на плане (2D) -->
        <template v-if="editor.view === '2d'">
          <SectionRail />
          <Palette v-if="!editor.paletteCollapsed" @plan-loaded="canvas?.fitFloor()" />
        </template>
        <div ref="free" class="stage-free">
          <StatusBar @fit="canvas?.fitFloor()" />
          <PerfHud v-if="settings.showPerf" />
        </div>
        <aside class="props">
          <FloorPanel />
          <SelectionPanel />
        </aside>
      </div>
    </template>
    <Overlays />
    <SettingsDialog />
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
  position: relative;
  flex: 1;
  display: flex;
  gap: 8px;
  min-height: 0;
  padding: 8px 10px;
}
/* сцена под всеми панелями: им прозрачная подложка, ей — всё место */
.stage {
  position: absolute;
  inset: 8px 10px;
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
}
/* колонки поверх сцены: пустые места пропускают клики в сцену, содержимое — нет */
.editor-body > :not(.stage) {
  position: relative;
  z-index: 1;
  pointer-events: none;
}
.editor-body > :not(.stage) > * {
  pointer-events: auto;
}
.stage-free {
  flex: 1;
  min-width: 0;
}
.props {
  width: 300px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  /* полоса прокрутки над сценой не нужна — колонка листается колесом над карточками */
  scrollbar-width: none;
}

/* Панель свойств: карточка CRM, заголовок секции — как подписи секций в редакторе сметы */
.panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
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
