<script setup lang="ts">
import { ref, watch } from 'vue'
import { NButton, NDropdown, NInput, NModal } from 'naive-ui'
import { closeMenu, closePrompt, menuState, promptState } from './services'

const options = () =>
  menuState.options.map((o, i) => ({ label: o.label, key: i, props: o.danger ? { style: 'color:#f87171' } : undefined }))

function onSelect(key: number) {
  const o = menuState.options[key]
  closeMenu()
  o?.action()
}

const input = ref<InstanceType<typeof NInput> | null>(null)
const text = ref('')
const error = ref('')

watch(
  () => promptState.open,
  (open) => {
    if (!open) return
    text.value = promptState.value === null ? '' : String(promptState.value)
    error.value = ''
  },
)

/** число с точкой или запятой, как в Unity-версии */
function apply() {
  const raw = text.value.trim().replace(',', '.')
  const value = Number(raw)
  if (!raw || !Number.isFinite(value) || value <= 0) {
    error.value = 'Введите положительное число, например 3.45'
    return
  }
  closePrompt(value)
}
</script>

<template>
  <n-dropdown
    trigger="manual"
    placement="bottom-start"
    :show="menuState.show"
    :x="menuState.x"
    :y="menuState.y"
    :options="options()"
    @select="onSelect"
    @clickoutside="closeMenu"
  />

  <n-modal
    :show="promptState.open"
    preset="card"
    :title="promptState.title"
    style="width: 380px"
    :mask-closable="false"
    @close="closePrompt(null)"
    @after-enter="input?.focus()"
  >
    <div class="prompt">
      <div>{{ promptState.label }}</div>
      <n-input
        ref="input"
        v-model:value="text"
        placeholder="например, 3.45"
        :status="error ? 'error' : undefined"
        @keydown.enter.prevent="apply"
      />
      <div v-if="error" class="error">{{ error }}</div>
      <div class="buttons">
        <n-button @click="closePrompt(null)">Пропустить</n-button>
        <n-button type="primary" @click="apply">Применить</n-button>
      </div>
    </div>
  </n-modal>
</template>

<style scoped>
.prompt {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.error {
  color: #f87171;
  font-size: 12px;
}
.buttons {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
