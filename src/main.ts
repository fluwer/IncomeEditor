import { createApp } from 'vue'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import 'primeicons/primeicons.css'
import App from './App.vue'
import IncomeSmetsPreset from './plugins/primevue'
import './style.css'

// Подключение PrimeVue — как в income-smets-crm/src/main.ts. Тема только тёмная:
// класс .dark-mode стоит на <html> постоянно (index.html).
createApp(App)
  .use(createPinia())
  .use(PrimeVue, {
    locale: {
      firstDayOfWeek: 1,
      dayNames: ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'],
      dayNamesShort: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
      dayNamesMin: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
      monthNames: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
      monthNamesShort: ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'],
      today: 'Сегодня',
      clear: 'Очистить',
      dateFormat: 'dd.mm.yy',
      weekHeader: 'Нед',
      am: 'AM',
      pm: 'PM',
      chooseDate: 'Выбрать дату',
      emptyMessage: 'Нет вариантов',
      emptyFilterMessage: 'Ничего не найдено',
    },
    theme: {
      preset: IncomeSmetsPreset,
      options: { darkModeSelector: '.dark-mode' },
    },
  })
  .use(ToastService)
  .directive('tooltip', Tooltip)
  .mount('#app')
