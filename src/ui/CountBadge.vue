<script setup lang="ts">
// Скопировано из income-smets-crm/src/components/common/CountBadge.vue — синхронизировать вручную.
/**
 * Счётчик записей рядом с заголовком: плашка вместо числа в скобках.
 * Тот же вид, что у цифр в сайдбаре проекта.
 */
defineProps<{
  value: number | string
  /** Акцентный фон: активный пункт, непрочитанное. */
  accent?: boolean
}>()
</script>

<template>
  <span class="count-badge" :class="{ 'count-badge--accent': accent }">{{ value }}</span>
</template>

<style scoped>
.count-badge {
  flex-shrink: 0;
  font-size: var(--font-size-xs);
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 10px;
  background: var(--surface-mid);
  color: var(--text-secondary);
  line-height: 1.4;
}
/* Цвета основной кнопки: белый на светлом --accent тёмной темы не проходит AA */
.count-badge--accent {
  background: var(--accent-fill);
  color: var(--on-accent-fill);
}
</style>
