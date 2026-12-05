<script setup lang="ts">
import Button from 'primevue/button'
import type { HotkeyAction } from './hotkeys'
import Kbd from './Kbd.vue'

/** кнопка PrimeVue с плашкой горячей клавиши справа; остальные атрибуты уходят в Button */
defineOptions({ inheritAttrs: false })
defineProps<{ label: string; icon?: string; action: HotkeyAction }>()
</script>

<template>
  <Button v-bind="$attrs" :label="label" :icon="icon">
    <span v-if="icon" :class="[icon, 'p-button-icon', 'p-button-icon-left']" />
    <span class="p-button-label">{{ label }}</span>
    <Kbd :action="action" />
  </Button>
</template>
