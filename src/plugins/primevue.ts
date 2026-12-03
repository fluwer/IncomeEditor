// Скопировано из income-smets-crm/src/plugins/primevue.ts — синхронизировать вручную.
import { definePreset } from '@primeuix/themes'
import Aura from '@primeuix/themes/aura'

/**
 * Пресет портала: нейтральные серые zinc + акцент indigo (референс 3daistudio.com).
 * Справочник контролов — страница /ui-kit.
 */
const zinc = {
  0: '#ffffff',
  50: '{zinc.50}',
  100: '{zinc.100}',
  200: '{zinc.200}',
  300: '{zinc.300}',
  400: '{zinc.400}',
  500: '{zinc.500}',
  600: '{zinc.600}',
  700: '{zinc.700}',
  800: '{zinc.800}',
  900: '{zinc.900}',
  950: '{zinc.950}',
}

const IncomeSmetsPreset = definePreset(Aura, {
  primitive: {
    // Референс: кнопки и поля 8px, карточки 12px, крупные панели 16px.
    borderRadius: {
      none: '0',
      xs: '4px',
      sm: '6px',
      md: '8px',
      lg: '12px',
      xl: '16px',
    },
  },
  semantic: {
    primary: {
      50: '{indigo.50}',
      100: '{indigo.100}',
      200: '{indigo.200}',
      300: '{indigo.300}',
      400: '{indigo.400}',
      500: '{indigo.500}',
      600: '{indigo.600}',
      700: '{indigo.700}',
      800: '{indigo.800}',
      900: '{indigo.900}',
      950: '{indigo.950}',
    },
    colorScheme: {
      light: {
        surface: zinc,
        primary: {
          color: '{primary.600}',
          contrastColor: '#ffffff',
          hoverColor: '{primary.700}',
          activeColor: '{primary.800}',
        },
        highlight: {
          background: '{primary.50}',
          focusBackground: '{primary.100}',
          color: '{primary.700}',
          focusColor: '{primary.800}',
        },
        // Красный плейсхолдер в поле с ошибкой выглядит как введённое значение —
        // ошибку и так показывают рамка и подпись под полем.
        formField: {
          invalidPlaceholderColor: '{surface.500}',
        },
      },
      dark: {
        surface: zinc,
        primary: {
          color: '{primary.500}',
          contrastColor: '#ffffff',
          hoverColor: '{primary.400}',
          activeColor: '{primary.300}',
        },
        highlight: {
          background: 'color-mix(in srgb, {primary.500}, transparent 80%)',
          focusBackground: 'color-mix(in srgb, {primary.500}, transparent 70%)',
          color: 'rgba(255,255,255,.87)',
          focusColor: 'rgba(255,255,255,.87)',
        },
        // Aura по умолчанию рисует бордер полей на surface.600 — у референса он тише.
        formField: {
          borderColor: '{surface.700}',
          hoverBorderColor: '{surface.600}',
          disabledBackground: '{surface.800}',
          disabledColor: '{surface.500}',
          invalidPlaceholderColor: '{surface.400}',
        },
      },
    },
  },
  components: {
    button: {
      root: {
        // Свечение основной кнопки референса — доступно через prop raised.
        raisedShadow: '0 10px 15px -3px rgb(79 70 229 / 0.25), 0 4px 6px -4px rgb(79 70 229 / 0.25)',
      },
      colorScheme: {
        dark: {
          root: {
            // Сплошная кнопка как у референса — indigo-600 под белым текстом (контраст выше 4.5).
            primary: {
              background: '{primary.600}',
              hoverBackground: '{primary.500}',
              activeBackground: '{primary.700}',
              borderColor: '{primary.600}',
              hoverBorderColor: '{primary.500}',
              activeBorderColor: '{primary.700}',
            },
          },
          // Ссылка на тёмном фоне светлее основного акцента, иначе не читается.
          link: {
            color: '{primary.400}',
            hoverColor: '{primary.300}',
            activeColor: '{primary.200}',
          },
        },
      },
    },
    // contrast в портале — только подкатегории работ в сметах. Инверсная плашка
    // (белая на тёмном, чёрная на светлом) спорит с акцентом — делаем приглушённой.
    tag: {
      colorScheme: {
        light: {
          contrast: { background: '{surface.200}', color: '{surface.700}' },
        },
        dark: {
          contrast: { background: '{surface.700}', color: '{surface.200}' },
        },
      },
    },
  },
})

export default IncomeSmetsPreset
