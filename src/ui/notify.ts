import { createDiscreteApi, darkTheme } from 'naive-ui'

const { message } = createDiscreteApi(['message'], {
  configProviderProps: { theme: darkTheme },
  messageProviderProps: { placement: 'bottom', duration: 4000, max: 4 },
})

export const notify = {
  error: (text: string) => message.error(text),
  success: (text: string) => message.success(text),
  warning: (text: string) => message.warning(text),
  info: (text: string) => message.info(text),
}
