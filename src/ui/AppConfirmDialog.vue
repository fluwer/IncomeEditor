<script setup lang="ts">
// Скопировано из income-smets-crm/src/components/common/AppConfirmDialog.vue — синхронизировать вручную.
import { computed } from 'vue'
import Dialog from 'primevue/dialog'
import Button from 'primevue/button'
import RadioButton from 'primevue/radiobutton'
import { askState, settleAsk } from '../composables/useAsk'

/**
 * Окно подтверждения для askConfirm / askChoice (src/composables/useAsk.ts).
 * Монтируется один раз в App.vue. Образец — /ui-kit → «Подтверждения».
 */
const options = computed(() => askState.options)
const choices = computed(() => options.value?.choices ?? [])
const selected = computed(() => choices.value.find(c => c.value === askState.choice))

const danger = computed(() => (selected.value?.danger ?? options.value?.danger) !== false)
const acceptLabel = computed(
  () => selected.value?.acceptLabel ?? options.value?.acceptLabel ?? (danger.value ? 'Удалить' : 'Да'),
)
const icon = computed(() => options.value?.icon ?? (danger.value ? 'pi pi-trash' : 'pi pi-question-circle'))

function accept() {
  settleAsk(choices.value.length ? askState.choice : true)
}
function reject() {
  settleAsk(choices.value.length ? null : false)
}

// Фокус: у опасных действий — на «Отмена», чтобы случайный Enter ничего не удалил.
// Dialog при открытии сам фокусирует элемент с атрибутом autofocus.
</script>

<template>
  <Dialog
    :visible="askState.visible"
    modal
    :header="options?.header"
    :draggable="false"
    class="ask-dialog"
    :style="{ width: 'min(460px, 100vw - 32px)' }"
    @update:visible="v => { if (!v) reject() }"
  >
    <div class="ask">
      <div v-if="options?.message || !choices.length" class="ask-body">
        <span class="ask-icon" :class="[icon, { 'ask-icon--danger': danger && !choices.length }]" />
        <p v-if="options?.message" class="ask-text">{{ options.message }}</p>
      </div>

      <div v-if="choices.length" class="ask-choices" role="radiogroup">
        <label
          v-for="c in choices"
          :key="c.value"
          class="ask-choice"
          :class="{ 'ask-choice--on': askState.choice === c.value }"
        >
          <RadioButton v-model="askState.choice" :value="c.value" name="ask-choice" />
          <span class="ask-choice-text">
            <span class="ask-choice-title">{{ c.label }}</span>
            <span v-if="c.hint" class="ask-choice-hint">{{ c.hint }}</span>
          </span>
        </label>
      </div>
    </div>

    <template #footer>
      <Button
        class="ask-reject"
        :label="options?.rejectLabel ?? 'Отмена'"
        severity="secondary"
        text
        :autofocus="danger || undefined"
        @click="reject"
      />
      <Button
        class="ask-accept"
        :autofocus="!danger || undefined"
        :label="acceptLabel"
        :severity="danger ? 'danger' : undefined"
        :icon="danger ? 'pi pi-trash' : undefined"
        @click="accept"
      />
    </template>
  </Dialog>
</template>

<style scoped>
.ask {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.ask-body {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}
.ask-icon {
  flex-shrink: 0;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--purple-medium);
  color: var(--accent);
  font-size: var(--font-size-lg);
}
.ask-icon--danger {
  background: color-mix(in srgb, var(--status-danger) 16%, transparent);
  color: var(--status-danger);
}
.ask-text {
  padding-top: 2px;
  color: var(--text-secondary);
  white-space: pre-line;
}
.ask-choices {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ask-choice {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.ask-choice:hover {
  border-color: var(--border-strong);
}
.ask-choice--on,
.ask-choice--on:hover {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}
.ask-choice-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ask-choice-title {
  font-weight: 600;
}
.ask-choice-hint {
  font-size: var(--font-size-sm);
  color: var(--text-muted);
}
</style>
