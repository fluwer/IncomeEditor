<script setup lang="ts">
import { ref, watch } from 'vue'
import { NButton, NDropdown, NInputNumber, NModal } from 'naive-ui'
import { closeMenu, closePrompt, menuState, promptState } from './services'

const options = () =>
  menuState.options.map((o, i) => ({ label: o.label, key: i, props: o.danger ? { style: 'color:#f87171' } : undefined }))

function onSelect(key: number) {
  const o = menuState.options[key]
  closeMenu()
  o?.action()
}

const input = ref<InstanceType<typeof NInputNumber> | null>(null)
watch(
  () => promptState.open,
  (open) => open && setTimeout(() => input.value?.focus(), 50),
)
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
  >
    <div class="prompt">
      <div>{{ promptState.label }}</div>
      <n-input-number
        ref="input"
        v-model:value="promptState.value"
        :min="0"
        :precision="3"
        :show-button="false"
        @keyup.enter="closePrompt(promptState.value)"
      />
      <div class="buttons">
        <n-button @click="closePrompt(null)">Пропустить</n-button>
        <n-button type="primary" @click="closePrompt(promptState.value)">Применить</n-button>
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
.buttons {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
