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

onMounted(() => {
  scene = new Scene3D(host.value!)
  rebuild()
})
onBeforeUnmount(() => {
  cancelAnimationFrame(pending)
  scene?.dispose()
  scene = null
})

watch(() => project.doc, rebuild, { deep: true })
watch(() => [editor.floor, editor.seeOnlyCurrentFloor, editor.wallCutaway], rebuild)
watch(
  () => editor.floor,
  (f) => scene?.frame(project.doc, f),
)
</script>

<template>
  <div ref="host" class="host">
    <div class="help">ЛКМ — вращение, ПКМ — сдвиг, колесо — масштаб</div>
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
