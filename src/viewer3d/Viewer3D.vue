<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { clearPerfSource, setPerfSource, type PerfSource } from '../ui/perf'
import { Scene3D } from './scene'

const editor = useEditorStore()
const project = useProjectStore()
const host = ref<HTMLDivElement | null>(null)
let scene: Scene3D | null = null
let pending = 0
const perfSource: PerfSource = () => scene?.perfInfo() ?? []

function rebuild() {
  cancelAnimationFrame(pending)
  pending = requestAnimationFrame(() =>
    // сцене нужен сырой документ: обход прокси Vue в геометрии стен в разы медленнее
    scene?.build(toRaw(project.doc), {
      floor: editor.floor,
      onlyCurrentFloor: editor.seeOnlyCurrentFloor,
      cutaway: editor.wallCutaway,
      textures: editor.layers.textures,
    }),
  )
}

/** выбранный прибор — общий с 2D: обводка в 3D и панель свойств справа */
const selectedItem = () => (editor.selection?.kind === 'item' ? editor.selection.id : null)

onMounted(() => {
  scene = new Scene3D(host.value!, (id) => editor.select(id ? { kind: 'item', id } : null))
  setPerfSource(perfSource)
  scene.setSelection(selectedItem())
  scene.setInsets(editor.stageInsets.left, editor.stageInsets.right)
  // вернулись из 2D к тому же проекту и этажу — камера там, где её оставили
  const saved = editor.camera3d
  if (saved && saved.projectId === project.doc.id && saved.floor === editor.floor) scene.setView(saved)
  rebuild()
})
onBeforeUnmount(() => {
  cancelAnimationFrame(pending)
  clearPerfSource(perfSource)
  if (scene) editor.camera3d = { ...scene.getView(), projectId: project.doc.id, floor: editor.floor }
  scene?.dispose()
  scene = null
})

watch(() => project.doc, rebuild, { deep: true })
watch(selectedItem, (id) => scene?.setSelection(id))
// панели поверх сцены: центр проекции — в свободной области между ними
watch(
  () => [editor.stageInsets.left, editor.stageInsets.right] as const,
  ([l, r]) => scene?.setInsets(l, r),
)
watch(() => [editor.floor, editor.seeOnlyCurrentFloor, editor.wallCutaway, editor.layers.textures], rebuild)
watch(
  () => editor.floor,
  (f) => scene?.frame(toRaw(project.doc), f),
)
</script>

<template>
  <div ref="host" class="host">
    <div class="help">ЛКМ — вращение, ПКМ — сдвиг, колесо — масштаб, WASD — перемещение (Shift — быстрее), клик по прибору — его трубы</div>
  </div>
</template>

<style scoped>
.host {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
.help {
  position: absolute;
  /* правее левых панелей, которые лежат поверх сцены */
  left: calc(var(--free-left, 0px) + 10px);
  right: calc(var(--free-right, 0px) + 10px);
  top: 10px;
  color: var(--text-muted);
  font-size: var(--font-size-xs);
  pointer-events: none;
}
</style>
