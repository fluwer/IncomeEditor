// Скопировано из income-smets-crm/src/composables/useAsk.ts — синхронизировать вручную.
import { reactive } from 'vue'

/**
 * Подтверждения вместо window.confirm(): системное окно браузера не берёт стили портала
 * и не умеет больше двух кнопок. Окно одно на приложение — AppConfirmDialog.vue в App.vue.
 *
 *   if (!(await askConfirm({ header: 'Удалить задачу?' }))) return
 *   const mode = await askChoice({ header: 'Удалить договор?', choices: [...] })
 *
 * Esc, крестик и «Отмена» — отказ: askConfirm вернёт false, askChoice — null.
 */
export interface AskOptions {
  /** Вопрос — заголовок окна: «Удалить задачу?» */
  header: string
  /** Пояснение под вопросом: что именно произойдёт */
  message?: string
  /** Подпись основной кнопки; по умолчанию «Удалить» для опасных действий, «Да» для остальных */
  acceptLabel?: string
  rejectLabel?: string
  /**
   * Опасное (необратимое) действие — по умолчанию да: красная кнопка, а фокус на «Отмена»,
   * чтобы случайный Enter ничего не удалил. false — для обратимых действий.
   */
  danger?: boolean
  icon?: string
}

export interface ChoiceOption<T extends string> {
  value: T
  label: string
  hint?: string
  /** Подпись основной кнопки, когда выбран этот вариант */
  acceptLabel?: string
  danger?: boolean
}

export interface ChoiceOptions<T extends string> extends AskOptions {
  choices: ChoiceOption<T>[]
  /** Вариант, выбранный при открытии; по умолчанию первый */
  initial?: T
}

interface AskState {
  visible: boolean
  options: (AskOptions & { choices?: ChoiceOption<string>[] }) | null
  choice: string | null
  resolve: ((value: string | boolean | null) => void) | null
}

/** Состояние окна — читает только AppConfirmDialog.vue. */
export const askState = reactive<AskState>({
  visible: false,
  options: null,
  choice: null,
  resolve: null,
})

function open(options: AskState['options'], initialChoice: string | null): Promise<string | boolean | null> {
  // Новый вопрос поверх незакрытого — предыдущий считаем отказом
  askState.resolve?.(options?.choices ? null : false)
  return new Promise(resolve => {
    askState.options = options
    askState.choice = initialChoice
    askState.resolve = resolve
    askState.visible = true
  })
}

/** Закрыть окно с ответом — вызывает AppConfirmDialog.vue. */
export function settleAsk(value: string | boolean | null) {
  const resolve = askState.resolve
  askState.resolve = null
  askState.visible = false
  resolve?.(value)
}

export function askConfirm(options: AskOptions): Promise<boolean> {
  return open({ ...options, choices: undefined }, null) as Promise<boolean>
}

export function askChoice<T extends string>(options: ChoiceOptions<T>): Promise<T | null> {
  return open(options, options.initial ?? options.choices[0]?.value ?? null) as Promise<T | null>
}
