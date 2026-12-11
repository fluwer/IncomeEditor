<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { Scene3D } from './scene'

const editor = useEditorStore()
const project = useProjectStore()
const host = ref<HTMLDivElement | null>(null)
let scene: Scene3D | null = null
let pending = 0

function rebuild() {
  cancelAnimationFrame(pending)
  pending = requestAnimationFrame(() =>
    scene?.build(project.doc, {
      floor: editor.floor,
      onlyCurrentFloor: editor.seeOnlyCurrentFloor,
      cutaway: editor.wallCutaway,
    }),
  )
}

/** выбранный прибор — общий с 2D: обводка в 3D и панель свойств справа */
const selectedItem = () => (editor.selection?.kind === 'item' ? editor.selection.id : null)

onMounted(() => {
  scene = new Scene3D(host.value!, (id) => editor.select(id ? { kind: 'item', id } : null))
  scene.setSelection(selectedItem())
  // вернулись из 2D к тому же проекту и этажу — камера там, где её оставили
  const saved = editor.camera3d
  if (saved && saved.projectId === project.doc.id && saved.floor === editor.floor) scene.setView(saved)
  rebuild()
})
onBeforeUnmount(() => {
  cancelAnimationFrame(pending)
  if (scene) editor.camera3d = { ...scene.getView(), projectId: project.doc.id, floor: editor.floor }
  scene?.dispose()
  scene = null
})

watch(() => project.doc, rebuild, { deep: true })
watch(selectedItem, (id) => scene?.setSelection(id))
watch(() => [editor.floor, editor.seeOnlyCurrentFloor, editor.wallCutaway], rebuild)
watch(
  () => editor.floor,
  (f) => scene?.frame(project.doc, f),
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
  left: 10px;
  top: 10px;
  color: var(--text-muted);
  font-size: var(--font-size-xs);
  pointer-events: none;
}
</style>
