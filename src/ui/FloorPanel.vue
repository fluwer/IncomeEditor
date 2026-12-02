<script setup lang="ts">
import { computed } from 'vue'
import { NInputNumber } from 'naive-ui'
import { floorArea } from '../core/queries'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { liveEdit } from './liveEdit'

const editor = useEditorStore()
const project = useProjectStore()

const floor = computed(() => project.doc.floors[editor.floor])
const area = computed(() => floorArea(project.doc, editor.floor))

function setHeight(v: number | null) {
  if (!v || v <= 0) return
  const f = editor.floor
  liveEdit((d) => {
    d.floors[f].ceilingHeight = v
  })
}
</script>

<template>
  <section class="panel">
    <div class="panel-title">Общие сведения этажа {{ editor.floor }}</div>
    <div class="field">
      <span>Высота потолков, м</span>
      <n-input-number
        size="tiny"
        :value="floor.ceilingHeight"
        :min="1"
        :max="10"
        :step="0.05"
        :precision="2"
        @update:value="setHeight"
      />
    </div>
    <div class="field">
      <span>Площадь помещений</span>
      <b>{{ area.toFixed(2) }} м²</b>
    </div>
    <div v-if="floor.plan" class="field">
      <span>План</span>
      <span :class="floor.plan.calibrated ? 'ok' : 'warn'">{{ floor.plan.calibrated ? 'откалиброван' : 'не откалиброван' }}</span>
    </div>
  </section>
</template>
