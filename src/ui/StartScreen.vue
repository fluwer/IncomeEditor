<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { NButton, NInput, NPopconfirm } from 'naive-ui'
import type { ProjectSummary } from '../api/repository'
import { localRepository } from '../api/localRepository'

const emit = defineEmits<{ open: [id: string]; create: [name: string]; import: [] }>()

const projects = ref<ProjectSummary[]>([])
const name = ref('')
const key = ref('')

async function refresh() {
  projects.value = await localRepository.list()
}

async function remove(id: string) {
  await localRepository.remove(id)
  await refresh()
}

onMounted(refresh)

const fmt = (iso: string) => new Date(iso).toLocaleString('ru-RU')
</script>

<template>
  <div class="start">
    <div class="card">
      <h1>INCOME <span>редактор</span></h1>

      <div class="block">
        <div class="caption">Новый проект</div>
        <div class="row">
          <n-input v-model:value="name" placeholder="Название проекта" @keyup.enter="emit('create', name)" />
          <n-button type="primary" @click="emit('create', name)">Создать</n-button>
        </div>
      </div>

      <div class="block">
        <div class="caption">Ключ проекта</div>
        <div class="row">
          <n-input v-model:value="key" placeholder="project_id" @keyup.enter="key && emit('open', key)" />
          <n-button :disabled="!key" @click="emit('open', key)">Открыть проект</n-button>
        </div>
      </div>

      <div class="block">
        <div class="caption">
          Мои проекты
          <n-button text size="small" style="float: right" @click="emit('import')">Импорт из файла…</n-button>
        </div>
        <div v-if="!projects.length" class="empty">Пока нет сохранённых проектов</div>
        <div v-for="p in projects" :key="p.id" class="project" @click="emit('open', p.id)">
          <div>
            <div class="pname">{{ p.name }}</div>
            <div class="pdate">{{ fmt(p.updatedAt) }} · {{ p.id }}</div>
          </div>
          <n-popconfirm @positive-click="remove(p.id)">
            <template #trigger>
              <n-button size="tiny" quaternary type="error" @click.stop>Удалить</n-button>
            </template>
            Удалить проект «{{ p.name }}» без возможности восстановления?
          </n-popconfirm>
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
  background: #1b1c1f;
}
.card {
  width: 520px;
  max-width: calc(100% - 32px);
  padding: 24px;
  background: #232529;
  border: 1px solid #2f3237;
  border-radius: 8px;
}
h1 {
  margin: 0 0 16px;
  font-size: 26px;
  letter-spacing: 0.08em;
  color: #fff;
}
h1 span {
  color: #0f9d8a;
  font-weight: 400;
}
.block {
  margin-top: 16px;
}
.caption {
  font-size: 12px;
  color: #9ca3af;
  margin-bottom: 6px;
}
.row {
  display: flex;
  gap: 8px;
}
.empty {
  color: #6b7280;
  font-size: 13px;
}
.project {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border-radius: 4px;
  cursor: pointer;
}
.project:hover {
  background: #2b2e33;
}
.pname {
  color: #e5e7eb;
}
.pdate {
  font-size: 11px;
  color: #6b7280;
}
</style>
