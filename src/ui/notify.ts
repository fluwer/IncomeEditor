import type { ToastServiceMethods } from 'primevue/toastservice'

// Уведомления — Toast PrimeVue, как в CRM: toast.add({ severity, summary, life }).
// Экземпляр useToast() передаёт App.vue (bindToast): уведомлять нужно и из стора
// и контроллера холста, где useToast() недоступен.

let toast: ToastServiceMethods | null = null

export function bindToast(instance: ToastServiceMethods): void {
  toast = instance
}

type Severity = 'success' | 'info' | 'warn' | 'error'

/** то же уведомление, пока оно ещё на экране, не повторяем: серия кликов не складывает стопку */
const shownUntil = new Map<string, number>()

function show(severity: Severity, summary: string, life: number): void {
  const key = `${severity}|${summary}`
  const now = Date.now()
  if ((shownUntil.get(key) ?? 0) > now) return
  shownUntil.set(key, now + life)
  toast?.add({ severity, summary, life })
}

export const notify = {
  error: (text: string) => show('error', text, 6000),
  success: (text: string) => show('success', text, 3000),
  warning: (text: string) => show('warn', text, 4000),
  info: (text: string) => show('info', text, 4000),
}
