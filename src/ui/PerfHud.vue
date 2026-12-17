<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { readPerf, type PerfLine } from './perf'

/**
 * Счётчик производительности в углу сцены (включается в настройках).
 * FPS, худший кадр и рывки считает сам по requestAnimationFrame; что грузит —
 * спрашивает у текущего вида (ui/perf.ts). Экран обновляется два раза в секунду.
 */
const PERIOD_MS = 500
/** кадр дольше этого — рывок, мс */
const JANK_MS = 50

const fps = ref(0)
const worst = ref(0)
const janks = ref(0)
const lines = ref<PerfLine[]>([])

let raf = 0
let timer = 0
let last = 0
let frames = 0
let worstNow = 0
let janksNow = 0
let windowStart = 0

/** кадры считаются по requestAnimationFrame — так же часто, как браузер рисует страницу */
function tick(now: number) {
  if (last) {
    const dt = now - last
    frames++
    worstNow = Math.max(worstNow, dt)
    if (dt > JANK_MS) janksNow++
  }
  last = now
  raf = requestAnimationFrame(tick)
}

/** экран счётчика — по таймеру: если вкладка не рисует кадры, видно FPS 0, а не застывшие цифры */
function publish() {
  const now = performance.now()
  fps.value = Math.round((frames * 1000) / Math.max(1, now - windowStart))
  worst.value = worstNow
  janks.value = janksNow
  lines.value = readPerf()
  frames = 0
  worstNow = 0
  janksNow = 0
  windowStart = now
}

onMounted(() => {
  windowStart = performance.now()
  raf = requestAnimationFrame(tick)
  timer = window.setInterval(publish, PERIOD_MS)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  clearInterval(timer)
})

const fpsClass = () => (fps.value >= 50 ? 'good' : fps.value >= 30 ? 'fair' : 'bad')
</script>

<template>
  <div class="perf-hud" aria-live="off">
    <div class="perf-row">
      <span class="perf-label">FPS</span>
      <span class="perf-fps" :class="fpsClass()">{{ fps }}</span>
    </div>
    <div class="perf-row">
      <span class="perf-label">Худший кадр</span>
      <span>{{ worst.toFixed(0) }} мс</span>
    </div>
    <div class="perf-row">
      <span class="perf-label">Рывки &gt;{{ JANK_MS }} мс</span>
      <span :class="{ bad: janks > 0 }">{{ janks }}</span>
    </div>
    <div v-for="line in lines" :key="line.label" class="perf-row" :title="line.hint">
      <span class="perf-label">{{ line.label }}</span>
      <span>{{ line.value }}</span>
    </div>
  </div>
</template>

<style scoped>
.perf-hud {
  position: absolute;
  left: 10px;
  bottom: 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  min-width: 220px;
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-card);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
  /* подсказки к строкам — по наведению */
  cursor: default;
}
.perf-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  white-space: nowrap;
}
.perf-label {
  color: var(--text-muted);
}
.perf-fps {
  font-weight: 600;
}
.good {
  color: var(--status-success);
}
.fair {
  color: var(--status-warn);
}
.bad {
  color: var(--status-danger);
}
</style>
