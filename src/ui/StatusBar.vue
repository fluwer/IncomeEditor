<script setup lang="ts">
import { NButton, NButtonGroup, NTooltip } from 'naive-ui'
import { FLOOR_COUNT } from '../core/model'
import { useEditorStore, type Tool } from '../stores/editor'

const editor = useEditorStore()

const tools: { key: Tool; icon: string; label: string }[] = [
  { key: 'select', icon: '➤', label: 'Выбор' },
  { key: 'multiselect', icon: '⬚', label: 'Мультивыделение комнат рамкой' },
  { key: 'move', icon: '✥', label: 'Перемещение комнат' },
]

const emit = defineEmits<{ fit: [] }>()
</script>

<template>
  <div class="status">
    <div class="line">
      <span class="caption">Инструмент</span>
      <n-button-group size="tiny">
        <n-tooltip v-for="t in tools" :key="t.key">
          <template #trigger>
            <n-button :type="editor.tool === t.key ? 'primary' : 'default'" @click="editor.setTool(t.key)">
              {{ t.icon }}
            </n-button>
          </template>
          {{ t.label }}
        </n-tooltip>
      </n-button-group>
      <n-button size="tiny" quaternary title="Показать весь этаж" @click="emit('fit')">⤢</n-button>
    </div>
    <div class="line">
      <span class="caption">Этаж</span>
      <n-button-group size="tiny">
        <n-button
          v-for="f in FLOOR_COUNT"
          :key="f"
          :type="editor.floor === f - 1 ? 'primary' : 'default'"
          @click="editor.setFloor(f - 1)"
        >
          {{ f - 1 }}
        </n-button>
      </n-button-group>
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
  gap: 4px;
  padding: 6px 8px;
  background: rgba(27, 28, 31, 0.92);
  border: 1px solid #2f3237;
  border-radius: 6px;
}
.line {
  display: flex;
  align-items: center;
  gap: 6px;
}
.caption {
  width: 72px;
  font-size: 11px;
  color: #9ca3af;
}
</style>
