import type { ProjectFile } from '../core/schema'

export interface ProjectSummary {
  id: string
  name: string
  updatedAt: string
}

/**
 * Хранилище проектов. Сейчас — локальное (IndexedDB), позже сюда же встанет
 * реализация поверх FastAPI-бэкенда (httpRepository.ts).
 */
export interface ProjectRepository {
  list(): Promise<ProjectSummary[]>
  load(id: string): Promise<ProjectFile | null>
  save(file: ProjectFile): Promise<void>
  remove(id: string): Promise<void>
}
