<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import ContextMenu from 'primevue/contextmenu'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import { closePrompt, menuState, promptState } from './services'

// ─── Контекстное меню холста ─────────────────────────────────────────────

const menu = ref<InstanceType<typeof ContextMenu> | null>(null)
const items = computed(() =>
  menuState.options.map((o) => ({
    label: o.label,
    icon: o.icon,
    class: o.danger ? 'menu-danger' : undefined,
    command: () => o.action(),
  })),
)
watch(
  () => menuState.seq,
  () => menuState.event && menu.value?.show(menuState.event),
)
watch(
  () => menuState.hide,
  () => menu.value?.hide(),
)

// ─── Ввод числа (масштаб) ────────────────────────────────────────────────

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
  <ContextMenu ref="menu" :model="items" />

  <Dialog
    :visible="promptState.open"
    modal
    :header="promptState.title"
    :draggable="false"
    :closable="true"
    :style="{ width: 'min(460px, 100vw - 32px)' }"
    @update:visible="(v: boolean) => !v && closePrompt(null)"
  >
    <div class="kit-field">
      <label class="kit-label" for="prompt-value">{{ promptState.label }}</label>
      <InputText
        id="prompt-value"
        v-model="text"
        autofocus
        placeholder="например, 3.45"
        :invalid="!!error"
        fluid
        @keydown.enter.prevent="apply"
      />
      <small v-if="error" class="prompt-error">{{ error }}</small>
    </div>
    <template #footer>
      <Button label="Пропустить" severity="secondary" text @click="closePrompt(null)" />
      <Button label="Применить" icon="pi pi-check" @click="apply" />
    </template>
  </Dialog>
</template>

<style scoped>
.prompt-error {
  color: var(--status-danger);
  font-size: var(--font-size-xs);
}
</style>

<style>
/* опасные пункты контекстного меню */
.p-contextmenu .menu-danger .p-contextmenu-item-label,
.p-contextmenu .menu-danger .p-contextmenu-item-icon {
  color: var(--status-danger);
}
</style>
