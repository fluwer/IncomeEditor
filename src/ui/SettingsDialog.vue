<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import { askConfirm } from '../composables/useAsk'
import { DEFAULT_ROOM_NAMES, normalizeRoomNames } from '../core/roomNames'
import { useSettingsStore } from '../stores/settings'

/**
 * Настройки редактора (общие для всех проектов, хранятся в браузере).
 * Правки идут в черновик и применяются кнопкой «Сохранить».
 */
const settings = useSettingsStore()

// ─── Помещения по умолчанию ──────────────────────────────────────────────
/** key — стабильный ключ строки, пока её текст редактируют */
interface Row {
  key: number
  name: string
}
let seq = 0
const rows = ref<Row[]>([])
const newName = ref('')
/** черновик флажка «Счётчик FPS» — применяется вместе со списком */
const showPerf = ref(false)

const toRows = (names: readonly string[]): Row[] => names.map((name) => ({ key: ++seq, name }))

watch(
  () => settings.open,
  (open) => {
    if (!open) return
    rows.value = toRows(settings.roomNames)
    newName.value = ''
    showPerf.value = settings.showPerf
  },
)

const cleaned = computed(() => normalizeRoomNames(rows.value.map((r) => r.name)))

function add() {
  const name = newName.value.trim()
  if (!name) return
  rows.value.push({ key: ++seq, name })
  newName.value = ''
}

function move(i: number, delta: number) {
  const j = i + delta
  if (j < 0 || j >= rows.value.length) return
  const list = rows.value
  ;[list[i], list[j]] = [list[j], list[i]]
}

function remove(i: number) {
  rows.value.splice(i, 1)
}

async function resetDefaults() {
  const ok = await askConfirm({
    header: 'Вернуть стандартный список?',
    message: 'Ваши названия в списке заменятся стандартными. Помещения в проектах не переименуются.',
    acceptLabel: 'Вернуть',
    danger: false,
    icon: 'pi pi-replay',
  })
  if (ok) rows.value = toRows(DEFAULT_ROOM_NAMES)
}

function save() {
  if (!cleaned.value.length) return
  settings.roomNames = cleaned.value
  settings.showPerf = showPerf.value
  settings.open = false
}
</script>

<template>
  <Dialog
    :visible="settings.open"
    modal
    header="Настройки"
    :draggable="false"
    :style="{ width: 'min(460px, 100vw - 32px)' }"
    @update:visible="(v: boolean) => (settings.open = v)"
  >
    <section class="settings-section">
      <div class="settings-title">Помещения по умолчанию</div>
      <span class="hint-text">
        Из этого списка выбирают название помещения. Уже названные помещения в проектах не меняются.
      </span>
      <ol class="name-list">
        <li v-for="(row, i) in rows" :key="row.key" class="name-row">
          <InputText v-model="row.name" size="small" fluid :aria-label="`Название ${i + 1}`" />
          <Button
            icon="pi pi-arrow-up"
            severity="secondary"
            text
            size="small"
            aria-label="Выше"
            :disabled="i === 0"
            @click="move(i, -1)"
          />
          <Button
            icon="pi pi-arrow-down"
            severity="secondary"
            text
            size="small"
            aria-label="Ниже"
            :disabled="i === rows.length - 1"
            @click="move(i, 1)"
          />
          <Button icon="pi pi-times" severity="danger" text size="small" aria-label="Убрать" @click="remove(i)" />
        </li>
      </ol>
      <div class="name-row">
        <InputText
          v-model="newName"
          size="small"
          fluid
          placeholder="Новое помещение"
          aria-label="Новое помещение"
          @keydown.enter.prevent="add"
        />
        <Button label="Добавить" icon="pi pi-plus" severity="secondary" size="small" :disabled="!newName.trim()" @click="add" />
      </div>
    </section>
    <section class="settings-section">
      <div class="settings-title">Отладка</div>
      <label class="check">
        <Checkbox v-model="showPerf" binary input-id="show-perf" />
        Счётчик FPS и нагрузки
      </label>
      <span class="hint-text">В углу сцены: частота кадров, рывки и что сейчас нагружает план или 3D.</span>
    </section>
    <template #footer>
      <Button label="Вернуть стандартный" icon="pi pi-replay" severity="secondary" text @click="resetDefaults" />
      <span class="footer-gap" />
      <Button label="Отмена" severity="secondary" text @click="settings.open = false" />
      <Button label="Сохранить" icon="pi pi-check" :disabled="!cleaned.length" @click="save" />
    </template>
  </Dialog>
</template>

<style scoped>
.settings-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.settings-section + .settings-section {
  margin-top: 16px;
}
.settings-title {
  font-weight: 600;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}
.name-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 50vh;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}
.name-row {
  display: flex;
  align-items: center;
  gap: 4px;
}
.footer-gap {
  flex: 1;
}
</style>
