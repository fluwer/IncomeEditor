<script setup lang="ts">
import { useEditorStore, type Tab } from '../stores/editor'
import { publicUrl } from './itemIcons'

/**
 * Полоса разделов слева — как свёрнутое боковое меню CRM (AppShell.vue: side-item).
 * Новый раздел — строка в SECTIONS (иконка — белая маска PNG или SVG). Повторный клик по активному разделу сворачивает палитру.
 */
const editor = useEditorStore()

interface Section {
  value: Tab
  label: string
  /** иконка-маска из public/icons/sections */
  icon: string
}

const SECTIONS: Section[] = [
  { value: 'markup', label: 'Разметка', icon: publicUrl('icons/sections/markup.png') },
  { value: 'water', label: 'Водоснабжение', icon: publicUrl('icons/sections/water.png') },
  { value: 'textures', label: 'Текстуры', icon: publicUrl('icons/sections/textures.svg') },
]

function choose(s: Section) {
  if (editor.tab === s.value) editor.paletteCollapsed = !editor.paletteCollapsed
  else {
    editor.tab = s.value
    editor.paletteCollapsed = false
  }
}
</script>

<template>
  <nav class="rail" aria-label="Разделы">
    <button
      v-for="s in SECTIONS"
      :key="s.value"
      v-tooltip.right="s.label"
      type="button"
      class="rail-item"
      :class="{ 'rail-item--active': editor.tab === s.value, 'rail-item--open': editor.tab === s.value && !editor.paletteCollapsed }"
      :aria-label="s.label"
      :aria-pressed="editor.tab === s.value"
      @click="choose(s)"
    >
      <span class="rail-icon" :style="{ '--icon': `url(${s.icon})` }" />
    </button>
  </nav>
</template>

<style scoped>
.rail {
  width: 52px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  /* полоса лежит поверх сцены: своего фона нет, «стеклянные» только кнопки разделов */
  overflow-y: auto;
  scrollbar-width: none;
}
.rail-item {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  box-shadow: var(--shadow-inset-glow);
  color: var(--text-secondary);
  cursor: pointer;
  transition:
    background 0.15s,
    color 0.15s;
}
.rail-item:hover {
  background: var(--surface-card-hover);
  color: var(--text-primary);
}
.rail-item--active,
.rail-item--active:hover {
  background: var(--surface-mid);
  color: var(--accent);
}
/* полоска у раскрытого раздела — видно, что палитра принадлежит ему */
.rail-item--open::before {
  content: '';
  position: absolute;
  left: -6px;
  top: 8px;
  bottom: 8px;
  width: 3px;
  border-radius: 2px;
  background: var(--accent);
}
.rail-icon {
  width: 22px;
  height: 22px;
  background: currentColor;
  mask: var(--icon) center / contain no-repeat;
}
</style>
