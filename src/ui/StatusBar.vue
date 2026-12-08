<script setup lang="ts">
import Button from 'primevue/button'
import SelectButton from 'primevue/selectbutton'
import { FLOOR_COUNT } from '../core/model'
import { useEditorStore, type Tool } from '../stores/editor'
import { HOTKEYS, withKey } from './hotkeys'

const editor = useEditorStore()

const tools: { value: Tool; icon: string; label: string }[] = [
  { value: 'select', icon: 'pi pi-arrow-up-left', label: withKey('Выбор', 'toolSelect') },
  { value: 'multiselect', icon: 'pi pi-objects-column', label: withKey('Мультивыделение комнат рамкой', 'toolMultiselect') },
  { value: 'move', icon: 'pi pi-arrows-alt', label: withKey('Перемещение комнат', 'toolMove') },
]
const floors = Array.from({ length: FLOOR_COUNT }, (_, i) => ({ label: String(i), value: i }))

const emit = defineEmits<{ fit: [] }>()

function setTool(t: Tool | null) {
  if (t !== null && t !== editor.tool) editor.setTool(t)
}
function setFloor(f: number | null) {
  if (f !== null && f !== editor.floor) editor.setFloor(f)
}
</script>

<template>
  <div class="status v2-card">
    <div class="line">
      <span class="caption">Инструмент</span>
      <SelectButton
        :model-value="editor.tool"
        :options="tools"
        option-label="label"
        option-value="value"
        data-key="value"
        :allow-empty="false"
        size="small"
        @update:model-value="setTool"
      >
        <template #option="{ option }">
          <span v-tooltip.top="option.label" :class="option.icon" :aria-label="option.label" />
        </template>
      </SelectButton>
      <Button
        v-tooltip.top="withKey('Показать весь этаж', 'fitFloor')"
        icon="pi pi-expand"
        severity="secondary"
        text
        size="small"
        aria-label="Показать весь этаж"
        @click="emit('fit')"
      />
    </div>
    <div class="line">
      <span v-tooltip.top="`Клавиши ${HOTKEYS.floors}`" class="caption">Этаж</span>
      <SelectButton
        :model-value="editor.floor"
        :options="floors"
        option-label="label"
        option-value="value"
        :allow-empty="false"
        size="small"
        @update:model-value="setFloor"
      />
    </div>
  </div>
</template>

<style scoped>
.status {
  position: absolute;
  right: 10px;
  bottom: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
}
.line {
  display: flex;
  align-items: center;
  gap: 8px;
}
.caption {
  width: 76px;
  font-size: var(--font-size-xs);
  color: var(--text-muted);
}
</style>
