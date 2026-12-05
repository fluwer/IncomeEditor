<script setup lang="ts">
import { HOTKEYS, type HotkeyAction } from './hotkeys'

/** плашка горячей клавиши справа от подписи кнопки */
defineProps<{ action: HotkeyAction }>()
</script>

<template>
  <kbd class="kbd">{{ HOTKEYS[action] }}</kbd>
</template>

<style scoped>
.kbd {
  display: inline-flex;
  align-items: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  margin-left: 2px;
  justify-content: center;
  font-family: inherit;
  font-size: var(--font-size-xs);
  font-weight: 500;
  line-height: 1;
  color: var(--text-secondary);
  background: var(--surface-darkest);
  border: 1px solid var(--border-subtle);
  border-radius: 4px;
}
</style>

<style>
/* варианты по типу кнопки: правила глобальные, scoped-стили на родителя не ссылаются */
.p-button:not(.p-button-secondary):not(.p-button-text):not(.p-button-outlined) .kbd {
  color: inherit;
  background: rgb(255 255 255 / 0.16);
  border-color: rgb(255 255 255 / 0.24);
}
.p-button.p-button-text .kbd {
  color: inherit;
  background: transparent;
  opacity: 0.8;
}
</style>
