<script setup lang="ts">
import { onMounted, ref } from 'vue'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import type { ProjectSummary } from '../api/repository'
import { localRepository } from '../api/localRepository'
import { askConfirm } from '../composables/useAsk'
import CountBadge from './CountBadge.vue'

const emit = defineEmits<{ open: [id: string]; create: [name: string]; import: [] }>()

const logo = `${import.meta.env.BASE_URL}brand/logo.svg`
const projects = ref<ProjectSummary[]>([])
const name = ref('')
const key = ref('')

async function refresh() {
  projects.value = await localRepository.list()
}

async function remove(p: ProjectSummary) {
  const ok = await askConfirm({
    header: 'Удалить проект?',
    message: `Проект «${p.name}» будет удалён из этого браузера без возможности восстановления.`,
  })
  if (!ok) return
  await localRepository.remove(p.id)
  await refresh()
}

onMounted(refresh)

const fmt = (iso: string) => new Date(iso).toLocaleString('ru-RU')
</script>

<template>
  <div class="start">
    <div class="card v2-card">
      <div class="brand">
        <img class="brand-mark" :src="logo" alt="" />
        <span class="brand-text">
          <span class="brand-name">Income</span>
          <span class="brand-sub">Редактор планировок</span>
        </span>
      </div>

      <div class="kit-field">
        <label class="kit-label" for="new-name">Новый проект</label>
        <div class="row">
          <InputText
            id="new-name"
            v-model="name"
            placeholder="Название проекта"
            fluid
            @keydown.enter="emit('create', name)"
          />
          <Button label="Создать" icon="pi pi-plus" @click="emit('create', name)" />
        </div>
      </div>

      <div class="kit-field">
        <label class="kit-label" for="project-key">Ключ проекта</label>
        <div class="row">
          <InputText
            id="project-key"
            v-model="key"
            placeholder="project_id"
            fluid
            @keydown.enter="key && emit('open', key)"
          />
          <Button label="Открыть" severity="secondary" :disabled="!key" @click="emit('open', key)" />
        </div>
      </div>

      <div class="kit-field">
        <div class="list-head">
          <span class="list-title">Мои проекты <CountBadge v-if="projects.length" :value="projects.length" /></span>
          <Button label="Импорт из файла" icon="pi pi-upload" severity="secondary" text size="small" @click="emit('import')" />
        </div>
        <div v-if="!projects.length" class="empty">Пока нет сохранённых проектов</div>
        <div v-else class="list v2-nested">
          <div v-for="p in projects" :key="p.id" class="project" @click="emit('open', p.id)">
            <div class="project-text">
              <span class="project-name">{{ p.name }}</span>
              <span class="facts">
                <span>{{ fmt(p.updatedAt) }}</span>
                <span>{{ p.id }}</span>
              </span>
            </div>
            <Button
              v-tooltip.left="'Удалить проект'"
              icon="pi pi-trash"
              severity="danger"
              text
              rounded
              size="small"
              aria-label="Удалить проект"
              @click.stop="remove(p)"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.start {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--surface-darkest);
}
.card {
  width: 520px;
  max-width: 100%;
  max-height: 100%;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 24px;
  border-radius: var(--radius-panel);
}
.brand {
  display: flex;
  align-items: center;
  gap: 12px;
}
.brand-mark {
  width: 40px;
  height: 40px;
  object-fit: contain;
}
.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}
.brand-name {
  font-size: var(--font-size-2xl);
  font-weight: 700;
}
.brand-sub {
  font-size: var(--font-size-sm);
  color: var(--text-muted);
}
.row {
  display: flex;
  gap: 8px;
}
.list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.list-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--font-size-xs);
  color: var(--text-muted);
}
.empty {
  padding: 16px;
  border: 1px dashed var(--border-subtle);
  border-radius: var(--radius-field);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  text-align: center;
}
.list {
  display: flex;
  flex-direction: column;
  padding: 4px;
}
.project {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--radius-field);
  cursor: pointer;
  transition: background 0.15s;
}
.project:hover {
  background: var(--row-hover);
}
.project-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.project-name {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.facts {
  display: flex;
  flex-wrap: wrap;
  column-gap: 12px;
  font-size: var(--font-size-xs);
  color: var(--text-muted);
}
</style>
