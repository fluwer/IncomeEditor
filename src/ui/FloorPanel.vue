<script setup lang="ts">
import { computed } from 'vue'
import InputNumber from 'primevue/inputnumber'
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
    <div class="panel-title">Этаж {{ editor.floor }}</div>
    <div class="field">
      <label for="ceiling-height">Высота потолков, м</label>
      <InputNumber
        input-id="ceiling-height"
        :model-value="floor.ceilingHeight"
        :min="1"
        :max="10"
        :step="0.05"
        :min-fraction-digits="2"
        :max-fraction-digits="2"
        locale="ru-RU"
        show-buttons
        size="small"
        @update:model-value="setHeight"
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
