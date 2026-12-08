<script setup lang="ts">
import { computed } from 'vue'
import { add, lerp, mul, sub } from '../core/geometry/vec'
import type { Vec2 } from '../core/model'

/**
 * Размерная линия на плане: линия с засечками и подпись посередине.
 * Размеры в метрах, отступы — в экранных пикселях (k — метров на пиксель).
 */
const props = withDefaults(
  defineProps<{
    from: Vec2
    to: Vec2
    /** единичная нормаль: куда сдвигается линия и где стоит подпись */
    side: Vec2
    text: string
    k: number
    /** сдвиг линии от измеряемого места, px; 0 — линия прямо по месту */
    offsetPx?: number
  }>(),
  { offsetPx: 6 },
)

const view = computed(() => {
  const { from, to, side, k } = props
  const off = mul(side, props.offsetPx * k)
  const a = add(from, off)
  const b = add(to, off)
  const tick = mul(side, 4 * k)
  let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
  // текст не вверх ногами
  if (angle > 90) angle -= 180
  if (angle < -90) angle += 180
  return {
    a,
    b,
    ticks: [a, b].map((p) => [sub(p, tick), add(p, tick)]),
    label: add(lerp(from, to, 0.5), mul(side, (props.offsetPx + 10) * k)),
    angle,
  }
})
</script>

<template>
  <g class="dim">
    <line :x1="view.a.x" :y1="view.a.y" :x2="view.b.x" :y2="view.b.y" class="dim-line" />
    <line
      v-for="(t, i) in view.ticks"
      :key="i"
      :x1="t[0].x"
      :y1="t[0].y"
      :x2="t[1].x"
      :y2="t[1].y"
      class="dim-line"
    />
    <text
      :transform="`translate(${view.label.x} ${view.label.y}) rotate(${view.angle})`"
      :font-size="10 * k"
      text-anchor="middle"
      dominant-baseline="central"
      class="dim-label"
    >
      {{ text }}
    </text>
  </g>
</template>

<style scoped>
.dim {
  pointer-events: none;
}
.dim-label {
  /* как .label + .edge-label в PlanCanvas: scoped-стили родителя сюда не доходят */
  fill: var(--text-secondary);
  paint-order: stroke;
  stroke: var(--plan-label-halo);
  stroke-width: calc(var(--k) * 3px);
  stroke-linejoin: round;
}
.dim-line {
  stroke: var(--text-secondary);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}
</style>
