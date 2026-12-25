// ==UserScript==
// @name         TH Management — Team Helper
// @namespace    th-management-team-helper
// @version      1.51
// @description  Четырнадцать помощников в одном скрипте: превью вложений при наведении с полноэкранным просмотром (поворот на 90° и масштабирование колесом мыши), тултип на статусе тикета (для закрытых — предыдущий статус и кто его выставил, для In progress и In progress (M) — статус до In progress и у кого в работе; с именем и отделом из справочника админов), поиск лимитов по странице Confluence при выделении текста, справочник админов (имя и отдел по логину) в окне истории тикета, автоподстановка своего Reddy ID в модалку экспорта файла, автоподстановка диапазона дат в фильтр, кнопка «Данные тикета» в форме редактирования и в каждой строке таблицы, которая копирует собранные поля и опциональный шаблон комментария в буфер обмена, кнопка «Добавить шаблонный комментарий» над Comment (internal) с готовыми текстами по статусу тикета, компактные кнопки вместо длинных ссылок на файлы в таблице, копирование значения любой ячейки по клику, копирование всего столбца кнопкой на заголовке, обмен сохранёнными фильтрами с коллегами через текстовый код и значок у Transaction ID, который показывает скрин, приложенный к транзакции в отчётах Deposit requests и Withdrawal requests (отчёт выбирается по типу тикета; у тикетов SMP M — скрин вывода с send-me-pay), а выделение номера в поле Agent wallet показывает, какому субагенту принадлежит кошелёк, по листу Payment references (у тикетов SMP M — какому провайдеру на send-me-pay). На страницах отчётов requestwithdrawal и requestrefill работает только превью вложений. Каждую функцию можно включить или выключить в блоке CONFIG или через панель настроек на странице (кнопка в левом нижнем углу).
// @match        https://th-managment.com/en/admin/backoffice/paymentsupport*
// @match        https://my-managment.com/en/admin/backoffice/paymentsupport*
// @match        https://managment.io/en/admin/backoffice/paymentsupport*
// @match        https://th-managment.com/en/admin/backoffice/ExtendedPaymentRequestList*
// @match        https://my-managment.com/en/admin/backoffice/ExtendedPaymentRequestList*
// @match        https://managment.io/en/admin/backoffice/ExtendedPaymentRequestList*
// @match        https://th-managment.com/en/admin/report/requestwithdrawal*
// @match        https://my-managment.com/en/admin/report/requestwithdrawal*
// @match        https://managment.io/en/admin/report/requestwithdrawal*
// @match        https://th-managment.com/en/admin/report/requestrefill*
// @match        https://my-managment.com/en/admin/report/requestrefill*
// @match        https://managment.io/en/admin/report/requestrefill*
// @match        https://send-me-pay.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      doc.office.lan
// @connect      send-me-pay.com
// @updateURL    https://raw.githubusercontent.com/partenkoEgor/Monitoring/main/scripts/th-team-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/partenkoEgor/Monitoring/main/scripts/th-team-helper.user.js
// ==/UserScript==

(function () {
  'use strict';

  // ------------------------------------------------------------------
  // НАСТРОЙКИ
  // ------------------------------------------------------------------
  const CONFIG = {
    // Какие функции включены. Чтобы отключить любую — поставить false.
    features: {
      // Превью вложений при наведении на ссылку в таблице + полноэкранный просмотр
      filePreview: true,
      // Тултип на статусе: для закрытых тикетов — предыдущий статус и кто
      // закрыл, для тикетов в работе — у кого в работе. Имя и отдел
      // подтягиваются из справочника админов, если он включён
      prevStatus: true,
      // Поиск лимитов по странице Confluence при выделении текста
      limitsFinder: true,
      // Справочник админов: имя и отдел по логину в окне истории тикета
      adminDirectory: true,
      // Подстановка своего Reddy ID
      messengerId: true,
      // Автоподстановка диапазона дат после применения фильтра
      autoDateRange: true,
      // Кнопка «Данные тикета» в форме редактирования: собирает поля
      // тикета и копирует их в буфер обмена
      ticketCopy: true,
      // Кнопка «Добавить шаблонный комментарий» над Comment (internal)
      // в форме Change ticket — набор готовых текстов зависит от статуса
      commentTemplates: true,
      // Компактные кнопки вместо длинных ссылок на файлы в таблице
      fileButtons: true,
      // Маленькая кнопка копирования значения одной ячейки при наведении
      cellCopy: true,
      // Кнопка рядом с «Saved filters»: поделиться сохранёнными фильтрами
      // кодом и добавить фильтры коллеги по его коду
      filterShare: true,
      // Кнопка на заголовке столбца: копирует все значения столбца
      // с текущей страницы, по одному в строке
      columnCopy: true,
      // Значок у номера в столбце Transaction ID: показывает скрин,
      // приложенный к самой транзакции в отчётах Deposit requests
      // и Withdrawal requests
      txScreen: true,
      // Выделил кошелёк в поле Agent wallet — окно с субагентом, которому
      // он принадлежит, по листу Payment references (у тикетов SMP M —
      // с провайдером по «Поиску по реквизитам» на send-me-pay)
      walletLookup: true,
    },

    // ── Страницы отчётов ─────────────────────────────────────────────
    // Отчёты по выводам и пополнениям (/admin/report/...). Остальные
    // функции рассчитаны на список тикетов, поэтому здесь запускаются
    // только перечисленные в features. Чтобы добавить функцию на эти
    // страницы — дописать её имя (ключ из CONFIG.features).
    reportPages: {
      paths: ['/admin/report/requestwithdrawal', '/admin/report/requestrefill'],
      features: ['filePreview'],
    },

    // ── Превью вложений ──────────────────────────────────────────────
    filePreview: {
      // Максимальная ширина картинки в попапе (px)
      maxWidth: 400,
      // Задержка перед скрытием попапа, чтобы успеть довести до него мышь (мс)
      hideDelay: 200,
      // Какие расширения считать картинками (для них доступен полноэкранный режим)
      imageExts: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'],
      // Какие расширения считать видео (показывается иконка + имя файла)
      videoExts: ['mp4', 'webm', 'mov', 'avi'],
      // Масштабирование в полноэкранном режиме
      zoom: {
        // Во сколько раз меняется масштаб за одно деление колеса мыши
        step: 1.15,
        // Минимальный масштаб. 1 — картинка, вписанная в экран;
        // меньше единицы разрешает уменьшать её сильнее.
        min: 1,
        // Предел увеличения
        max: 8,
      },
    },

    // ── Предыдущий статус, кто закрыл и кто в работе ─────────────────
    prevStatus: {
      // Для каких значений External Status показывать предыдущий статус
      // (в нижнем регистре). Сейчас — только закрытые тикеты. Чтобы
      // расширить, дописать статусы сюда, например: 'credited',
      // 'credited (m)', 'duplicated ticket'.
      triggers: ['closed', 'closed (m)'],
      // Для каких значений External Status показывать, у кого тикет
      // в работе (Admin username из самой свежей записи истории) и какой
      // статус был до того, как его взяли в работу
      inWorkTriggers: ['in progress', 'in progress (m)'],
      // Эндпоинт истории тикета
      historyUrl: '/admin/backoffice/paymentsupporthistory',
      // Сколько помнить ответ истории (мс). Закрытый тикет уже не меняется,
      // а тикет в работе может перехватить другой админ — поэтому кэш
      // не на всю сессию, а на минуту.
      cacheTtl: 60000,
      // Задержка перед скрытием тултипа (мс)
      hideDelay: 150,
    },

    // ── Поиск лимитов в Confluence ───────────────────────────────────
    limitsFinder: {
      // ВАЖНО: проверьте, что это нужная вам страница. Адрес взят из
      // скрипта Team B; если у вашей команды лимиты лежат на другой
      // странице, замените ссылку здесь.
      pageUrl: 'https://doc.office.lan/spaces/MENA/pages/373073072/%D0%9B%D0%98%D0%9C%D0%98%D0%A2%D0%AB+%D0%A0%D0%A3%D0%A7%D0%9D%D0%AB%D0%95',
      // В какой колонке таблицы работает выделение текста (подстрока
      // названия колонки, в нижнем регистре). На разных листах сайта эта
      // колонка называется по-разному (Query Subagent на одних, просто
      // Subagent на других, например на ExtendedPaymentRequestList) —
      // подстрока намеренно короче полного названия, чтобы совпадать
      // с обоими вариантами
      column: 'subagent',
      // Сколько ждать ответа от Confluence (мс)
      timeout: 15000,
      // Ширина всплывающего окна (px)
      width: 340,
    },

    // ── Справочник админов ───────────────────────────────────────────
    adminDirectory: {
      // Страница Confluence «Расшифровка логинов L2 PS» — одна таблица из
      // трёх столбцов в этом порядке: логин | имя | отдел. Столбцы
      // читаются по позиции, а не по названию — заголовки могут быть
      // любыми.
      pageUrl: 'https://doc.office.lan/spaces/MENA/pages/663814054/%D0%A0%D0%B0%D1%81%D1%88%D0%B8%D1%84%D1%80%D0%BE%D0%B2%D0%BA%D0%B0+%D0%BB%D0%BE%D0%B3%D0%B8%D0%BD%D0%BE%D0%B2+L2+PS',
      // Название колонки в окне «История тикета», где лежит логин
      // (подстрока, в нижнем регистре)
      column: 'admin username',
      // Сколько ждать ответа от Confluence (мс)
      timeout: 15000,
      // Задержка перед скрытием тултипа (мс)
      hideDelay: 150,
    },

    // ── Подстановка Reddy ID ──────────────────────────────────────────
    messengerId: {
      // Ключ в хранилище Tampermonkey
      storageKey: 'reddyId',
      // Атрибут в серверной разметке страницы, откуда берётся ID
      // (технически это поле называется curr_medium, но в интерфейсе
      // и в кнопках сайт называет этот мессенджер Reddy)
      sourceAttr: 'curr_medium',
      // Плейсхолдер поля в модалке SweetAlert2, куда подставляется ID.
      // Именно по нему находим поле — оно не имеет id/name, а кнопка,
      // открывающая модалку, может называться по-разному в разных местах
      fieldPlaceholder: 'Reddy ID',
    },

    // ── Автоподстановка дат ──────────────────────────────────────────
    autoDateRange: {
      // Насколько назад отсчитывать начало диапазона
      yearsBack: 1,
      // Случайный сдвиг даты «от» вперёд от точки «год назад», в днях
      // [мин, макс] включительно. Минимум 1 — чтобы не выйти за годовое
      // окно и чтобы дата не была ровно «год назад» каждый раз.
      shiftDays: [1, 30],
      // Время начала и конца диапазона [часы, минуты]
      startTime: [0, 0],
      endTime: [23, 59],
      // Окно «Saved filters» — дата подставляется только после Apply в нём.
      // Узнаём окно по полю выбора сохранённого фильтра (id не зависит от
      // языка сайта), а если его нет — по заголовку окна (нижний регистр).
      savedFiltersMarker: '#js-settings',
      savedFiltersTitle: 'saved filters',
      // Пауза после нажатия Apply, прежде чем искать поле даты (мс)
      applyDelay: 300,
      // Сколько ещё пытаться, если поле не появилось сразу
      retryInterval: 100,
      retryTimeout: 3000,
    },

    // ── Копирование данных тикета ──────────────────────────────────────
    ticketCopy: {
      // Заголовок поля, по которому распознаём, что открыта именно
      // форма редактирования тикета, а не какой-то другой диалог сайта.
      // Общая вёрстка модалок (.modal_wrap/.modal_content) и класс
      // .success-txt (просто зелёный текст) используются и в других
      // окнах, например в «Saved filters» — поэтому одного успешного
      // поиска .success-txt для показа кнопки недостаточно
      modalMarkerField: 'Comment (internal)',
      // Заголовки полей формы/шапки тикета, откуда берутся данные
      fields: {
        subagent: 'Subagent',
        userId: 'User ID',
        amount: 'Amount by receipt',
        date: 'Payment creation date',
        agentWallet: 'Agent wallet',
        userWallet: "User's wallet",
        recipientDepartment: 'Recipient department',
        transactionId: 'Transaction ID',
        uniqueTransferNumber: 'Unique transfer number',
        agent: 'Agent',
      },
      // Чем заменяется пустое значение поля в итоговом тексте
      emptyPlaceholder: '—',
      // Колонка в обычной таблице (не в форме Edit), куда вставляется
      // компактная кнопка копирования. Actions есть не на всех листах
      // (например, нет на ExtendedPaymentRequestList) — Ticket history
      // есть везде
      tableRowButtonColumn: 'Ticket history',
      // Заголовки колонок обычной таблицы для короткого набора полей,
      // который копирует кнопка в таблице (отличается от fields выше —
      // там полный набор для модалки в форме Edit)
      tableFields: {
        subagent: 'Subagent',
        userId: 'User ID',
        ticketId: 'Ticket ID',
        recipientDepartment: 'Department',
        country: 'Country',
      },
      // Варианты комментария в шапке сообщения. template получает объект
      // выбранных под-опций (или ничего, если под-опций нет) и
      // возвращает строку комментария, либо null — тогда комментарий не
      // добавляется вовсе.
      comments: [
        { label: 'Без комментария', template: null },
        {
          label: 'Лимит + возврат из Request for a refund',
          choices: [
            { key: 'limit', title: 'Сумма', options: ['ниже лимита', 'выше лимита'] },
            { key: 'status', title: 'Вернулся в', options: ['Received (M)', 'Approved (M)'] },
          ],
          template: (c) => `сумма ${c.limit}, уже ранее был в Request for a refund (M), вернулся в ${c.status} уточните, пожалуйста, получал ли агент средства?`,
        },
        {
          label: 'Подозрительный скриншот',
          template: () => 'уточните, пожалуйста, получал ли агент средства? Скриншот выглядит подозрительно.',
        },
      ],
    },

    // ── Шаблонные комментарии для Change ticket ─────────────────────────
    // Портировано из скрипта коллег (Team B, Edit Helper). В отличие от
    // оригинала, поля Status и Comment (internal) ищутся строго внутри
    // открытой карточки тикета, а не по всему документу — иначе на
    // странице со своим фильтром Status (или на другом диалоге сайта)
    // можно случайно прочитать чужое поле.
    commentTemplates: {
      // Заголовки полей формы тикета
      statusField: 'Status',
      commentField: 'Comment (internal)',
      // Префикс перед вставляемым текстом
      prefix: '// ',
      // Каждая группа матчится по числовому ID в начале названия статуса
      // (например "209 - Approved with correction (M)"). kind определяет
      // форму ввода:
      //  - 'options'   — список вариантов; у части может быть свой input
      //  - 'input'     — одно текстовое поле
      //  - 'antifraud' — переключатель «есть/нет одобренная транзакция»
      //                  + список Ticket ID (статусы 216/98)
      groups: [
        {
          ids: ['209', '55'],
          kind: 'options',
          options: [
            { label: 'Корректировка даты', text: 'Sir, please check the date and time. They have been corrected.' },
            { label: 'Другой субагент', text: 'Sir, please check this ticket. The payment was made to your wallet.' },
            { label: 'Корректировка суммы', text: 'Sir, please check the amount. It has been corrected.' },
            {
              label: 'Ошибка агента (найдено зачисление)',
              input: { placeholder: 'Номер транзакции' },
              template: (val) => `Sir, please check ${val || '(вставьте транзакцию)'} and set the right status.`,
            },
            { label: 'Ошибка агента (не найдено зачисление)', text: 'Sir, please attach the approved transaction related to the payment from the ticket or set the right status.' },
          ],
        },
        {
          ids: ['207'],
          kind: 'options',
          options: [
            { label: 'Ниже лимита', text: 'Sir, the amount is below the limit, please refund the money to the user and provide a screenshot.' },
            { label: 'Выше лимита', text: 'Sir, the amount is above the limit, please refund the money to the user and provide a screenshot.' },
          ],
        },
        {
          ids: ['210', '90'],
          kind: 'input',
          label: 'Original Ticket ID',
          placeholder: 'Номер оригинального тикета',
          template: (val) => `Original Ticket — ${val || '(не указан)'}`,
        },
        {
          ids: ['216', '98'],
          kind: 'antifraud',
          radios: [
            { value: 'no', label: 'Нет одобренной транзакции' },
            { value: 'yes', label: 'Есть одобренная транзакция' },
          ],
          approvedPlaceholder: 'например: 21078117761',
          template: (ticketIds, approvedTxn, hasApproved) => hasApproved
            ? `To Antifraud / Spam of complaints with approved payment ${approvedTxn || '(номер транзакции)'} / ${ticketIds.join(' / ') || '(тикеты)'}`
            : `To Antifraud / Who is the owner of payments? Received/Not Received / ${ticketIds.join(' / ') || '(тикеты)'}`,
        },
        {
          ids: ['243', '72'],
          kind: 'input',
          label: 'Номер транзакции',
          placeholder: 'Номер транзакции',
          template: (val) => `Credited to another account - ${val || '(номер транзакции)'}`,
        },
        {
          ids: ['240', '97'],
          kind: 'options',
          options: [
            { label: 'Ожидание ответа из Передачи смены', text: 'waiting for agent' },
            { label: 'Ожидание ответа от старших / передача старшим', text: 'waiting for senior' },
            { label: 'Передача старшим для создания транзакции', text: 'waiting for NR' },
            { label: 'Агент дважды выставляет неверный статус без корректной информации', text: 'Waiting for TA' },
            { label: 'Не получается изменить субагента в Deposits Recalculation', text: 'Waiting for MN' },
          ],
        },
      ],
    },

    // ── Кнопки вместо ссылок на файлы ──────────────────────────────────
    fileButtons: {
      // В каких колонках ссылки заменяются кнопками. Сравнение точное,
      // после нормализации пробелов и апострофов, в нижнем регистре.
      // В окне «История тикета» тот же смысловой столбец, что в основной
      // таблице называется Support team's files, называется Internal files —
      // поэтому оба варианта в списке.
      columns: ['user files', "agent's files", "support team's files", 'internal files'],
      // Подпись и цветовая категория (kind) кнопки по расширению файла.
      // kind: 'image' | 'pdf' | 'video' | 'other' — своим цветом выделены
      // только pdf и video, всё остальное (включая незнакомые расширения,
      // см. fallbackKind) — 'other', чтобы такие файлы бросались в глаза.
      types: {
        'Скрин': { exts: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'heic', 'heif', 'tif', 'tiff', 'svg'], kind: 'image' },
        'GIF': { exts: ['gif'], kind: 'image' },
        'PDF': { exts: ['pdf'], kind: 'pdf' },
        'Видео': { exts: ['mp4', 'webm', 'mov', 'avi', 'mkv', 'mpeg', 'mpg', 'm4v', '3gp'], kind: 'video' },
        'Аудио': { exts: ['mp3', 'wav', 'm4a', 'ogg', 'aac'], kind: 'other' },
        'DOC': { exts: ['doc', 'docx', 'odt', 'rtf'], kind: 'other' },
        'XLS': { exts: ['xls', 'xlsx', 'csv', 'ods'], kind: 'other' },
        'Архив': { exts: ['zip', 'rar', '7z', 'tar', 'gz'], kind: 'other' },
        'TXT': { exts: ['txt'], kind: 'other' },
      },
      fallbackLabel: 'Файл',
      fallbackKind: 'other',
    },

    // ── Обмен сохранёнными фильтрами ───────────────────────────────────
    filterShare: {
      // Эндпоинты сайта: список сохранённых фильтров страницы и сохранение
      // одного фильтра. Те же запросы сайт делает сам при открытии
      // «Saved filters» и при нажатии «Save filter».
      getUrl: '/admin/filter/get',
      saveUrl: '/admin/filter/save',
      // Сохранённые фильтры привязаны к странице через reportId. Для
      // Extended номер взят из запроса /admin/filter/get; для paymentsupport —
      // из ссылок на файлы этой страницы (у Extended в них тот же номер,
      // что и в фильтрах). Ключ — часть адреса после /backoffice/, в нижнем
      // регистре. Если страницы здесь нет, номер берётся из ссылок на файлы
      // в основной таблице.
      reports: {
        paymentsupport: { id: '08e0508d5f806e2b71eb556c7108526c', label: 'List of payment queries' },
        extendedpaymentrequestlist: { id: 'd7b421f82c0cb8682ab375b35b131e71', label: 'List of payment queries (Extended)' },
      },
      // Начало кода, по которому его узнаёт окно «Добавить по коду»
      codePrefix: 'TH-FILTERS:',
      // Сколько фильтров максимум принимается из одного кода
      maxFilters: 200,
      // Пауза между сохранениями фильтров при добавлении по коду (мс):
      // фильтры уходят на сервер по одному, а не десятками подряд
      saveDelay: 500,
    },

    // ── Копирование столбца ──────────────────────────────────────────
    columnCopy: {
      // Чем разделять значения: перенос строки — при вставке в таблицу
      // каждое значение встаёт в свою строку одного столбца
      separator: '\n',
      // Сколько показывать «Скопировано: N» на кнопке (мс)
      doneDuration: 1500,
      // Задержка перед скрытием кнопки, когда мышь ушла с заголовка (мс)
      hideDelay: 150,
    },

    // ── Скрин транзакции по Transaction ID ───────────────────────────
    txScreen: {
      // Где искать транзакцию. Запрос тот же, что делает страница отчёта
      // по Apply с номером в поле ID (дату фильтра сервер при заполненном
      // ID не учитывает). Номера депозитов и выводов из разных серий могут
      // совпадать, поэтому сначала по тикету определяется его тип (см.
      // ticketTypes) и запрос идёт только в отчёт этого типа. Если тип
      // узнать не удалось — во все отчёты по порядку, до первой находки.
      //   type       — тип тикета, к которому относится отчёт
      //   form       — остальные поля формы отчёта, как их шлёт сама
      //                страница (date_from, date_to и id скрипт добавляет сам)
      //   userColumn — колонка ответа с User ID: у отчётов она называется по-разному
      //   reportId, fileType, pathPrefix — как страница отчёта собирает
      //                ссылку на файл: /admin/amazon/?url=<pathPrefix><путь>
      //                &report_id=<reportId>&user_id=...[&type=<fileType>]
      sources: [
        {
          type: 'deposit',
          label: 'Deposit requests',
          url: '/en/admin/report/requestrefill',
          form: {
            filter_by_date: null, status: null, user_id: null, bank_id: null,
            countryIds: [], currencyIds: [], ref_ids: null,
            subagent_id: [], subagents: [], subagentGroups: [],
          },
          userColumn: 'IdUser',
          reportId: '1c02b05bc4259568a61f1097eb78eb5e',
          fileType: 1,
          pathPrefix: '/',
        },
        {
          type: 'withdrawal',
          label: 'Withdrawal requests',
          url: '/en/admin/report/requestwithdrawal',
          form: {
            filter_by_date: 1, status: null, user_id: null, bank_id: null,
            countryIds: [], currencyIds: [], ref_id: null, ref_ids: [],
            subagent_id: [],
          },
          userColumn: 'id_user',
          reportId: '6bd19af0e9a32b9da1b0103af860b393',
          fileType: null,
          pathPrefix: '',
        },
      ],
      // Тип тикета — поле idTypePayment в ответе списка тикетов. В таблице
      // его нет, поэтому скрипт делает тот же запрос, что страница тикетов
      // при поиске по Ticket ID: даты пустые, остальные фильтры пустые,
      // idTicket — номер тикета строкой (скрипт подставляет сам).
      ticketUrl: '/en/admin/backoffice/paymentsupport',
      ticketForm: {
        dateFrom: '', dateTo: '', isVip: false, myTickets: false, isSupport: null,
        userId: null, transactionId: '', uniqueTransferNumber: null,
        numberWallet: null, walletNumber: null, selectDtChange: null,
        agentId: [], subAgentId: [], topicId: [], subTopicId: [], refIds: [],
        countryIds: [], currencyIds: null, departments: [], adminSelect: [],
        externalStatus: [], internalStatus: [], idStatusUser: [],
        requestTypeIds: [], depositTransactionStatus: [], withdrawalTransactionStatus: [],
        nameColumnToSort: null, orderBy: -1, page: 1, perPage: 100,
      },
      // Заголовок столбца с номером тикета в таблице тикетов
      ticketColumn: 'Ticket ID',
      // idTypePayment → тип из sources: 1 — депозиты («Unsuccessful
      // deposit»), 2 — выводы («I didn't receive my withdrawal», «Error while
      // withdrawing funds»). Значения нет в списке — тип неизвестен, и
      // транзакция ищется во всех отчётах по порядку.
      ticketTypes: { 1: 'deposit', 2: 'withdrawal' },
      // Через сколько ответ по транзакции считается устаревшим (мс). До
      // этого повторное наведение запрос не повторяет.
      cacheTtl: 5 * 60 * 1000,
      // Задержка перед запросом при наведении на значок (мс) — чтобы мышь,
      // просто проходящая по таблице, не отправляла запросы
      hoverDelay: 250,
      // Тикеты SMP M: скрин вывода лежит не в отчётах сайта, а на
      // send-me-pay.com (страница «Корректировки ордеров», столбец «Файл
      // подтверждения (провайдер)»). Подключение к send-me-pay — раздел smp
      // ниже. Депозиты SMP пока ищутся как раньше — в отчётах сайта.
      smp: {
        // Тот же запрос, что делает страница при поиске по «ID ордера
        // клиента»: JSON-RPC order.list. externalIDs (номер транзакции из
        // тикета) и isDeposit скрипт подставляет сам
        filter: {
          order: ['created_at desc'],
          withConfirmationDocument: true,
          exactExternalIDs: true,
        },
        // Файл подтверждения: GET <documentUrl><confirmationDocumentID>
        documentUrl: '/api/payment/v1/confirmation-documents/',
        // Страница, которая открывается по клику, если ключа доступа нет.
        // Номер скрипт на send-me-pay сам впишет в поле фильтра и нажмёт кнопку
        pageUrl: '/orders-correction',
        filterInputId: 'form_item_externalIDs',
        applyButton: 'Применить',
      },
    },

    // ── send-me-pay.com: тикеты SMP M ─────────────────────────────────
    // Общее для «Скрина транзакции» и «Субагента по кошельку»: по тикетам
    // SMP M данные лежат не на сайте, а на send-me-pay.com
    smp: {
      // Тип тикета — поле requestTypeName списка тикетов (столбец Ticket type)
      ticketTypes: ['SMP M'],
      origin: 'https://send-me-pay.com',
      // API — JSON-RPC: POST с телом [{jsonrpc, id, method, params}]
      apiUrl: '/api/payment/',
      // Заголовки, которые сайт сам отправляет с запросами к API
      headers: { 'x-sync-on': 'true' },
      // send-me-pay пускает только по ключу доступа (Authorization:
      // Bearer …), который живёт на вкладке send-me-pay. Скрипт берёт его
      // оттуда, пока вкладка открыта, и хранит в хранилище Tampermonkey —
      // его видит только этот скрипт. Старше этого срока — не используется
      tokenKey: 'smpToken',
      tokenMaxAge: 12 * 60 * 60 * 1000,
      // Сколько ждать ответа send-me-pay (мс)
      timeout: 20000,
    },

    // ── Субагент по кошельку (Agent wallet) ──────────────────────────
    walletLookup: {
      // Лист Payment references: тот же запрос, что он делает по Apply —
      // POST с телом {wallet: "<номер>"}. Адрес без домена: запрос уходит
      // на то зеркало, где открыта страница
      url: '/en/admin/banktransfer/paymentreferences',
      // Заголовок поля формы тикета, в котором работает выделение
      fieldTitle: 'Agent wallet',
      // Столбец таблицы с кошельком агента (подстрока названия, в нижнем
      // регистре): на сайте он называется «Agent's wallet» — 's и апострофы
      // при сравнении отбрасываются, поэтому здесь без них
      column: 'agent wallet',
      // Выделение короче — не искать: случайно задетые пара символов не
      // повод для запроса. Длиннее — это уже не номер кошелька
      minLength: 4,
      maxLength: 64,
      // Столбцы ответа. Строки собираются по субагенту (ID, а если его нет —
      // имя): у одного субагента бывает десяток строк с одним кошельком.
      // Субагент — главное, ради чего ищем, — выносится в заголовок окна;
      // ID агента показывается рядом с именем агента
      subagentColumn: 'NameSubagent',
      subagentIdColumn: 'idSubAgent',
      joinIds: { NameAgent: 'idAgent' },
      // Банк — в списке субагентов, когда кошелёк нашёлся у нескольких
      bankColumn: 'BankName',
      // «Last used»: субагенты и их строки идут от свежих к старым
      dateColumn: 'max_dt',
      // Реквизиты — строка JSON, показывается «поле — значение»
      detailsColumn: 'details',
      // Где искать кошелёк, решает тип тикета: SMP M — на send-me-pay,
      // остальные — в Payment references. Тип берётся из столбца Ticket type
      // той же строки таблицы, а если его нет — по номеру тикета (столбец
      // Ticket ID или заголовок формы «Change ticket no.…») из списка
      // тикетов. Тип узнать не удалось — ищем и там, и там
      ticketTypeColumn: 'Ticket type',
      ticketIdColumn: 'Ticket ID',
      // Тикеты SMP M: кошелёк — реквизит провайдера на send-me-pay.com.
      // Запрос тот же, что делает страница «Поиск по реквизитам» с
      // заполненным «Номер счета»: JSON-RPC subject.searchByValue. Номер
      // скрипт подставляет сам. Подключение — раздел smp выше
      smp: {
        method: 'subject.searchByValue',
        // Поле реквизита с номером счёта
        valueKey: 'current_number',
        // Клиент — обязательный фильтр страницы; у наших тикетов всегда webDefault
        clientIDs: ['1634136170319257600'],
        options: {
          withAgent: true, withAuthor: true, withClient: true,
          withMethod: true, withClientMethod: true,
          order: ['created_at desc'],
          // Как «Показывать удаленные»: по старому тикету реквизит мог
          // быть уже удалён — его тоже показываем, с пометкой
          unscoped: true,
        },
        limit: 50,
        // Страница для ссылки «открыть на send-me-pay»: номер скрипт на
        // send-me-pay сам впишет в поле и нажмёт кнопку
        pageUrl: '/requisite',
        filterLabel: 'Номер счета',
        applyButton: 'Применить',
      },
      // Сколько помнить ответ по кошельку (мс)
      cacheTtl: 5 * 60 * 1000,
      // Ширина окна (px)
      width: 360,
    },

    // Подробный лог в консоль (F12 → Console)
    debug: false,
  };

  // ------------------------------------------------------------------
  // ОБЩЕЕ
  // ------------------------------------------------------------------

  // Со включённым @grant скрипт работает в песочнице, и window здесь —
  // не окно страницы. Тему админка держит в своей переменной, поэтому
  // читаем её через unsafeWindow, когда он доступен.
  const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const isDark = pageWindow._THEME === 'dark';

  const T = isDark ? {
    bg: '#1C2128',
    border: '#30363D',
    text: '#C9D1D9',
    textStrong: '#E6EDF3',
    textDim: '#8B949E',
    imgBg: '#0D1117',
    panel: '#161B22',
    shadow: '0 8px 24px rgba(0,0,0,0.45)',
  } : {
    bg: '#fff',
    border: '#DFE1E6',
    text: '#42526E',
    textStrong: '#172B4D',
    textDim: '#8993A4',
    imgBg: '#F7F8FA',
    panel: '#F6F7F8',
    shadow: '0 8px 24px rgba(0,0,0,0.18)',
  };

  const ACCENT = '#2ABFCF';
  const ACCENT_HOVER = '#1fa8b8';

  function log(...args) {
    if (CONFIG.debug) console.log('[TeamHelper]', ...args);
  }

  function addStyle(id, css) {
    if (document.getElementById(id)) return false;
    const el = document.createElement('style');
    el.id = id;
    el.textContent = css;
    document.head.appendChild(el);
    return true;
  }

  // Держит элемент в пределах экрана: возвращает координаты левого верхнего угла
  function clampToViewport(left, top, width, height, margin) {
    const m = margin === undefined ? 12 : margin;
    if (left + width > window.innerWidth - m) left = window.innerWidth - width - m;
    if (left < m) left = m;
    if (top + height > window.innerHeight - m) top = window.innerHeight - height - m;
    if (top < m) top = m;
    return { left, top };
  }

  // Ставит тултип рядом с курсором, переворачивая его у краёв экрана
  function placeNearCursor(el, x, y, margin) {
    const m = margin === undefined ? 14 : margin;
    const w = el.offsetWidth || 200;
    const h = el.offsetHeight || 50;
    el.style.left = (x + m + w > window.innerWidth ? x - w - m : x + m) + 'px';
    el.style.top = (y + m + h > window.innerHeight ? y - h - m : y + m) + 'px';
  }

  // POST с JSON на тот же домен, где открыта страница (поэтому работает
  // на всех трёх зеркалах), с теми же заголовками, что шлёт сам сайт.
  // Ошибки — с понятной причиной для подсказки: нет связи, код ответа
  // или страница входа вместо JSON (истекла сессия).
  async function postSiteJson(url, body) {
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/plain, */*',
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (typeof pageWindow._TIMEZONE === 'string') headers['X-Time-Zone'] = pageWindow._TIMEZONE;

    let r;
    try {
      r = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify(body),
      });
    } catch (err) {
      throw new Error('нет связи с сервером');
    }
    if (!r.ok) throw new Error(`сервер ответил ${r.status}`);
    try {
      return await r.json();
    } catch (err) {
      // Вместо JSON обычно приходит страница входа — сессия закончилась
      throw new Error('сервер ответил не данными — возможно, истекла сессия, обновите страницу');
    }
  }

  // ==================================================================
  // 1. ПРЕВЬЮ ВЛОЖЕНИЙ ПРИ НАВЕДЕНИИ
  // ==================================================================

  function initFilePreview() {
    const CFG = CONFIG.filePreview;

    addStyle('th-helper-preview-style', `
      #th-preview-popup {
        position: fixed;
        z-index: 99999;
        background: ${T.bg};
        border: .5px solid ${T.border};
        border-radius: 10px;
        box-shadow: ${T.shadow};
        overflow: hidden;
        pointer-events: none;
        display: none;
        opacity: 0;
        transition: opacity .15s;
        max-width: ${CFG.maxWidth}px;
        width: max-content;
      }
      #th-preview-popup.visible {
        display: block;
        opacity: 1;
        pointer-events: auto;
      }
      #th-preview-popup img {
        display: block;
        max-width: ${CFG.maxWidth}px;
        max-height: calc(100vh - 120px);
        width: auto;
        height: auto;
        object-fit: contain;
        background: ${T.imgBg};
      }
      .th-preview-actions {
        display: flex;
        border-bottom: .5px solid rgba(255,255,255,0.2);
      }
      .th-preview-btn {
        flex: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 8px 12px;
        border: none;
        border-right: .5px solid rgba(255,255,255,0.2);
        background: ${ACCENT};
        font-size: 12px;
        font-weight: 600;
        color: #fff;
        cursor: pointer;
        white-space: nowrap;
        transition: background .12s;
        text-decoration: none;
        letter-spacing: .02em;
      }
      .th-preview-btn:last-child { border-right: none; }
      .th-preview-btn:hover { background: ${ACCENT_HOVER}; }
      .th-preview-btn svg { flex-shrink: 0; pointer-events: none; }
      .th-preview-file-wrap {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 14px 16px;
      }
      .th-preview-file-name {
        font-size: 12px;
        color: ${T.text};
        font-weight: 500;
        word-break: break-all;
        max-width: 300px;
      }
      .th-preview-loading {
        padding: 20px 24px;
        font-size: 11px;
        color: ${T.textDim};
        text-align: center;
        min-width: 160px;
      }
      #th-lightbox {
        position: fixed;
        inset: 0;
        z-index: 999999;
        background: rgba(0,0,0,0.88);
        display: none;
        align-items: center;
        justify-content: center;
        flex-direction: column;
        gap: 12px;
      }
      #th-lightbox.open { display: flex; }
      #th-lightbox-img-wrap {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 16px;
        width: 100vw;
        box-sizing: border-box;
        padding: 0 16px;
      }
      /* Сцена обрезает картинку при увеличении. Картинка позиционируется
         абсолютно и центрируется через transform — так её размер можно
         задавать скриптом, не ломая раскладку соседних стрелок. */
      #th-lightbox-stage {
        flex: 1 1 auto;
        max-width: 88vw;
        height: 76vh;
        position: relative;
        overflow: hidden;
        touch-action: none;
      }
      #th-lightbox img {
        position: absolute;
        left: 50%;
        top: 50%;
        /* Размер задаёт скрипт — см. applyTransform */
        max-width: none;
        max-height: none;
        border-radius: 6px;
        box-shadow: 0 8px 40px rgba(0,0,0,0.5);
        display: block;
        transform-origin: center center;
        user-select: none;
        -webkit-user-drag: none;
      }
      #th-lightbox img.zoomed { cursor: grab; }
      #th-lightbox img.dragging { cursor: grabbing; }
      #th-lightbox-toolbar {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 5px 8px;
        border-radius: 999px;
        background: rgba(255,255,255,0.10);
        border: .5px solid rgba(255,255,255,0.22);
      }
      .th-lightbox-tool {
        width: 32px; height: 32px;
        border-radius: 50%;
        background: transparent;
        border: none;
        color: #fff;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background .15s;
        padding: 0;
      }
      .th-lightbox-tool:hover:not(:disabled) { background: rgba(255,255,255,0.20); }
      .th-lightbox-tool:disabled { opacity: .3; cursor: default; }
      .th-lightbox-sep {
        width: 1px;
        height: 18px;
        background: rgba(255,255,255,0.22);
        margin: 0 3px;
      }
      #th-lightbox-zoom-label {
        min-width: 48px;
        padding: 5px 2px;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: rgba(255,255,255,0.85);
        font-family: inherit;
        font-size: 11px;
        font-weight: 600;
        text-align: center;
        cursor: pointer;
        transition: background .15s;
      }
      #th-lightbox-zoom-label:hover { background: rgba(255,255,255,0.20); }
      .th-lightbox-arrow {
        width: 40px; height: 40px;
        border-radius: 50%;
        background: rgba(255,255,255,0.15);
        border: .5px solid rgba(255,255,255,0.3);
        color: #fff;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background .15s;
        flex-shrink: 0;
      }
      .th-lightbox-arrow:hover { background: rgba(255,255,255,0.28); }
      .th-lightbox-arrow:disabled { opacity: 0.25; cursor: default; }
      #th-lightbox-counter {
        font-size: 12px;
        color: rgba(255,255,255,0.6);
        text-align: center;
        min-height: 16px;
      }
      #th-lightbox-close {
        position: absolute;
        top: 18px; right: 22px;
        width: 36px; height: 36px;
        border-radius: 50%;
        background: rgba(255,255,255,0.15);
        border: .5px solid rgba(255,255,255,0.3);
        color: #fff;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background .15s;
        z-index: 1;
      }
      #th-lightbox-close:hover { background: rgba(255,255,255,0.28); }
    `);

    const ICON_FULLSCREEN = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;
    const ICON_NEW_TAB = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
    const ICON_PDF = `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#E24B4A" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="15" y2="17"/></svg>`;
    const ICON_VIDEO = `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#7C3AED" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>`;
    const ICON_ROTATE_LEFT = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`;
    const ICON_ROTATE_RIGHT = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>`;
    const ICON_ZOOM_IN = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`;
    const ICON_ZOOM_OUT = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`;

    const popup = document.createElement('div');
    popup.id = 'th-preview-popup';
    document.body.appendChild(popup);

    // ── Полноэкранный просмотр ───────────────────────────────────────

    const lightbox = document.createElement('div');
    lightbox.id = 'th-lightbox';

    const lbClose = document.createElement('button');
    lbClose.id = 'th-lightbox-close';
    lbClose.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;

    const lbWrap = document.createElement('div');
    lbWrap.id = 'th-lightbox-img-wrap';

    const lbPrev = document.createElement('button');
    lbPrev.className = 'th-lightbox-arrow';
    lbPrev.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`;

    const lbImg = document.createElement('img');

    const lbNext = document.createElement('button');
    lbNext.className = 'th-lightbox-arrow';
    lbNext.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`;

    const lbStage = document.createElement('div');
    lbStage.id = 'th-lightbox-stage';
    lbStage.appendChild(lbImg);

    const lbCounter = document.createElement('div');
    lbCounter.id = 'th-lightbox-counter';

    // ── Панель поворота и масштаба ───────────────────────────────────

    const toolbar = document.createElement('div');
    toolbar.id = 'th-lightbox-toolbar';

    function makeTool(title, icon) {
      const b = document.createElement('button');
      b.className = 'th-lightbox-tool';
      b.title = title;
      b.innerHTML = icon;
      return b;
    }

    const btnRotateL = makeTool('Повернуть влево на 90°', ICON_ROTATE_LEFT);
    const btnRotateR = makeTool('Повернуть вправо на 90°', ICON_ROTATE_RIGHT);
    const btnZoomOut = makeTool('Уменьшить', ICON_ZOOM_OUT);
    const btnZoomIn = makeTool('Увеличить', ICON_ZOOM_IN);

    const zoomLabel = document.createElement('button');
    zoomLabel.id = 'th-lightbox-zoom-label';
    zoomLabel.title = 'Сбросить поворот и масштаб';
    zoomLabel.textContent = '100%';

    const sep = document.createElement('div');
    sep.className = 'th-lightbox-sep';

    toolbar.appendChild(btnRotateL);
    toolbar.appendChild(btnRotateR);
    toolbar.appendChild(sep);
    toolbar.appendChild(btnZoomOut);
    toolbar.appendChild(zoomLabel);
    toolbar.appendChild(btnZoomIn);

    lbWrap.appendChild(lbPrev);
    lbWrap.appendChild(lbStage);
    lbWrap.appendChild(lbNext);
    lightbox.appendChild(lbClose);
    lightbox.appendChild(lbWrap);
    lightbox.appendChild(toolbar);
    lightbox.appendChild(lbCounter);
    document.body.appendChild(lightbox);

    let lbUrls = [];
    let lbIndex = 0;

    // Состояние просмотра текущей картинки
    let rotation = 0;   // градусы, кратно 90
    let zoom = 1;       // масштаб, заданный пользователем
    let panX = 0;       // сдвиг перетаскиванием, в пикселях экрана
    let panY = 0;

    // Пересчитывает размер и положение картинки.
    //
    // Размер задаётся в вёрстке (width/height), а не через transform: scale.
    // Это принципиально для чёткости: браузер растрирует картинку один раз
    // в её вёрстанном размере, и scale потом растягивает уже готовый растр,
    // не обращаясь к оригиналу. Вписанный в экран скриншот 2400px шириной
    // растрируется, скажем, в 912px — и при увеличении мы видим растянутые
    // 912px вместо настоящих 2400px. Если же менять именно вёрстанный
    // размер, браузер каждый раз растрирует заново из полноразмерного
    // оригинала, и вся детализация файла доходит до экрана.
    //
    // Растр крупнее натурального разрешения смысла не имеет — новых деталей
    // там взяться неоткуда, а память он съедает быстро. Поэтому вёрстанный
    // размер ограничен оригиналом, а всё, что сверх него, догоняется
    // через scale.
    function applyTransform() {
      const natW = lbImg.naturalWidth;
      const natH = lbImg.naturalHeight;
      // Пока новая картинка не загрузилась, размеры относятся к предыдущей
      if (!natW || !natH || !lbImg.complete) return;

      const stageW = lbStage.clientWidth;
      const stageH = lbStage.clientHeight;
      const upright = rotation % 180 === 0;

      // Во сколько раз ужать картинку, чтобы она целиком влезла в сцену
      // с учётом поворота. Мелкие картинки не растягиваем.
      const fit = Math.min(
        1,
        stageW / (upright ? natW : natH),
        stageH / (upright ? natH : natW)
      );

      // Размер, который картинка должна занять на экране
      const dispW = natW * fit * zoom;
      const dispH = natH * fit * zoom;

      const layoutW = Math.min(dispW, natW);
      const layoutH = layoutW * natH / natW;
      const extra = layoutW > 0 ? dispW / layoutW : 1;

      lbImg.style.width = layoutW + 'px';
      lbImg.style.height = layoutH + 'px';

      // Габарит на экране с учётом поворота — по нему ограничиваем сдвиг,
      // чтобы картинку нельзя было утащить за её собственные края
      const screenW = upright ? dispW : dispH;
      const screenH = upright ? dispH : dispW;
      const maxX = Math.max(0, (screenW - stageW) / 2);
      const maxY = Math.max(0, (screenH - stageH) / 2);
      panX = Math.min(maxX, Math.max(-maxX, panX));
      panY = Math.min(maxY, Math.max(-maxY, panY));

      // Порядок важен: -50% центрирует картинку в сцене, затем сдвиг
      // считается в координатах экрана и не «переворачивается» вместе
      // с картинкой, и только потом идут поворот и остаточный масштаб.
      lbImg.style.transform =
        `translate(-50%, -50%) translate(${Math.round(panX)}px, ${Math.round(panY)}px)`
        + ` rotate(${rotation}deg) scale(${extra.toFixed(4)})`;

      lbImg.classList.toggle('zoomed', zoom > 1);
      zoomLabel.textContent = Math.round(zoom * 100) + '%';
      btnZoomOut.disabled = zoom <= CFG.zoom.min + 1e-6;
      btnZoomIn.disabled = zoom >= CFG.zoom.max - 1e-6;
      updateCounter();
    }

    function resetView() {
      rotation = 0;
      zoom = 1;
      panX = 0;
      panY = 0;
      applyTransform();
    }

    function rotateBy(delta) {
      rotation = (rotation + delta + 360) % 360;
      // После поворота картинка перекладывается заново — сдвиг от прошлой
      // ориентации оказался бы бессмысленным
      panX = 0;
      panY = 0;
      applyTransform();
    }

    // cx, cy — точка, которая должна остаться на месте, в координатах
    // относительно центра сцены. Без них масштабируем от центра.
    function setZoom(next, cx, cy) {
      const clamped = Math.min(CFG.zoom.max, Math.max(CFG.zoom.min, next));
      if (Math.abs(clamped - zoom) < 1e-6) return;
      if (cx !== undefined) {
        const k = clamped / zoom;
        panX = cx - k * (cx - panX);
        panY = cy - k * (cy - panY);
      }
      zoom = clamped;
      applyTransform();
    }

    function stageCenterOffset(e) {
      const rect = lbStage.getBoundingClientRect();
      return {
        x: e.clientX - (rect.left + rect.width / 2),
        y: e.clientY - (rect.top + rect.height / 2),
      };
    }

    // Показываем разрешение файла: сразу видно, мелкий ли это оригинал,
    // если картинка выглядит нечёткой при увеличении
    function updateCounter() {
      const parts = [];
      if (lbUrls.length > 1) parts.push(`${lbIndex + 1} / ${lbUrls.length}`);
      if (lbImg.complete && lbImg.naturalWidth) {
        parts.push(`${lbImg.naturalWidth}×${lbImg.naturalHeight}`);
      }
      lbCounter.textContent = parts.join('  ·  ');
    }

    function updateLightbox() {
      lbImg.src = lbUrls[lbIndex];
      lbPrev.disabled = lbIndex === 0;
      lbNext.disabled = lbIndex === lbUrls.length - 1;
      lbPrev.style.visibility = lbUrls.length > 1 ? 'visible' : 'hidden';
      lbNext.style.visibility = lbUrls.length > 1 ? 'visible' : 'hidden';
      updateCounter();
      // Новая картинка — новый лист: поворот и масштаб сбрасываются
      resetView();
    }

    function openLightbox(urls, startIndex) {
      lbUrls = urls;
      lbIndex = startIndex || 0;
      updateLightbox();
      lightbox.classList.add('open');
    }

    function closeLightbox() {
      lightbox.classList.remove('open');
      lbImg.src = '';
      resetView();
    }

    // Размер картинки известен только после загрузки — тогда и считаем вписывание
    lbImg.addEventListener('load', applyTransform);
    window.addEventListener('resize', () => {
      if (lightbox.classList.contains('open')) applyTransform();
    });

    lbPrev.addEventListener('click', e => {
      e.stopPropagation();
      if (lbIndex > 0) { lbIndex--; updateLightbox(); }
    });
    lbNext.addEventListener('click', e => {
      e.stopPropagation();
      if (lbIndex < lbUrls.length - 1) { lbIndex++; updateLightbox(); }
    });
    lbClose.addEventListener('click', e => { e.stopPropagation(); closeLightbox(); });

    btnRotateL.addEventListener('click', e => { e.stopPropagation(); rotateBy(-90); });
    btnRotateR.addEventListener('click', e => { e.stopPropagation(); rotateBy(90); });
    btnZoomIn.addEventListener('click', e => { e.stopPropagation(); setZoom(zoom * CFG.zoom.step); });
    btnZoomOut.addEventListener('click', e => { e.stopPropagation(); setZoom(zoom / CFG.zoom.step); });
    zoomLabel.addEventListener('click', e => { e.stopPropagation(); resetView(); });

    // ── Масштабирование колесом мыши ─────────────────────────────────

    lightbox.addEventListener('wheel', e => {
      if (!lightbox.classList.contains('open')) return;
      // Иначе прокрутится страница под лайтбоксом
      e.preventDefault();
      const { x, y } = stageCenterOffset(e);
      setZoom(e.deltaY < 0 ? zoom * CFG.zoom.step : zoom / CFG.zoom.step, x, y);
    }, { passive: false });

    // ── Перетаскивание увеличенной картинки ──────────────────────────

    let dragging = false;
    let dragMoved = false;
    let dragStart = { x: 0, y: 0, panX: 0, panY: 0 };

    lbImg.addEventListener('mousedown', e => {
      if (zoom <= 1) return;
      e.preventDefault();
      dragging = true;
      dragMoved = false;
      dragStart = { x: e.clientX, y: e.clientY, panX: panX, panY: panY };
      lbImg.classList.add('dragging');
    });

    window.addEventListener('mousemove', e => {
      if (!dragging) return;
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragMoved = true;
      panX = dragStart.panX + dx;
      panY = dragStart.panY + dy;
      applyTransform();
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      lbImg.classList.remove('dragging');
    });

    lightbox.addEventListener('click', e => {
      // Если мышь отпустили за пределами картинки после перетаскивания,
      // клик всплывает до фона — закрывать лайтбокс в этом случае не нужно
      if (dragMoved) { dragMoved = false; return; }
      if (e.target === lightbox) closeLightbox();
    });

    lbImg.addEventListener('dblclick', e => { e.stopPropagation(); resetView(); });

    document.addEventListener('keydown', e => {
      if (!lightbox.classList.contains('open')) return;
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowLeft' && lbIndex > 0) { lbIndex--; updateLightbox(); }
      if (e.key === 'ArrowRight' && lbIndex < lbUrls.length - 1) { lbIndex++; updateLightbox(); }
    });

    // ── Разбор ссылок ────────────────────────────────────────────────

    function getExt(path) {
      return (path.split('?')[0].split('.').pop() || '').toLowerCase();
    }

    function getFileName(path) {
      try {
        return decodeURIComponent(path.split('?')[0].split('/').pop() || path);
      } catch (e) {
        return path.split('?')[0].split('/').pop() || path;
      }
    }

    function isImage(path) { return CFG.imageExts.includes(getExt(path)); }
    function isVideo(path) { return CFG.videoExts.includes(getExt(path)); }
    function isPdf(path) { return getExt(path) === 'pdf'; }
    function isPreviewable(path) { return isImage(path) || isPdf(path) || isVideo(path); }

    // Кроме ссылок превью показывается у любого элемента с атрибутом
    // data-th-preview-href — так устроен значок «Скрин транзакции»: файл
    // берётся из отчёта, и ссылки в ячейке нет.
    function previewHref(el) {
      return el.getAttribute('href') || el.getAttribute('data-th-preview-href') || '';
    }

    // Ссылка может вести на вьюер вида /viewer?url=<реальный путь>.
    // Тип файла определяем по реальному пути, а открываем — исходную ссылку.
    function resolveFileUrl(anchor) {
      return resolveHref(previewHref(anchor));
    }

    function resolveHref(href) {
      try {
        const abs = new URL(href, window.location.origin);
        const urlParam = abs.searchParams.get('url');
        if (urlParam) return { previewUrl: href, filePath: decodeURIComponent(urlParam) };
      } catch (e) { /* относительный или битый href — используем как есть */ }
      return { previewUrl: href, filePath: href };
    }

    // Все картинки из той же ячейки — чтобы листать их в полноэкранном режиме.
    // У значка скрина транзакции список свой (data-th-preview-urls): это
    // файлы транзакции, а не ссылки ячейки.
    function getCellImageUrls(anchor) {
      if (anchor.dataset.thPreviewUrls) {
        try {
          return JSON.parse(anchor.dataset.thPreviewUrls)
            .filter(href => isImage(resolveHref(href).filePath));
        } catch (e) {
          return [];
        }
      }
      const td = anchor.closest('td');
      if (!td) return [];
      return Array.from(td.querySelectorAll('a'))
        .map(a => resolveFileUrl(a))
        .filter(({ filePath }) => isImage(filePath))
        .map(({ previewUrl }) => previewUrl);
    }

    // ── Сборка попапа ────────────────────────────────────────────────

    function makeActions(anchor, previewUrl, withFullscreen) {
      const bar = document.createElement('div');
      bar.className = 'th-preview-actions';

      if (withFullscreen) {
        const btnFull = document.createElement('button');
        btnFull.className = 'th-preview-btn';
        btnFull.innerHTML = `${ICON_FULLSCREEN} Fullscreen`;
        btnFull.addEventListener('click', e => {
          e.stopPropagation();
          const urls = getCellImageUrls(anchor);
          const startIdx = urls.indexOf(previewUrl);
          openLightbox(urls.length ? urls : [previewUrl], startIdx >= 0 ? startIdx : 0);
        });
        bar.appendChild(btnFull);
      }

      const btnTab = document.createElement('a');
      btnTab.className = 'th-preview-btn';
      btnTab.href = previewUrl;
      btnTab.target = '_blank';
      btnTab.rel = 'noopener noreferrer';
      btnTab.innerHTML = `${ICON_NEW_TAB} Open in new tab`;
      bar.appendChild(btnTab);

      return bar;
    }

    function makeFileRow(icon, fileName) {
      const wrap = document.createElement('div');
      wrap.className = 'th-preview-file-wrap';
      wrap.innerHTML = icon;
      const name = document.createElement('span');
      name.className = 'th-preview-file-name';
      name.textContent = fileName;
      wrap.appendChild(name);
      return wrap;
    }

    let currentHref = null;
    let currentAnchor = null;
    let hideTimer = null;
    // Счётчик поколений: если мышь ушла на другую ссылку, пока грузилась картинка,
    // её onload не должен подставить чужое изображение в попап.
    let loadGeneration = 0;

    function positionPopup() {
      if (!currentAnchor) return;
      const rect = currentAnchor.getBoundingClientRect();
      const popW = popup.offsetWidth || CFG.maxWidth;
      const popH = popup.offsetHeight || 300;

      // Пробуем справа от ссылки, если не влезает — слева
      let left = rect.right + 12;
      if (left + popW > window.innerWidth - 12) left = rect.left - popW - 12;

      const pos = clampToViewport(left, rect.top, popW, popH, 12);
      popup.style.left = pos.left + 'px';
      popup.style.top = pos.top + 'px';
    }

    function buildPopup(anchor) {
      popup.innerHTML = '';
      const { previewUrl, filePath } = resolveFileUrl(anchor);

      if (isImage(filePath)) {
        popup.appendChild(makeActions(anchor, previewUrl, true));

        const loading = document.createElement('div');
        loading.className = 'th-preview-loading';
        loading.textContent = 'Loading...';
        popup.appendChild(loading);

        const myGeneration = ++loadGeneration;
        const img = new Image();
        img.onload = () => {
          if (myGeneration !== loadGeneration) return;
          loading.remove();
          popup.appendChild(img);
          positionPopup();
        };
        img.onerror = () => {
          if (myGeneration !== loadGeneration) return;
          loading.textContent = 'Не удалось загрузить файл';
        };
        img.src = previewUrl;

      } else if (isPdf(filePath)) {
        popup.appendChild(makeActions(anchor, previewUrl, false));
        popup.appendChild(makeFileRow(ICON_PDF, getFileName(filePath)));

      } else if (isVideo(filePath)) {
        popup.appendChild(makeActions(anchor, previewUrl, false));
        popup.appendChild(makeFileRow(ICON_VIDEO, getFileName(filePath)));
      }
    }

    function showPopup(anchor) {
      const href = previewHref(anchor);
      if (!href) return;
      const { filePath } = resolveFileUrl(anchor);
      if (!isPreviewable(filePath)) return;

      clearTimeout(hideTimer);
      currentAnchor = anchor;

      if (href !== currentHref) {
        currentHref = href;
        buildPopup(anchor);
        positionPopup();
      }

      popup.classList.add('visible');
    }

    function hidePopup() {
      hideTimer = setTimeout(() => {
        popup.classList.remove('visible');
        loadGeneration++;
        currentHref = null;
        currentAnchor = null;
        setTimeout(() => {
          if (!popup.classList.contains('visible')) popup.innerHTML = '';
        }, 150);
      }, CFG.hideDelay);
    }

    // Пока мышь на самом попапе — не прячем, иначе до кнопок не дойти
    popup.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    popup.addEventListener('mouseleave', hidePopup);

    const PREVIEW_TARGET = 'td a, [data-th-preview-href]';

    document.addEventListener('mouseover', e => {
      const anchor = e.target instanceof Element ? e.target.closest(PREVIEW_TARGET) : null;
      if (anchor) showPopup(anchor);
    });

    document.addEventListener('mouseout', e => {
      const anchor = e.target instanceof Element ? e.target.closest(PREVIEW_TARGET) : null;
      if (anchor) hidePopup();
    });

    log('Превью вложений включено');
  }

  // ==================================================================
  // 2. ТУЛТИП «ПРЕДЫДУЩИЙ СТАТУС», «СТАТУС ВЫСТАВИЛ» И «В РАБОТЕ У»
  // ==================================================================

  function initPrevStatus() {
    const CFG = CONFIG.prevStatus;
    const TRIGGERS = new Set(CFG.triggers.map(s => s.trim().toLowerCase()));
    const IN_WORK = new Set((CFG.inWorkTriggers || []).map(s => s.trim().toLowerCase()));

    addStyle('th-helper-prevstatus-style', `
      #th-prevstatus-tt {
        position: fixed;
        z-index: 100000;
        max-width: 260px;
        background: ${T.bg};
        border: .5px solid ${T.border};
        border-radius: 8px;
        padding: 8px 11px;
        font-size: 11px;
        line-height: 1.5;
        color: ${T.text};
        box-shadow: ${T.shadow};
        opacity: 0;
        pointer-events: none;
        transition: opacity .12s;
      }
      #th-prevstatus-tt.show { opacity: 1; }
      #th-prevstatus-tt .th-pst-label {
        font-size: 9.5px;
        text-transform: uppercase;
        letter-spacing: .05em;
        color: ${T.textDim};
        margin-bottom: 3px;
      }
      #th-prevstatus-tt .th-pst-value {
        font-weight: 600;
        color: ${T.textStrong};
      }
      #th-prevstatus-tt .th-pst-divider {
        border: none;
        border-top: .5px solid ${T.border};
        margin: 6px 0;
      }
      #th-prevstatus-tt .th-pst-name {
        color: ${T.text};
        margin-top: 2px;
      }
      #th-prevstatus-tt .th-pst-dept {
        color: ${T.textDim};
        font-size: 10.5px;
      }
      #th-prevstatus-tt .th-pst-dim {
        color: ${T.textDim};
        font-style: italic;
        margin-top: 2px;
      }
    `);

    const tt = document.createElement('div');
    tt.id = 'th-prevstatus-tt';
    document.body.appendChild(tt);

    // ticketId -> { at, promise: Promise<записи истории | null> }.
    // Запись живёт CFG.cacheTtl — см. комментарий в CONFIG.
    const cache = new Map();

    const LABELS = { prev: 'Предыдущий статус', setBy: 'Статус выставил', inWork: 'В работе у', beforeWork: 'Статус до In progress' };

    // Имя и отдел по логину — из справочника админов (общий загрузчик
    // loadAdminDirectory, см. раздел 6). Тумблер «Справочник админов»
    // отвечает за обращения к Confluence в обоих местах: выключен — в этой
    // подсказке остаётся только логин.
    const withNames = isFeatureEnabled('adminDirectory');

    function escapeHtml(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function section(label, valueHtml) {
      return `<div class="th-pst-label">${label}</div>` +
        `<div class="th-pst-value">${valueHtml}</div>`;
    }

    // person: 'off' | 'loading' | 'none' | 'error' | { name, department }
    function personHtml(person) {
      if (!person || person === 'off') return '';
      if (person === 'loading') return '<div class="th-pst-dim">Загрузка имени…</div>';
      if (person === 'none') return '<div class="th-pst-dim">Нет в справочнике</div>';
      if (person === 'error') return '<div class="th-pst-dim">Справочник недоступен</div>';
      return `<div class="th-pst-name">${escapeHtml(person.name || '—')}</div>` +
        (person.department ? `<div class="th-pst-dept">${escapeHtml(person.department)}</div>` : '');
    }

    // state: { mode, loading } | { mode, notFound } | { mode, prev, login, person }
    function render(state) {
      if (state.loading || state.notFound) {
        tt.innerHTML = section(LABELS[state.mode], state.loading ? 'Загрузка…' : 'Не найдено');
        return;
      }
      const who = section(state.mode === 'prev' ? LABELS.setBy : LABELS.inWork, escapeHtml(state.login)) +
        personHtml(state.person);
      const prevLabel = state.mode === 'prev' ? LABELS.prev : LABELS.beforeWork;
      tt.innerHTML = section(prevLabel, state.prev === null ? 'Не найдено' : escapeHtml(state.prev)) +
        '<hr class="th-pst-divider">' + who;
    }

    // История идёт от новых к старым. Самая свежая запись о закрытии и
    // идущие сразу за ней записи с ТЕМ ЖЕ статусом — одна серия (тикет
    // сохраняли повторно, не меняя статуса). Запись сразу после серии —
    // статус до закрытия, и её автор — «Статус выставил»: сама запись
    // о закрытии ставится автоматически (Changed by user: Yes), Admin
    // username в ней пустой, а решение по тикету принял тот, кто выставил
    // предыдущий статус.
    function pickClosed(list) {
      const statusOf = r => (r.nameExternalStatus || '').trim().toLowerCase();
      const top = list.findIndex(r => TRIGGERS.has(statusOf(r)));
      if (top === -1) return null;
      let end = top;
      while (end + 1 < list.length && statusOf(list[end + 1]) === statusOf(list[top])) end++;
      const before = list[end + 1];
      return {
        prev: before ? (before.nameExternalStatus || '—') : null,
        login: before ? String(before.adminProcessedLogin || '').trim() : '',
      };
    }

    // Кто в работе — Admin username из самой свежей записи (верхняя
    // строка в окне «История тикета», колонка с ключом adminProcessedLogin).
    // Статус до In progress — первая запись после серии «в работе».
    // In progress и In progress (M) считаются одной серией: повторные
    // сохранения и передача тикета другому админу статус «до» не меняют.
    function pickInWork(list) {
      const latest = list[0];
      if (!latest) return null;
      const inWork = r => IN_WORK.has((r.nameExternalStatus || '').trim().toLowerCase());
      const top = list.findIndex(inWork);
      const before = top === -1 ? null : list.slice(top).find(r => !inWork(r));
      return {
        prev: before ? (before.nameExternalStatus || '—') : null,
        login: String(latest.adminProcessedLogin || '').trim(),
      };
    }

    function fetchHistory(ticketId) {
      const hit = cache.get(ticketId);
      if (hit && Date.now() - hit.at < CFG.cacheTtl) return hit.promise;

      const p = fetch(CFG.historyUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json, text/plain, */*',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'same-origin',
        body: JSON.stringify({ ticketId: Number(ticketId), is_iframe: 1 }),
      })
        .then(r => r.json())
        .then(json => (Array.isArray(json && json.data) ? json.data : []))
        .catch(err => {
          log('Не удалось получить историю тикета', ticketId, err);
          return null;
        });

      cache.set(ticketId, { at: Date.now(), promise: p });
      return p;
    }

    // Индексы колонок в конкретной таблице
    function getColumnIndexes(table) {
      const headers = Array.from(table.querySelectorAll('thead th'));
      return {
        status: headers.findIndex(h => h.innerText.trim().toLowerCase() === 'external status'),
        ticket: headers.findIndex(h => h.innerText.trim().toLowerCase().includes('ticket id')),
      };
    }

    let hideTimer = null;
    let currentTicket = null;
    // Последняя позиция курсора — подсказка дорисовывается асинхронно
    // (история, потом справочник) и меняет размер
    let lastX = 0;
    let lastY = 0;

    document.addEventListener('mouseover', e => {
      const td = e.target instanceof Element ? e.target.closest('td') : null;
      if (!td) return;

      const table = td.closest('table');
      const row = td.closest('tr');
      if (!table || !row) return;

      const cols = getColumnIndexes(table);
      if (cols.status === -1 || cols.ticket === -1) return;
      if (td.cellIndex !== cols.status) return;

      const statusText = ((td.querySelector('span') || {}).innerText || td.innerText || '').trim().toLowerCase();
      const mode = TRIGGERS.has(statusText) ? 'prev' : IN_WORK.has(statusText) ? 'inWork' : null;
      if (!mode) return;

      const ticketCell = row.querySelectorAll('td')[cols.ticket];
      if (!ticketCell) return;
      const ticketId = ((ticketCell.querySelector('span') || {}).innerText || ticketCell.innerText || '').trim();
      if (!ticketId) return;

      clearTimeout(hideTimer);
      currentTicket = ticketId;
      lastX = e.clientX;
      lastY = e.clientY;

      render({ mode, loading: true });
      tt.classList.add('show');
      placeNearCursor(tt, lastX, lastY);

      fetchHistory(ticketId).then(list => {
        // Пока грузилось, мышь могла уйти на другой тикет
        if (currentTicket !== ticketId) return;
        const picked = list && (mode === 'prev' ? pickClosed(list) : pickInWork(list));
        if (!picked) {
          render({ mode, notFound: true });
          placeNearCursor(tt, lastX, lastY);
          return;
        }
        const login = picked.login;
        const state = {
          mode,
          prev: picked.prev,
          login: login || 'Не указан',
          person: login && withNames ? 'loading' : 'off',
        };
        render(state);
        placeNearCursor(tt, lastX, lastY);
        if (state.person !== 'loading') return;

        // Справочник грузится один раз на страницу; пока он едет, логин
        // уже виден, имя дорисуется следом
        loadAdminDirectory()
          .then(map => { state.person = map.get(login) || 'none'; }, () => { state.person = 'error'; })
          .then(() => {
            if (currentTicket !== ticketId) return;
            render(state);
            placeNearCursor(tt, lastX, lastY);
          });
      });
    });

    document.addEventListener('mousemove', e => {
      lastX = e.clientX;
      lastY = e.clientY;
      if (tt.classList.contains('show')) placeNearCursor(tt, e.clientX, e.clientY);
    });

    document.addEventListener('mouseout', e => {
      const td = e.target instanceof Element ? e.target.closest('td') : null;
      if (!td) return;
      hideTimer = setTimeout(() => {
        tt.classList.remove('show');
        currentTicket = null;
      }, CFG.hideDelay);
    });

    log('Тултип «Предыдущий статус» включён для статусов:', CFG.triggers.join(', '),
      '| «В работе у» —', (CFG.inWorkTriggers || []).join(', '),
      '| имена из справочника:', withNames ? 'да' : 'нет (справочник выключен)');
  }

  // ==================================================================
  // 3. ПОИСК ЛИМИТОВ В CONFLUENCE
  // ==================================================================

  function initLimitsFinder() {
    const CFG = CONFIG.limitsFinder;

    addStyle('th-helper-limits-style', `
      #th-lim-popup {
        position: fixed;
        z-index: 999999;
        display: none;
        flex-direction: column;
        background: ${T.bg};
        border: 1px solid ${T.border};
        border-radius: 10px;
        box-shadow: ${T.shadow};
        font-family: "Open Sans", Tahoma, Arial, sans-serif;
        font-size: 12px;
        color: ${T.text};
        width: ${CFG.width}px;
        max-height: calc(100vh - 32px);
        overflow: visible;
        clip-path: inset(0 round 10px);
        animation: th-lim-appear .16s cubic-bezier(0.34, 1.4, 0.64, 1) both;
        transform-origin: top center;
      }
      @keyframes th-lim-appear {
        from { opacity: 0; transform: scale(0.88) translateY(-4px); }
        to   { opacity: 1; transform: scale(1) translateY(0); }
      }
      #th-lim-popup.th-lim-hiding { animation: th-lim-vanish .1s ease both; }
      @keyframes th-lim-vanish {
        to { opacity: 0; transform: scale(0.94) translateY(-3px); }
      }

      #th-lim-header {
        display: flex;
        align-items: center;
        gap: 7px;
        padding: 9px 12px 8px;
        background: linear-gradient(135deg, ${ACCENT} 0%, ${ACCENT_HOVER} 100%);
        flex-shrink: 0;
      }
      #th-lim-header-icon {
        width: 22px; height: 22px;
        border-radius: 5px;
        background: rgba(255,255,255,0.2);
        color: #fff;
        display: flex; align-items: center; justify-content: center;
        flex-shrink: 0;
      }
      #th-lim-header-icon svg { width: 12px; height: 12px; }
      #th-lim-header-text { flex: 1; min-width: 0; }
      #th-lim-label {
        font-size: 9px; font-weight: 700;
        letter-spacing: .08em; text-transform: uppercase;
        color: rgba(255,255,255,0.8);
        margin-bottom: 1px;
      }
      #th-lim-query {
        font-size: 11.5px; font-weight: 600; color: #fff;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      #th-lim-open {
        color: rgba(255,255,255,0.7);
        text-decoration: none;
        flex-shrink: 0;
        display: flex; align-items: center;
        transition: color .1s;
      }
      #th-lim-open:hover { color: #fff; }
      #th-lim-open svg { width: 13px; height: 13px; }

      #th-lim-state {
        display: none;
        align-items: center;
        gap: 8px;
        padding: 14px;
        font-size: 11.5px;
        color: ${T.textDim};
      }
      #th-lim-state.loading { color: ${ACCENT}; }
      #th-lim-state svg { width: 15px; height: 15px; flex-shrink: 0; }

      #th-lim-nav {
        display: none;
        align-items: center;
        gap: 6px;
        padding: 6px 10px;
        background: ${T.panel};
        border-bottom: 1px solid ${T.border};
        flex-shrink: 0;
      }
      #th-lim-counter { flex: 1; font-size: 11px; font-weight: 600; color: ${T.textDim}; }
      #th-lim-counter b { color: ${T.text}; }
      .th-lim-nav-btn {
        width: 24px; height: 24px;
        border-radius: 5px;
        border: 1px solid ${T.border};
        background: ${T.bg};
        color: ${T.text};
        cursor: pointer;
        display: flex; align-items: center; justify-content: center;
        padding: 0;
        transition: background .1s, border-color .1s;
      }
      .th-lim-nav-btn:hover { background: ${T.panel}; }
      .th-lim-nav-btn svg { width: 11px; height: 11px; }

      #th-lim-heading {
        display: none;
        align-items: center;
        gap: 6px;
        padding: 7px 12px 6px;
        background: rgba(42,191,207,0.07);
        border-bottom: 1px solid rgba(42,191,207,0.15);
        font-size: 11px;
        font-weight: 700;
        color: ${ACCENT_HOVER};
        line-height: 1.3;
      }
      #th-lim-heading svg { width: 11px; height: 11px; flex-shrink: 0; opacity: .7; }

      #th-lim-result {
        display: none;
        flex-direction: column;
        overflow-y: auto;
        overscroll-behavior: contain;
        min-height: 0;
        flex: 1 1 auto;
      }
      #th-lim-result::-webkit-scrollbar { width: 4px; }
      #th-lim-result::-webkit-scrollbar-track { background: transparent; }
      #th-lim-result::-webkit-scrollbar-thumb { background: ${T.border}; border-radius: 4px; }
      .th-lim-row { display: flex; border-bottom: 1px solid ${T.border}; }
      .th-lim-row:last-child { border-bottom: none; }
      .th-lim-col-label {
        width: 110px;
        flex-shrink: 0;
        padding: 7px 10px;
        background: ${T.panel};
        border-right: 1px solid ${T.border};
        font-size: 10px;
        font-weight: 700;
        color: ${T.textDim};
        text-transform: uppercase;
        letter-spacing: .05em;
        line-height: 1.3;
        word-break: break-word;
        display: flex;
        align-items: flex-start;
      }
      .th-lim-col-value {
        flex: 1;
        padding: 7px 10px;
        font-size: 11.5px;
        color: ${T.text};
        line-height: 1.45;
        word-break: break-word;
        min-width: 0;
      }
      .th-lim-hl {
        background: #fde047;
        color: #1c1917;
        border-radius: 2px;
        padding: 0 1px;
        font-weight: 700;
      }
      /* Зачёркнутые строки таблицы означают отменённый лимит */
      .th-lim-row.striked .th-lim-col-value {
        color: ${T.textDim};
        text-decoration: line-through;
      }
      .th-lim-row.striked .th-lim-col-label { opacity: .6; }

      #th-lim-arrow {
        position: fixed;
        z-index: 999998;
        display: none;
        pointer-events: none;
        width: 12px; height: 7px;
      }
    `);

    const popup = document.createElement('div');
    popup.id = 'th-lim-popup';
    popup.innerHTML = `
      <div id="th-lim-header">
        <div id="th-lim-header-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
               stroke-linecap="round" stroke-linejoin="round">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
        </div>
        <div id="th-lim-header-text">
          <div id="th-lim-label">Лимиты</div>
          <div id="th-lim-query">…</div>
        </div>
        <a id="th-lim-open" target="_blank" rel="noopener" title="Открыть страницу Confluence">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
               stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
            <polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
          </svg>
        </a>
      </div>

      <div id="th-lim-state">
        <svg id="th-lim-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></svg>
        <span id="th-lim-state-text"></span>
      </div>

      <div id="th-lim-nav">
        <span id="th-lim-counter"></span>
        <button class="th-lim-nav-btn" id="th-lim-prev" title="Предыдущий (стрелка влево)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
               stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        <button class="th-lim-nav-btn" id="th-lim-next" title="Следующий (стрелка вправо)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
               stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>

      <div id="th-lim-heading">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
             stroke-linecap="round" stroke-linejoin="round">
          <line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/>
          <line x1="3" y1="18" x2="18" y2="18"/>
        </svg>
        <span id="th-lim-heading-text"></span>
      </div>
      <div id="th-lim-result"></div>
    `;
    document.body.appendChild(popup);
    popup.querySelector('#th-lim-open').href = CFG.pageUrl;

    const arrow = document.createElement('div');
    arrow.id = 'th-lim-arrow';
    arrow.innerHTML = `<svg width="12" height="7" viewBox="0 0 12 7">
      <path id="th-lim-arrow-path" d="M6 0L12 7H0Z" fill="${T.bg}"/></svg>`;
    document.body.appendChild(arrow);

    const stateEl = popup.querySelector('#th-lim-state');
    const stateIcon = popup.querySelector('#th-lim-state-icon');
    const stateText = popup.querySelector('#th-lim-state-text');
    const navEl = popup.querySelector('#th-lim-nav');
    const counterEl = popup.querySelector('#th-lim-counter');
    const headingEl = popup.querySelector('#th-lim-heading');
    const headingText = popup.querySelector('#th-lim-heading-text');
    const resultEl = popup.querySelector('#th-lim-result');
    const queryEl = popup.querySelector('#th-lim-query');

    let results = [];
    let curIdx = 0;
    let currentText = '';
    let hideTimer = null;

    // ── Загрузка страницы Confluence ─────────────────────────────────

    // Страница на другом домене, поэтому обычный fetch её не возьмёт:
    // нужен GM_xmlhttpRequest вместе с @connect в шапке. Запасной путь
    // через fetch оставлен для отладки вне Tampermonkey.
    function requestPage(url) {
      return new Promise((resolve, reject) => {
        if (typeof GM_xmlhttpRequest === 'function') {
          GM_xmlhttpRequest({
            method: 'GET',
            url: url,
            timeout: CFG.timeout,
            onload: r => resolve(r.responseText),
            onerror: () => reject(new Error('network')),
            ontimeout: () => reject(new Error('timeout')),
          });
          return;
        }
        fetch(url, { credentials: 'include' })
          .then(r => r.text())
          .then(resolve, reject);
      });
    }

    // Один запрос на всю сессию. Параллельные вызовы получают тот же
    // промис, а после ошибки кэш сбрасывается, чтобы можно было повторить.
    let pagePromise = null;
    function loadPage() {
      if (!pagePromise) {
        pagePromise = requestPage(CFG.pageUrl)
          .then(html => new DOMParser().parseFromString(html, 'text/html'))
          .catch(err => { pagePromise = null; throw err; });
      }
      return pagePromise;
    }

    // ── Разбор страницы ──────────────────────────────────────────────

    // Ближайший заголовок выше таблицы: он говорит, к какому разделу
    // лимитов относится найденная строка
    function findHeadingBefore(table, doc) {
      const headings = Array.from(doc.querySelectorAll('h1, h2, h3, h4'));
      let best = null;
      for (const h of headings) {
        if (h.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING) best = h;
      }
      if (!best) return null;
      const clone = best.cloneNode(true);
      clone.querySelectorAll('.copy-heading-link-container, button, .aui-icon, [aria-label]')
        .forEach(n => n.remove());
      return clone.textContent.trim().replace(/\s+/g, ' ');
    }

    function searchTables(doc, query) {
      const q = query.trim().toLowerCase();
      const found = [];

      doc.querySelectorAll('table').forEach(table => {
        const headers = [];
        const theadCells = table.querySelectorAll('thead td, thead th');
        if (theadCells.length) {
          theadCells.forEach(th => headers.push(th.textContent.trim()));
        } else {
          const firstRow = table.querySelector('tr');
          if (firstRow) {
            firstRow.querySelectorAll('td, th').forEach(c => headers.push(c.textContent.trim()));
          }
        }

        const heading = findHeadingBefore(table, doc);

        table.querySelectorAll('tbody tr').forEach(row => {
          const cells = row.querySelectorAll('td');
          if (!cells.length) return;
          // Совпадение ищем только в первом столбце: там имя субагента
          if (!cells[0].textContent.trim().toLowerCase().includes(q)) return;

          const cellData = [];
          cells.forEach((td, i) => {
            cellData.push({ label: headers[i] || `Столбец ${i + 1}`, html: td.innerHTML });
          });

          found.push({
            cells: cellData,
            striked: !!cells[0].querySelector('s'),
            raw: cells[0].textContent.trim(),
            heading: heading,
          });
        });
      });

      return found;
    }

    // ── Отрисовка ────────────────────────────────────────────────────

    function escHtml(s) {
      return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function escRx(s) {
      return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function highlight(text, query) {
      const q = query.trim();
      if (!q) return escHtml(text);
      return escHtml(text).replace(new RegExp(escRx(q), 'gi'), m => `<span class="th-lim-hl">${m}</span>`);
    }

    // Из разметки Confluence оставляем читаемый текст с переносами
    function cleanHtml(html) {
      const div = document.createElement('div');
      div.innerHTML = html;
      div.querySelectorAll('.tj-source, .tj-hidden').forEach(el => el.remove());
      div.querySelectorAll('p').forEach(p => p.insertAdjacentText('afterend', '\n'));
      div.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
      return div.textContent.trim().replace(/\n{3,}/g, '\n\n');
    }

    function renderResult(idx) {
      const res = results[idx];
      resultEl.innerHTML = '';

      if (res.heading) {
        headingText.textContent = res.heading;
        headingEl.style.display = 'flex';
      } else {
        headingEl.style.display = 'none';
      }

      res.cells.forEach((cell, i) => {
        const text = i === 0 ? res.raw : cleanHtml(cell.html);
        if (!text.trim()) return;

        const row = document.createElement('div');
        row.className = 'th-lim-row' + (res.striked ? ' striked' : '');

        const label = document.createElement('div');
        label.className = 'th-lim-col-label';
        label.textContent = cell.label;

        const value = document.createElement('div');
        value.className = 'th-lim-col-value';
        if (i === 0) {
          value.innerHTML = highlight(text, currentText);
        } else {
          value.style.whiteSpace = 'pre-line';
          value.textContent = text;
        }

        row.appendChild(label);
        row.appendChild(value);
        resultEl.appendChild(row);
      });

      resultEl.style.display = 'flex';
      requestAnimationFrame(() => { resultEl.scrollTop = 0; });
    }

    function renderNav() {
      if (results.length > 1) {
        navEl.style.display = 'flex';
        counterEl.innerHTML = `<b>${curIdx + 1}</b> из <b>${results.length}</b>`;
      } else {
        navEl.style.display = 'none';
      }
    }

    function showState(kind, text, iconMarkup) {
      stateEl.className = kind;
      stateEl.style.display = 'flex';
      stateIcon.innerHTML = iconMarkup;
      stateText.textContent = text;
      resultEl.style.display = 'none';
      navEl.style.display = 'none';
      headingEl.style.display = 'none';
    }

    const ICON_SPINNER = '<circle cx="12" cy="12" r="9" stroke-dasharray="28 57" stroke-linecap="round">'
      + '<animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12"'
      + ' dur="0.9s" repeatCount="indefinite"/></circle>';
    const ICON_EMPTY = '<circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/>'
      + '<line x1="12" y1="16" x2="12.01" y2="16"/>';
    const ICON_ERROR = '<circle cx="12" cy="12" r="9"/><line x1="15" y1="9" x2="9" y2="15"/>'
      + '<line x1="9" y1="9" x2="15" y2="15"/>';

    async function runSearch(query) {
      currentText = query.trim();
      queryEl.textContent = currentText.length > 36 ? currentText.slice(0, 36) + '…' : currentText;

      showState('loading', 'Загружаю страницу…', ICON_SPINNER);

      try {
        const doc = await loadPage();
        results = searchTables(doc, currentText);
        curIdx = 0;

        if (!results.length) {
          showState('empty', `«${currentText}» не найдено на странице`, ICON_EMPTY);
          return;
        }

        stateEl.style.display = 'none';
        renderResult(curIdx);
        renderNav();
      } catch (e) {
        log('Не удалось загрузить страницу Confluence', e);
        showState('empty', 'Ошибка загрузки страницы Confluence', ICON_ERROR);
      }
    }

    // ── Позиционирование ─────────────────────────────────────────────

    function place(rect) {
      popup.style.display = 'flex';
      popup.classList.remove('th-lim-hiding');

      const gap = 10;
      const margin = 8;
      const maxH = window.innerHeight - margin * 2;
      popup.style.maxHeight = maxH + 'px';

      const pw = popup.offsetWidth || CFG.width;
      const ph = Math.min(popup.offsetHeight || 80, maxH);

      let left = rect.left + rect.width / 2 - pw / 2;
      if (left + pw > window.innerWidth - margin) left = window.innerWidth - pw - margin;
      if (left < margin) left = margin;

      // Сначала пробуем над выделением, потом под ним, иначе прижимаем к верху
      let top = rect.top - ph - gap;
      let below = false;
      if (top < margin) {
        const topIfBelow = rect.bottom + gap;
        if (topIfBelow + ph <= window.innerHeight - margin) {
          top = topIfBelow;
          below = true;
        } else {
          top = margin;
        }
      }

      popup.style.left = left + 'px';
      popup.style.top = top + 'px';

      const ax = Math.min(Math.max(rect.left + rect.width / 2 - 6, left + 12), left + pw - 18);
      const path = document.getElementById('th-lim-arrow-path');
      if (path) path.setAttribute('fill', below ? ACCENT : T.bg);
      arrow.style.left = ax + 'px';
      arrow.style.top = (below ? top - 7 : top + ph) + 'px';
      arrow.querySelector('svg').style.transform = below ? 'rotate(0deg)' : 'rotate(180deg)';
      arrow.style.display = 'block';
    }

    function show(text, rect) {
      clearTimeout(hideTimer);
      place(rect);
      // После загрузки высота меняется, поэтому позицию считаем ещё раз
      runSearch(text).then(() => place(rect));
    }

    function hide() {
      clearTimeout(hideTimer);
      if (popup.style.display === 'none') return;
      popup.classList.add('th-lim-hiding');
      arrow.style.display = 'none';
      hideTimer = setTimeout(() => {
        popup.style.display = 'none';
        popup.classList.remove('th-lim-hiding');
        resultEl.style.display = 'none';
        navEl.style.display = 'none';
        stateEl.style.display = 'none';
        headingEl.style.display = 'none';
        results = [];
        curIdx = 0;
      }, 110);
    }

    // ── Определение нужной колонки ───────────────────────────────────

    function cellInTargetColumn(node) {
      const td = node && node.closest ? node.closest('td') : null;
      if (!td) return null;
      const tr = td.closest('tr');
      const table = td.closest('table');
      if (!tr || !table) return null;
      const headers = table.querySelectorAll('thead th');
      const idx = Array.from(tr.children).indexOf(td);
      for (let i = 0; i < headers.length; i++) {
        if (headers[i].textContent.trim().toLowerCase().includes(CFG.column)) {
          return i === idx ? td : null;
        }
      }
      return null;
    }

    function elementOf(node) {
      if (!node) return null;
      return node.nodeType === 3 ? node.parentElement : node;
    }

    // ── События ──────────────────────────────────────────────────────

    document.getElementById('th-lim-prev').addEventListener('click', () => {
      curIdx = (curIdx - 1 + results.length) % results.length;
      renderResult(curIdx);
      renderNav();
    });
    document.getElementById('th-lim-next').addEventListener('click', () => {
      curIdx = (curIdx + 1) % results.length;
      renderResult(curIdx);
      renderNav();
    });

    document.addEventListener('mouseup', e => {
      if (popup.contains(e.target)) return;
      // Выделение появляется не мгновенно после отпускания кнопки
      setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed) { hide(); return; }
        const text = sel.toString().trim();
        if (!text) { hide(); return; }
        const a = elementOf(sel.anchorNode);
        const f = elementOf(sel.focusNode);
        if (!cellInTargetColumn(a) && !cellInTargetColumn(f)) { hide(); return; }
        show(text, sel.getRangeAt(0).getBoundingClientRect());
      }, 15);
    });

    document.addEventListener('mousedown', e => {
      if (popup.contains(e.target) || arrow.contains(e.target)) return;
      hide();
    });

    document.addEventListener('keydown', e => {
      if (popup.style.display === 'none') return;
      if (e.key === 'Escape') { hide(); return; }
      if (results.length > 1) {
        if (e.key === 'ArrowLeft') document.getElementById('th-lim-prev').click();
        if (e.key === 'ArrowRight') document.getElementById('th-lim-next').click();
      }
    });

    document.addEventListener('scroll', e => {
      if (popup.contains(e.target)) return;
      hide();
    }, { passive: true, capture: true });

    // Прогреваем кэш, пока оператор только наводит мышь на колонку
    document.addEventListener('mouseover', e => {
      const el = elementOf(e.target);
      if (cellInTargetColumn(el)) loadPage().catch(() => {});
    }, { passive: true });

    log('Поиск лимитов включён, страница:', CFG.pageUrl);
  }

  // ==================================================================
  // 4. АВТОПОДСТАНОВКА ДИАПАЗОНА ДАТ
  // ==================================================================

  function initAutoDateRange() {
    const CFG = CONFIG.autoDateRange;

    function pad(n) { return String(n).padStart(2, '0'); }

    function fmt(d) {
      return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    // «Примерно год назад → сегодня». Дата «от» — точка «год назад» плюс
    // случайный сдвиг вперёд из CFG.shiftDays; новый сдвиг на каждое
    // нажатие Apply. Минимальный сдвиг в 1 день заодно гарантирует, что
    // диапазон не выйдет за годовое окно.
    function getDateRange() {
      const now = new Date();

      const end = new Date(now);
      end.setHours(CFG.endTime[0], CFG.endTime[1], 0, 0);

      const [minShift, maxShift] = CFG.shiftDays;
      const shift = minShift + Math.floor(Math.random() * (maxShift - minShift + 1));

      const start = new Date(now);
      start.setFullYear(start.getFullYear() - CFG.yearsBack);
      start.setDate(start.getDate() + shift);
      start.setHours(CFG.startTime[0], CFG.startTime[1], 0, 0);

      return `${fmt(start)} ~ ${fmt(end)}`;
    }

    function findDateInput() {
      return document.querySelector('.mx-datepicker-range .mx-input')
        || document.querySelector('.mx-datepicker .mx-input')
        || document.querySelector('input.mx-input[name="date"]')
        || document.querySelector('input.mx-input');
    }

    // Значение ставим нативным сеттером — иначе Vue не заметит изменение
    function setDatepickerValue(input, value) {
      const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      nativeSetter.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function trySetDate() {
      const input = findDateInput();
      if (!input) return false;
      const value = getDateRange();
      setDatepickerValue(input, value);
      log('Диапазон дат подставлен:', value);
      return true;
    }

    function isSavedFiltersModal(modal) {
      if (modal.querySelector(CFG.savedFiltersMarker)) return true;
      const title = modal.querySelector('.title');
      return !!title && title.textContent.trim().toLowerCase() === CFG.savedFiltersTitle;
    }

    // Apply в окне «Saved filters» — и только там. Apply основного фильтра
    // страницы и Apply в окне тикета дату не трогают. Зелёная кнопка в этом
    // окне одна (рядом Delete и Cancel), поэтому подпись не сверяем —
    // на другом языке сайта она будет другой.
    function isSavedFiltersApply(el) {
      if (!el || !el.classList.contains('btn-success')) return false;
      const modal = el.closest('.modal_content');
      return !!modal && isSavedFiltersModal(modal);
    }

    document.addEventListener('click', e => {
      const btn = e.target instanceof Element ? e.target.closest('button') : null;
      if (!isSavedFiltersApply(btn)) return;

      log('Нажат Apply в «Saved filters» — ждём перерисовку фильтров');

      setTimeout(() => {
        if (trySetDate()) return;
        // Поле ещё не отрисовано — пробуем, пока не появится
        const interval = setInterval(() => {
          if (trySetDate()) clearInterval(interval);
        }, CFG.retryInterval);
        setTimeout(() => clearInterval(interval), CFG.retryTimeout);
      }, CFG.applyDelay);
    }, true);

    log('Автоподстановка дат включена');
  }

  // ==================================================================
  // 5. ПОДСТАНОВКА REDDY ID
  // ==================================================================

  // Хранилище Tampermonkey переживает обновления скрипта и общее для всех
  // трёх доменов. Откат на localStorage нужен только для отладки вне
  // расширения, где GM-функций нет.
  const store = {
    get(key, fallback) {
      if (typeof GM_getValue === 'function') return GM_getValue(key, fallback);
      const v = localStorage.getItem('th-helper:' + key);
      return v === null ? fallback : v;
    },
    set(key, value) {
      if (typeof GM_setValue === 'function') { GM_setValue(key, value); return; }
      localStorage.setItem('th-helper:' + key, value);
    },
  };

  // Буфер обмена — используется несколькими независимо переключаемыми
  // функциями (копирование данных тикета, копирование значения ячейки),
  // поэтому вынесено сюда, а не дублируется в каждой из них.
  function copyTextFallback(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (err) { /* браузер запретил — текст остаётся в поле */ }
    ta.remove();
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(() => copyTextFallback(text));
    }
    return Promise.resolve(copyTextFallback(text));
  }

  function initMessengerId() {
    const CFG = CONFIG.messengerId;

    // Reddy ID лежит в серверной разметке страницы на компоненте leftpanel.
    // К моменту запуска скрипта Vue уже заменил этот элемент собой,
    // поэтому из DOM атрибут не достать — забираем исходный HTML страницы.
    function fetchIdFromPage() {
      return fetch(location.href, { credentials: 'same-origin' })
        .then(r => r.text())
        .then(html => {
          const m = html.match(new RegExp(CFG.sourceAttr + '="([^"]*)"'));
          return m && m[1] ? m[1].trim() : null;
        })
        .catch(err => {
          log('Не удалось получить ID со страницы', err);
          return null;
        });
    }

    // Один раз найденный ID сохраняется, дальше берётся из хранилища
    // мгновенно и без запроса.
    let idPromise = null;
    function resolveId() {
      const saved = store.get(CFG.storageKey, '');
      if (saved) return Promise.resolve(saved);
      if (!idPromise) {
        idPromise = fetchIdFromPage().then(id => {
          if (id) {
            store.set(CFG.storageKey, id);
            log('Reddy ID определён со страницы:', id);
          } else {
            // Пустой профиль или другая разметка: пусть попробует снова,
            // а оператор при желании задаст ID через меню расширения
            idPromise = null;
            log('Reddy ID на странице не найден, задайте его через меню Tampermonkey');
          }
          return id;
        });
      }
      return idPromise;
    }

    // Пункт меню нужен на случай, когда в профиле Reddy не заполнен
    // или ID надо поменять руками (например, чтобы временно подставлять
    // чужой ID вместо своего).
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('Team Helper: мой Reddy ID', () => {
        const current = store.get(CFG.storageKey, '');
        const next = prompt(
          'Reddy ID для подстановки.\n'
          + 'Оставьте поле пустым, чтобы скрипт определил его со страницы заново.',
          current
        );
        if (next === null) return;
        store.set(CFG.storageKey, next.trim());
        idPromise = null;
        alert(next.trim()
          ? 'Reddy ID сохранён: ' + next.trim()
          : 'Reddy ID очищен, он будет определён со страницы автоматически.');
      });
    }

    // Прогреваем значение заранее, чтобы подстановка была мгновенной
    resolveId();

    // ── Подстановка в модалку SweetAlert2 ─────────────────────────────
    //
    // Поле не имеет id/name, поэтому ищем его по классу и плейсхолдеру —
    // это устойчиво к тому, какая именно кнопка открыла модалку.
    // Заполняем только если поле пустое: если оператор уже что-то ввёл
    // (например, чтобы отправить файл коллеге), скрипт это не трогает.
    // Флаг на самом элементе защищает от повторной обработки одного и
    // того же поля при последующих срабатываниях наблюдателя, а новая
    // модалка каждый раз создаёт новый DOM-элемент, так что для неё
    // подстановка сработает снова.
    function trySubstituteField(input) {
      if (input.dataset.thFilled) return;
      if (input.value.trim()) { input.dataset.thFilled = '1'; return; }
      resolveId().then(id => {
        if (!id) return;
        if (input.dataset.thFilled) return;
        if (!document.body.contains(input)) return; // модалку уже закрыли
        if (input.value.trim()) { input.dataset.thFilled = '1'; return; }
        const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        nativeSetter.call(input, id);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.dataset.thFilled = '1';
        log('Reddy ID подставлен в поле:', id);
      });
    }

    const fieldSelector = `input.swal2-input[placeholder="${CFG.fieldPlaceholder}"]`;
    new MutationObserver(() => {
      const input = document.querySelector(fieldSelector);
      if (input) trySubstituteField(input);
    }).observe(document.body, { childList: true, subtree: true });

    log('Подстановка Reddy ID включена');
  }

  // ==================================================================
  // 6. СПРАВОЧНИК АДМИНОВ
  // ==================================================================

  // ── Загрузка справочника — общая ──────────────────────────────────
  // Справочником пользуются две функции: подсказка в окне «История
  // тикета» (initAdminDirectory) и подсказка на статусе (initPrevStatus,
  // имя того, кто закрыл или у кого тикет в работе). Страница Confluence
  // грузится один раз на страницу сайта для обеих, дальше все наведения —
  // мгновенный поиск в уже загруженной карте.

  // Страница на другом домене — нужен GM_xmlhttpRequest вместе с @connect
  // в шапке. Тот же грант уже используется поиском лимитов, новый не
  // требуется. Запасной путь через fetch — для отладки вне Tampermonkey.
  function requestAdminDirectoryPage(url) {
    return new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest === 'function') {
        GM_xmlhttpRequest({
          method: 'GET',
          url: url,
          timeout: CONFIG.adminDirectory.timeout,
          onload: r => resolve(r.responseText),
          onerror: () => reject(new Error('network')),
          ontimeout: () => reject(new Error('timeout')),
        });
        return;
      }
      fetch(url, { credentials: 'include' })
        .then(r => r.text())
        .then(resolve, reject);
    });
  }

  // Ожидаемый формат страницы: одна таблица, три столбца в фиксированном
  // порядке — логин | имя | отдел. Столбцы читаются по позиции, а не
  // по названию заголовка, поэтому шапку таблицы можно оформить как угодно.
  function collectDirectoryTables(doc) {
    const tables = Array.from(doc.querySelectorAll('table'));
    // HTML-макрос Confluence вставляет вложенный HTML как
    // <iframe srcdoc="...">, а не как обычные узлы в DOM страницы —
    // в исходнике это просто экранированная строка-атрибут, её нужно
    // распарсить отдельным DOMParser'ом, чтобы добраться до таблицы.
    doc.querySelectorAll('iframe[srcdoc]').forEach(frame => {
      const srcdoc = frame.getAttribute('srcdoc');
      if (!srcdoc) return;
      const inner = new DOMParser().parseFromString(srcdoc, 'text/html');
      tables.push(...collectDirectoryTables(inner));
    });
    return tables;
  }

  function parseAdminDirectory(doc) {
    const map = new Map();
    // Страница Confluence не гарантированно содержит только одну таблицу
    // (макросы, панели свойств и т.п. могут добавить свои перед таблицей
    // с данными) — читаем все и сливаем в одну карту.
    collectDirectoryTables(doc).forEach(table => {
      table.querySelectorAll('tr').forEach(row => {
        const cells = row.querySelectorAll('td');
        if (cells.length < 3) return; // строка заголовка обычно из th, сюда не попадёт
        const login = cells[0].textContent.trim();
        if (!login) return;
        map.set(login, {
          name: cells[1].textContent.trim(),
          department: cells[2].textContent.trim(),
        });
      });
    });

    return map;
  }

  // Promise<Map<логин, { name, department }>>. При ошибке кэш сбрасывается —
  // следующее наведение попробует ещё раз.
  let adminDirPromise = null;
  function loadAdminDirectory() {
    if (!adminDirPromise) {
      adminDirPromise = requestAdminDirectoryPage(CONFIG.adminDirectory.pageUrl)
        .then(html => {
          const map = parseAdminDirectory(new DOMParser().parseFromString(html, 'text/html'));
          if (map.size === 0) {
            log('Справочник админов загружен, но не удалось разобрать ни одной строки — проверьте разметку страницы Confluence');
          }
          return map;
        })
        .catch(err => {
          adminDirPromise = null;
          log('Не удалось загрузить справочник админов', err);
          throw err;
        });
    }
    return adminDirPromise;
  }

  // Справочник для других скриптов отдела на этой странице: у Bulk Approve
  // @grant none, и сам он в Confluence на другом домене сходить не может.
  // «Состояние тикетов» в нём расшифровывает последнего pay_mena. Отдаём
  // строки таблицы как есть — [логин, имя, отдел]; загрузка та же, что у
  // подсказок, страница Confluence грузится один раз.
  if (typeof pageWindow.__thAdminDirectoryRows !== 'function') {
    pageWindow.__thAdminDirectoryRows = () =>
      loadAdminDirectory().then(map => Array.from(map, ([login, e]) => [login, e.name, e.department]));
  }

  function initAdminDirectory() {
    const CFG = CONFIG.adminDirectory;

    addStyle('th-helper-admindir-style', `
      #th-admin-tt {
        position: fixed;
        z-index: 100000;
        max-width: 260px;
        background: ${T.bg};
        border: .5px solid ${T.border};
        border-radius: 8px;
        padding: 8px 11px;
        font-size: 11px;
        line-height: 1.5;
        color: ${T.text};
        box-shadow: ${T.shadow};
        opacity: 0;
        pointer-events: none;
        transition: opacity .12s;
      }
      #th-admin-tt.show { opacity: 1; }
      #th-admin-tt .th-adm-label {
        font-size: 9.5px;
        text-transform: uppercase;
        letter-spacing: .05em;
        color: ${T.textDim};
        margin-bottom: 3px;
      }
      #th-admin-tt .th-adm-login {
        font-weight: 600;
        color: ${T.textStrong};
      }
      #th-admin-tt .th-adm-divider {
        border: none;
        border-top: .5px solid ${T.border};
        margin: 6px 0;
      }
      #th-admin-tt .th-adm-name {
        font-weight: 600;
        color: ${T.textStrong};
      }
      #th-admin-tt .th-adm-dept {
        color: ${T.textDim};
        margin-top: 2px;
        font-size: 10.5px;
      }
      #th-admin-tt .th-adm-missing,
      #th-admin-tt .th-adm-loading {
        color: ${T.textDim};
        font-style: italic;
      }
    `);

    const tt = document.createElement('div');
    tt.id = 'th-admin-tt';
    document.body.appendChild(tt);

    function escapeHtml(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function render(login, state, entry) {
      const header = `<div class="th-adm-label">Admin username</div>`
        + `<div class="th-adm-login">${escapeHtml(login)}</div>`
        + `<hr class="th-adm-divider">`;
      if (state === 'loading') { tt.innerHTML = header + `<span class="th-adm-loading">Загрузка…</span>`; return; }
      if (state === 'error')   { tt.innerHTML = header + `<span class="th-adm-missing">Ошибка загрузки справочника</span>`; return; }
      if (state === 'none')    { tt.innerHTML = header + `<span class="th-adm-missing">Не найден в справочнике</span>`; return; }
      tt.innerHTML = header
        + `<div class="th-adm-name">${escapeHtml(entry.name)}</div>`
        + (entry.department ? `<div class="th-adm-dept">${escapeHtml(entry.department)}</div>` : '');
    }

    // Таблица в окне «История тикета» не оборачивает шапку в <thead> —
    // строка заголовка это <tr class="table-head">, поэтому ищем и там,
    // и в <thead> на случай, если колонка встретится в таблице другого типа.
    function getAdminColIndex(table) {
      const headers = Array.from(table.querySelectorAll('tr.table-head th, thead th'));
      return headers.findIndex(h => h.textContent.trim().toLowerCase() === CFG.column);
    }

    let hideTimer = null;
    let currentLogin = null;

    document.addEventListener('mouseover', e => {
      const td = e.target instanceof Element ? e.target.closest('td') : null;
      if (!td) return;

      const table = td.closest('table');
      if (!table) return;

      const colIdx = getAdminColIndex(table);
      if (colIdx === -1 || td.cellIndex !== colIdx) return;

      const login = td.textContent.trim();
      if (!login) return;

      clearTimeout(hideTimer);
      currentLogin = login;

      render(login, 'loading');
      tt.classList.add('show');
      placeNearCursor(tt, e.clientX, e.clientY);

      loadAdminDirectory().then(map => {
        // Пока грузилось, мышь могла уйти на другой логин
        if (currentLogin !== login) return;
        const entry = map.get(login);
        render(login, entry ? 'found' : 'none', entry);
        placeNearCursor(tt, e.clientX, e.clientY);
      }).catch(() => {
        if (currentLogin !== login) return;
        render(login, 'error');
        placeNearCursor(tt, e.clientX, e.clientY);
      });
    });

    document.addEventListener('mousemove', e => {
      if (tt.classList.contains('show')) placeNearCursor(tt, e.clientX, e.clientY);
    });

    document.addEventListener('mouseout', e => {
      const td = e.target instanceof Element ? e.target.closest('td') : null;
      if (!td) return;
      hideTimer = setTimeout(() => {
        tt.classList.remove('show');
        currentLogin = null;
      }, CFG.hideDelay);
    });

    log('Справочник админов включён, страница:', CFG.pageUrl);
  }

  // ==================================================================
  // 7. КОПИРОВАНИЕ ДАННЫХ ТИКЕТА
  // ==================================================================

  function initTicketCopy() {
    const CFG = CONFIG.ticketCopy;

    addStyle('th-helper-ticketcopy-style', `
      .th-tc-open-btn {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        margin: 6px 0;
        padding: 8px 16px;
        border: none;
        border-radius: 7px;
        background: ${ACCENT};
        color: #fff;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        letter-spacing: .02em;
        transition: background .15s;
      }
      .th-tc-open-btn:hover { background: ${ACCENT_HOVER}; }

      .th-tc-modal-card { position: relative; }
      .th-tc-open-btn--corner {
        position: absolute;
        /* top выставляется в JS — по центру блока с шапкой тикета,
           см. positionCornerButton. Это значение — запасной вариант на
           случай, если блок почему-то не нашёлся */
        top: 44px;
        right: 24px;
        margin: 0;
        z-index: 10;
      }

      #th-tc-overlay {
        position: fixed;
        inset: 0;
        z-index: 999999;
        background: rgba(0,0,0,0.5);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 24px;
        box-sizing: border-box;
      }
      #th-tc-overlay.show { display: flex; }

      #th-tc-modal {
        width: 420px;
        max-width: 100%;
        max-height: 90vh;
        overflow-y: auto;
        background: ${T.bg};
        border: 1px solid ${T.border};
        border-radius: 10px;
        box-shadow: ${T.shadow};
        font-family: "Open Sans", Tahoma, Arial, sans-serif;
        font-size: 12px;
        color: ${T.text};
      }
      #th-tc-header {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 12px 16px;
        background: linear-gradient(135deg, ${ACCENT} 0%, ${ACCENT_HOVER} 100%);
        border-radius: 10px 10px 0 0;
      }
      #th-tc-header-icon {
        width: 26px; height: 26px;
        border-radius: 6px;
        background: rgba(255,255,255,0.2);
        display: flex; align-items: center; justify-content: center;
        flex-shrink: 0;
      }
      #th-tc-header-text { flex: 1; min-width: 0; }
      #th-tc-title { font-size: 13px; font-weight: 700; color: #fff; line-height: 1.3; }
      #th-tc-subtitle {
        font-size: 10.5px; color: rgba(255,255,255,0.8); margin-top: 2px;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }

      #th-tc-body { padding: 14px 16px; }
      .th-tc-section-label {
        font-size: 10px; font-weight: 700; color: ${T.textDim};
        text-transform: uppercase; letter-spacing: .05em; margin-bottom: 7px;
      }
      .th-tc-options { display: flex; flex-direction: column; gap: 6px; }
      .th-tc-option {
        display: block;
        width: 100%;
        text-align: left;
        padding: 8px 11px;
        border: 1px solid ${T.border};
        border-radius: 7px;
        background: ${T.bg};
        color: ${T.text};
        font-family: inherit;
        font-size: 12px;
        cursor: pointer;
        box-sizing: border-box;
        transition: border-color .12s, background .12s;
      }
      .th-tc-option:hover { border-color: ${ACCENT}; }
      .th-tc-option.selected { border-color: ${ACCENT}; background: rgba(42,191,207,0.08); }
      .th-tc-opt-label { font-weight: 600; }
      .th-tc-choices {
        display: none;
        flex-direction: column;
        gap: 8px;
        margin-top: 9px;
        padding-top: 9px;
        border-top: 1px dashed ${T.border};
      }
      .th-tc-choices.visible { display: flex; }
      .th-tc-choice-block { display: flex; flex-direction: column; gap: 4px; }
      .th-tc-choice-title {
        font-size: 10px; color: ${T.textDim}; font-weight: 600;
        text-transform: uppercase; letter-spacing: .04em;
      }
      .th-tc-choice-row { display: flex; flex-wrap: wrap; gap: 6px; }
      .th-tc-choice-btn {
        padding: 4px 11px;
        border: 1px solid ${T.border};
        border-radius: 999px;
        background: ${T.panel};
        color: ${T.text};
        font-size: 11px;
        font-family: inherit;
        cursor: pointer;
        transition: background .12s, border-color .12s, color .12s;
      }
      .th-tc-choice-btn:hover { border-color: ${ACCENT}; }
      .th-tc-choice-btn.active { background: ${ACCENT}; border-color: ${ACCENT}; color: #fff; font-weight: 600; }

      .th-tc-preview-wrap { margin-top: 12px; border: 1px solid ${T.border}; border-radius: 7px; overflow: hidden; }
      .th-tc-preview-label {
        padding: 5px 10px; background: ${T.panel}; font-size: 10px; font-weight: 700;
        color: ${T.textDim}; text-transform: uppercase; letter-spacing: .06em;
        border-bottom: 1px solid ${T.border};
      }
      .th-tc-preview-text {
        margin: 0; padding: 9px 11px; background: ${T.bg}; font-size: 12px; color: ${T.text};
        line-height: 1.6; white-space: pre-wrap; word-break: break-word; font-family: inherit;
      }
      .th-tc-missing {
        margin-top: 10px; padding: 8px 11px; border-radius: 6px;
        background: rgba(226,75,74,0.08); border: 1px solid rgba(226,75,74,0.35);
        color: #E24B4A; font-size: 11px; line-height: 1.5;
      }

      #th-tc-footer {
        display: flex; gap: 8px; justify-content: flex-end;
        padding: 12px 16px; border-top: 1px solid ${T.border};
      }
      #th-tc-back {
        padding: 6px 16px; border-radius: 6px; font-size: 12px; font-family: inherit; font-weight: 500;
        cursor: pointer; border: 1px solid ${T.border}; background: ${T.panel}; color: ${T.text};
      }
      #th-tc-back:hover { opacity: .85; }
      #th-tc-copy {
        padding: 6px 18px; border-radius: 6px; font-size: 12px; font-family: inherit; font-weight: 600;
        cursor: pointer; border: none; background: ${ACCENT}; color: #fff;
        display: flex; align-items: center; gap: 5px;
      }
      #th-tc-copy:hover { background: ${ACCENT_HOVER}; }
      #th-tc-copy.copied { background: #3fb950; }

      .th-tc-history-cell {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        white-space: nowrap;
      }
      .th-tc-row-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        width: 24px;
        height: 24px;
        padding: 0;
        border: none;
        border-radius: 5px;
        background: ${ACCENT};
        color: #fff;
        cursor: pointer;
        transition: background .12s;
      }
      .th-tc-row-btn:hover { background: ${ACCENT_HOVER}; }
      .th-tc-row-btn.copied { background: #3fb950; }
    `);

    function escapeHtml(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    // ── Поиск полей в форме тикета ──────────────────────────────────
    // Портировано из скрипта коллег (Team B), уже проверено в проде
    // на этом же сайте.

    function ticketModalRoot(el) {
      return (el && el.closest && el.closest('.modal_content, .modal_wrap'))
          || document.querySelector('.modal_content, .modal_wrap[role="dialog"]')
          || document;
    }

    // Заголовки приходят с &nbsp;, разным регистром и разными апострофами
    // (User's wallet / User’s wallet) — сравниваем по нормализованному виду.
    function normTitle(text) {
      return (text || '')
        .replace(/ /g, ' ')
        .replace(/[’‘`´]/g, "'")
        .replace(/:\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    }

    // Ищем сначала в переданном корне, а если не нашли — по всему
    // документу: открытая форма редактирования всё равно одна.
    function findGroup(root, title) {
      const wanted = normTitle(title);
      const scopes = root === document ? [document] : [root, document];
      for (const scope of scopes) {
        for (const group of scope.querySelectorAll('.input-group')) {
          const t = group.querySelector('.title');
          if (t && normTitle(t.textContent) === wanted) return group;
        }
      }
      return null;
    }

    // В отличие от findGroup, ищет строго внутри root, без отката к
    // document — нужен для проверки «это точно нужная модалка», а не
    // для поиска значения поля (там откат к document уместен, так как
    // открытая форма всегда одна)
    function hasFieldGroup(root, title) {
      const wanted = normTitle(title);
      for (const group of root.querySelectorAll('.input-group')) {
        const t = group.querySelector('.title');
        if (t && normTitle(t.textContent) === wanted) return true;
      }
      return false;
    }

    function inputValueByTitle(root, title) {
      const group = findGroup(root, title);
      if (!group) return '';
      const inp = group.querySelector('input.mx-input, input[type="text"]:not(.multiselect__input)');
      return inp ? inp.value.trim() : '';
    }

    function selectValueByTitle(root, title) {
      const group = findGroup(root, title);
      if (!group) return '';
      const single = group.querySelector('.multiselect__single');
      return single ? single.textContent.trim() : '';
    }

    // Шапка тикета: <span class="success-txt"><strong>User ID:</strong> 889142155</span>
    function headerValue(root, label) {
      const wanted = normTitle(label);
      const scopes = root === document ? [document] : [root, document];
      for (const scope of scopes) {
        for (const sp of scope.querySelectorAll('.success-txt')) {
          const strong = sp.querySelector('strong');
          if (!strong || normTitle(strong.textContent) !== wanted) continue;
          const value = sp.textContent.replace(strong.textContent, '').trim();
          if (value) return value;
        }
      }
      return '';
    }

    function collectTicketData(root) {
      const F = CFG.fields;
      return {
        subagent: selectValueByTitle(root, F.subagent) || headerValue(root, F.subagent),
        userId: headerValue(root, F.userId) || inputValueByTitle(root, F.userId),
        amount: inputValueByTitle(root, F.amount),
        date: inputValueByTitle(root, F.date),
        agentWallet: inputValueByTitle(root, F.agentWallet),
        userWallet: inputValueByTitle(root, F.userWallet),
        recipientDepartment: selectValueByTitle(root, F.recipientDepartment),
        transactionId: inputValueByTitle(root, F.transactionId) || headerValue(root, F.transactionId),
        uniqueTransferNumber: inputValueByTitle(root, F.uniqueTransferNumber),
        agent: selectValueByTitle(root, F.agent) || headerValue(root, F.agent),
      };
    }

    function buildTicketText(data, comment) {
      const v = (x) => x || CFG.emptyPlaceholder;
      const head = comment ? `${v(data.subagent)} // ${comment}` : v(data.subagent);
      return [
        head,
        `User ID: ${v(data.userId)}`,
        `Amount: ${v(data.amount)}`,
        `Time of deposit: ${v(data.date)}`,
        `Agent wallet: ${v(data.agentWallet)}`,
        `User Wallet number: ${v(data.userWallet)}`,
        `Recipient department: ${v(data.recipientDepartment)}`,
        `Transaction ID: ${v(data.transactionId)}`,
        `Unique transfer number: ${v(data.uniqueTransferNumber)}`,
        `Agent: ${v(data.agent)}`,
      ].join('\n');
    }

    function missingFields(data) {
      const F = CFG.fields;
      return [
        [F.subagent, data.subagent],
        [F.userId, data.userId],
        [F.amount, data.amount],
        [F.date, data.date],
        [F.agentWallet, data.agentWallet],
        [F.userWallet, data.userWallet],
        [F.recipientDepartment, data.recipientDepartment],
        [F.transactionId, data.transactionId],
        [F.uniqueTransferNumber, data.uniqueTransferNumber],
        [F.agent, data.agent],
      ].filter(([, value]) => !value).map(([label]) => label);
    }

    // "Change ticket no.20538044" — единственный div.title в форме,
    // остальные заголовки полей лежат в span.title.
    function getModalSubtitle(root) {
      const titleEl = Array.from(root.querySelectorAll('div.title'))
        .find(t => /change ticket/i.test(t.textContent));
      return titleEl ? titleEl.textContent.trim() : '';
    }

    // ── Модалка «Данные тикета» ─────────────────────────────────────
    // copyText/copyTextFallback теперь общие — см. секцию 5.

    const overlay = document.createElement('div');
    overlay.id = 'th-tc-overlay';
    overlay.innerHTML = '<div id="th-tc-modal"></div>';
    document.body.appendChild(overlay);
    const modalEl = overlay.querySelector('#th-tc-modal');

    let state = null; // { data, subtitle, commentIdx, choiceValues }
    let copiedTimer = null;

    function resolveComment() {
      const option = CFG.comments[state.commentIdx];
      if (!option || !option.template) return null;
      const values = {};
      (option.choices || []).forEach(ch => {
        values[ch.key] = state.choiceValues[ch.key] || ch.options[0];
      });
      return option.template(values);
    }

    function renderModal() {
      const comment = resolveComment();
      const text = buildTicketText(state.data, comment);
      const missing = missingFields(state.data);

      const optionsHtml = CFG.comments.map((option, i) => {
        const selected = i === state.commentIdx;
        let choicesHtml = '';
        if (option.choices) {
          choicesHtml = `<div class="th-tc-choices${selected ? ' visible' : ''}">`
            + option.choices.map(ch => {
              const current = state.choiceValues[ch.key] || ch.options[0];
              return `<div class="th-tc-choice-block">`
                + `<span class="th-tc-choice-title">${escapeHtml(ch.title)}</span>`
                + `<div class="th-tc-choice-row">`
                + ch.options.map(opt => `<button type="button" class="th-tc-choice-btn${opt === current ? ' active' : ''}" data-choice-key="${escapeHtml(ch.key)}" data-choice-value="${escapeHtml(opt)}">${escapeHtml(opt)}</button>`).join('')
                + `</div></div>`;
            }).join('')
            + `</div>`;
        }
        return `<div class="th-tc-option${selected ? ' selected' : ''}" role="button" tabindex="0" data-option-idx="${i}">`
          + `<div class="th-tc-opt-label">${escapeHtml(option.label)}</div>`
          + choicesHtml
          + `</div>`;
      }).join('');

      const missingHtml = missing.length
        ? `<div class="th-tc-missing">⚠ Не заполнено: <strong>${escapeHtml(missing.join(', '))}</strong></div>`
        : '';

      modalEl.innerHTML = `
        <div id="th-tc-header">
          <div id="th-tc-header-icon">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </div>
          <div id="th-tc-header-text">
            <div id="th-tc-title">Данные тикета</div>
            <div id="th-tc-subtitle">${escapeHtml(state.subtitle)}</div>
          </div>
        </div>
        <div id="th-tc-body">
          <div class="th-tc-section-label">Комментарий</div>
          <div class="th-tc-options">${optionsHtml}</div>
          <div class="th-tc-preview-wrap">
            <div class="th-tc-preview-label">Что будет скопировано</div>
            <pre class="th-tc-preview-text">${escapeHtml(text)}</pre>
          </div>
          ${missingHtml}
        </div>
        <div id="th-tc-footer">
          <button type="button" id="th-tc-back">← Назад</button>
          <button type="button" id="th-tc-copy">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            Копировать
          </button>
        </div>
      `;
    }

    function closeModal() {
      overlay.classList.remove('show');
      state = null;
      if (copiedTimer) { clearTimeout(copiedTimer); copiedTimer = null; }
    }

    function openModal(root) {
      state = {
        data: collectTicketData(root),
        subtitle: getModalSubtitle(root),
        commentIdx: 0,
        choiceValues: {},
      };
      renderModal();
      overlay.classList.add('show');
    }

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });

    document.addEventListener('keydown', (e) => {
      if (!state) return;
      if (e.key === 'Escape') { e.stopPropagation(); closeModal(); }
    });

    modalEl.addEventListener('click', (e) => {
      const choiceBtn = e.target.closest('.th-tc-choice-btn');
      if (choiceBtn) {
        e.preventDefault(); e.stopPropagation();
        state.choiceValues[choiceBtn.dataset.choiceKey] = choiceBtn.dataset.choiceValue;
        renderModal();
        return;
      }
      const optionBtn = e.target.closest('.th-tc-option');
      if (optionBtn) {
        e.preventDefault(); e.stopPropagation();
        state.commentIdx = Number(optionBtn.dataset.optionIdx);
        renderModal();
        return;
      }
      const backBtn = e.target.closest('#th-tc-back');
      if (backBtn) {
        e.preventDefault(); e.stopPropagation();
        closeModal();
        return;
      }
      const copyBtn = e.target.closest('#th-tc-copy');
      if (copyBtn) {
        e.preventDefault(); e.stopPropagation();
        const text = buildTicketText(state.data, resolveComment());
        copyText(text).then(() => {
          copyBtn.classList.add('copied');
          copyBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg> Скопировано`;
          if (copiedTimer) clearTimeout(copiedTimer);
          copiedTimer = setTimeout(() => {
            if (state) renderModal();
          }, 1500);
        });
        return;
      }
    });

    // ── Вставка кнопки в форму тикета ───────────────────────────────

    function getOpenTicketModal() {
      const modals = document.querySelectorAll('.modal_wrap[role="dialog"]');
      for (const m of modals) {
        if (window.getComputedStyle(m).display !== 'none') return m;
      }
      return null;
    }

    function buildOpenButton() {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'th-tc-open-btn';
      btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Данные тикета`;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openModal(ticketModalRoot(btn));
      });
      return btn;
    }

    // Кнопку центрируем по вертикали относительно блока шапки тикета
    // (User ID / Transaction ID / ... / Country), а не по подобранному
    // на глаз отступу сверху — число строк в шапке отличается от тикета
    // к тикету (например, длинный Subagent может занять две строки), и
    // фиксированный top в таких случаях либо налезает на заголовок
    // окна, либо оставляет кнопку слишком далеко от шапки.
    function positionCornerButton(card, btn, infoSpans) {
      let block = infoSpans[0].parentElement;
      while (block && block !== card && !Array.from(infoSpans).every(sp => block.contains(sp))) {
        block = block.parentElement;
      }
      if (!block || block === card) return;
      const cardRect = card.getBoundingClientRect();
      const blockRect = block.getBoundingClientRect();
      const top = (blockRect.top - cardRect.top) + (blockRect.height - btn.offsetHeight) / 2;
      btn.style.top = Math.max(8, Math.round(top)) + 'px';
    }

    // Кнопка ставится в правый верхний угол самой карточки модалки —
    // видимая белая область диалога, а не серая подложка (modal_wrap
    // занимает весь экран). Ставим position: relative на карточку сами
    // (безопасно даже если сайт уже сделал это для своего крестика
    // закрытия — position: relative без смещений ничего не двигает),
    // чтобы наш абсолютный оверлей позиционировался относительно неё,
    // а не относительно всей страницы.
    //
    // Сначала проверяем по modalMarkerField, что это именно форма
    // редактирования тикета — иначе кнопка вылезает и на других диалогах
    // сайта с той же общей вёрсткой (например, на «Saved filters»).
    // Затем ждём появления шапки тикета (.success-txt) — по ней же
    // вычисляем позицию кнопки, поэтому вставлять её раньше смысла нет.
    // Флаг храним на самой карточке, чтобы не вставлять кнопку повторно —
    // при следующем открытии формы это уже новый DOM-узел, флаг сам
    // сбрасывается (тот же приём, что и thFilled в подстановке Reddy ID).
    function injectButton() {
      const modal = getOpenTicketModal();
      if (!modal) return;
      const card = modal.querySelector('.modal_content') || modal;
      if (card.dataset.thTicketCopyInjected) return;
      // Строго внутри card, без отката к document.querySelector, — иначе
      // findGroup нашёл бы Comment (internal) в другой, скрытой за этим
      // диалогом форме редактирования и ложно посчитал бы Saved filters
      // за неё
      if (!hasFieldGroup(card, CFG.modalMarkerField)) return;
      const infoSpans = card.querySelectorAll('.success-txt');
      if (!infoSpans.length) return;
      card.classList.add('th-tc-modal-card');
      const btn = buildOpenButton();
      btn.classList.add('th-tc-open-btn--corner');
      card.appendChild(btn);
      positionCornerButton(card, btn, infoSpans);
      card.dataset.thTicketCopyInjected = '1';
    }

    injectButton();
    new MutationObserver(injectButton).observe(document.body, { childList: true, subtree: true });

    // ── Кнопка в строке обычной таблицы: копирует сразу, без модалки ─

    // По образцу getFileColIndexes из initFileButtons — та же шапка
    // таблицы (tr.table-head внутри thead). normTitle уже определён выше
    // в этой функции.
    function getRowColIndexes(table) {
      const headers = Array.from(table.querySelectorAll('tr.table-head th, thead th'));
      const cols = {};
      headers.forEach((h, i) => {
        const norm = normTitle(h.textContent);
        Object.keys(CFG.tableFields).forEach(key => {
          if (normTitle(CFG.tableFields[key]) === norm) cols[key] = i;
        });
        if (norm === normTitle(CFG.tableRowButtonColumn)) cols.__rowBtn = i;
      });
      return cols;
    }

    function collectRowData(row, cols) {
      const data = {};
      Object.keys(CFG.tableFields).forEach(key => {
        const cell = cols[key] === undefined ? null : row.children[cols[key]];
        data[key] = cell ? cell.textContent.trim() : '';
      });
      return data;
    }

    const rowBtnIcon = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
    const rowBtnCheckIcon = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>`;

    // Короткий набор из tableFields — не те же 10 полей, что в модалке
    function buildRowText(data) {
      const v = (x) => x || CFG.emptyPlaceholder;
      return [
        v(data.subagent),
        `User ID: ${v(data.userId)}`,
        `Ticket ID: ${v(data.ticketId)}`,
        `Department: ${v(data.recipientDepartment)}`,
        `Country: ${v(data.country)}`,
      ].join('\n');
    }

    function buildRowButton(row, cols) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'th-tc-row-btn';
      btn.title = 'Копировать данные тикета';
      btn.innerHTML = rowBtnIcon;
      let copiedTimer2 = null;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const text = buildRowText(collectRowData(row, cols));
        copyText(text).then(() => {
          btn.classList.add('copied');
          btn.innerHTML = rowBtnCheckIcon;
          if (copiedTimer2) clearTimeout(copiedTimer2);
          copiedTimer2 = setTimeout(() => {
            btn.classList.remove('copied');
            btn.innerHTML = rowBtnIcon;
          }, 1500);
        });
      });
      return btn;
    }

    function processRowButtonsTable(table) {
      const cols = getRowColIndexes(table);
      if (cols.__rowBtn === undefined) return;

      table.querySelectorAll('tbody tr').forEach(row => {
        const cell = row.children[cols.__rowBtn];
        if (!cell || cell.dataset.thRowCopyInjected) return;
        cell.dataset.thRowCopyInjected = '1';
        // Кнопка идёт в общем потоке рядом со ссылкой Show внутри
        // flex-обёртки (см. .th-tc-history-cell) — white-space: nowrap
        // не даёт им разъехаться по разным строкам независимо от
        // ширины колонки. Раньше кнопка была position: absolute, из-за
        // чего при обычной прокрутке колесом мыши она на долю кадра
        // съезжала наверх — известный глюк рендеринга абсолютных
        // элементов с transform внутри ячейки таблицы.
        const wrap = document.createElement('span');
        wrap.className = 'th-tc-history-cell';
        while (cell.firstChild) wrap.appendChild(cell.firstChild);
        wrap.appendChild(buildRowButton(row, cols));
        cell.appendChild(wrap);
      });
    }

    function processAllRowButtons() {
      document.querySelectorAll('table').forEach(processRowButtonsTable);
    }

    processAllRowButtons();
    new MutationObserver(processAllRowButtons).observe(document.body, { childList: true, subtree: true });

    log('Копирование данных тикета включено');
  }

  // ==================================================================
  // 8. КНОПКИ ВМЕСТО ССЫЛОК НА ФАЙЛЫ
  // ==================================================================

  function initFileButtons() {
    const CFG = CONFIG.fileButtons;

    addStyle('th-helper-filebtn-style', `
      .th-file-cell { white-space: normal !important; }

      a.th-file-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        width: 80px;
        min-height: 30px;
        margin: 2px 3px 2px 0;
        padding: 3px 5px;
        border-radius: 6px;
        background: ${ACCENT};
        color: #fff !important;
        font-size: 11px;
        font-weight: 600;
        line-height: 1.2;
        text-decoration: none !important;
        white-space: nowrap;
        cursor: pointer;
        transition: background .12s;
      }
      a.th-file-btn:hover { background: ${ACCENT_HOVER}; }
      a.th-file-btn.th-file-btn--pdf { background: #D97706; }
      a.th-file-btn.th-file-btn--pdf:hover { background: #B45309; }
      a.th-file-btn.th-file-btn--video { background: #8957E5; }
      a.th-file-btn.th-file-btn--video:hover { background: #7A46D6; }
      a.th-file-btn.th-file-btn--other { background: #DA3633; }
      a.th-file-btn.th-file-btn--other:hover { background: #B92E2A; }
    `);

    // Заголовки приходят с разным регистром, лишними пробелами и разными
    // апострофами (Agent's files / Agent’s files) — сравниваем по
    // нормализованному виду. Неразрывный пробел отдельно обрабатывать не
    // нужно: \s в JS его уже покрывает.
    function normHeader(text) {
      return (text || '')
        .replace(/[’‘`´]/g, "'")
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    }

    // Возвращает набор индексов колонок с файлами. В этой админке шапка
    // бывает и в <thead>, и в <tr class="table-head"> — учитываем оба.
    function getFileColIndexes(table) {
      const headers = Array.from(table.querySelectorAll('tr.table-head th, thead th'));
      const indexes = new Set();
      headers.forEach((h, i) => {
        if (CFG.columns.includes(normHeader(h.textContent))) indexes.add(i);
      });
      return indexes;
    }

    // Ссылка ведёт на вьюер вида /admin/amazon/?url=<реальный путь>.
    // Тип файла и имя определяем по реальному пути, а href не трогаем.
    function resolveFilePath(anchor) {
      const href = anchor.getAttribute('href') || '';
      try {
        const abs = new URL(href, window.location.origin);
        const urlParam = abs.searchParams.get('url');
        if (urlParam) return urlParam.split('?')[0];
        return decodeURIComponent(abs.pathname);
      } catch (e) {
        return href.split('?')[0];
      }
    }

    function getExt(path) {
      const name = path.split('/').pop() || '';
      const m = name.match(/\.([a-z0-9]+)$/i);
      return m ? m[1].toLowerCase() : '';
    }

    function typeForExt(ext) {
      for (const label of Object.keys(CFG.types)) {
        if (CFG.types[label].exts.includes(ext)) return { label, kind: CFG.types[label].kind };
      }
      return { label: CFG.fallbackLabel, kind: CFG.fallbackKind };
    }

    // Флаг на самой ссылке защищает от повторной обработки: без него
    // наблюдатель переписывал бы «1. Скрин» в «1. 1. Скрин» и вызывал
    // новые мутации по кругу.
    function decorate(anchor, number) {
      if (anchor.dataset.thFileBtn) return;

      const path = resolveFilePath(anchor);
      const fileName = path.split('/').pop() || path;
      const { label, kind } = typeForExt(getExt(path));

      anchor.textContent = `${number}. ${label}`;
      anchor.title = fileName ? `Открыть: ${fileName}` : 'Открыть файл';
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.classList.add('th-file-btn', `th-file-btn--${kind}`);
      anchor.dataset.thFileBtn = '1';
    }

    function fileAnchors(cell) {
      return Array.from(cell.querySelectorAll('a[href]')).filter(a => {
        const href = a.getAttribute('href') || '';
        return href && !href.toLowerCase().startsWith('javascript:');
      });
    }

    function processTable(table) {
      const cols = getFileColIndexes(table);
      if (!cols.size) return;

      table.querySelectorAll('tr').forEach(row => {
        Array.from(row.children).forEach(cell => {
          if (cell.tagName !== 'TD' || !cols.has(cell.cellIndex)) return;
          const anchors = fileAnchors(cell);
          if (!anchors.length) return;
          cell.classList.add('th-file-cell');
          // Нумерация идёт по порядку ссылок в ячейке, чтобы номера на
          // кнопках совпадали с тем, что оператор видит слева направо.
          anchors.forEach((a, i) => decorate(a, i + 1));
        });
      });
    }

    function processAll() {
      document.querySelectorAll('table').forEach(processTable);
    }

    processAll();
    new MutationObserver(processAll).observe(document.body, { childList: true, subtree: true });

    log('Кнопки вместо ссылок на файлы включены');
  }

  // ==================================================================
  // 9. КОПИРОВАНИЕ ЗНАЧЕНИЯ ЯЧЕЙКИ
  // ==================================================================

  function initCellCopy() {
    addStyle('th-helper-cellcopy-style', `
      .th-cc-cell {
        cursor: pointer;
        transition: background-color .15s;
      }
      .th-cc-cell.th-cc-copied {
        background-color: rgba(63, 185, 80, 0.18);
      }
    `);

    // Только ячейки с обычным текстом — ячейки со своими ссылками/кнопками
    // (Ticket history, файлы) пропускаем: копировать там нечего или
    // непонятно что
    function isPlainCell(cell) {
      if (cell.querySelector('a, button')) return false;
      return !!cell.textContent.trim();
    }

    // table.rows, а не 'tbody tr': таблицу окна «История тикета» сайт
    // собирает без <tbody> — строки лежат прямо в <table>, и поиск по
    // tbody их не находил. Строки шапки отсеиваются ниже — в них <th>.
    function processCellsTable(table) {
      Array.from(table.rows).forEach(row => {
        Array.from(row.children).forEach(cell => {
          if (cell.tagName !== 'TD' || cell.dataset.thCellCopyInjected) return;
          cell.dataset.thCellCopyInjected = '1';
          if (!isPlainCell(cell)) return;
          cell.classList.add('th-cc-cell');
          let copiedTimer = null;
          let pendingClickTimer = null;

          function doCopy() {
            // Не мешаем ручному выделению части текста (drag-select или
            // слово двойным кликом) — если к моменту срабатывания есть
            // активное выделение, ничего не копируем
            if (window.getSelection().toString()) return;
            const value = cell.textContent.trim();
            if (!value) return;
            copyText(value).then(() => {
              cell.classList.add('th-cc-copied');
              if (copiedTimer) clearTimeout(copiedTimer);
              copiedTimer = setTimeout(() => cell.classList.remove('th-cc-copied'), 900);
            });
          }

          cell.addEventListener('click', (e) => {
            // Второй/третий клик серии — за отмену уже отвечает dblclick
            if (e.detail > 1) return;
            // Ждём: если это первый клик двойного клика (выделение
            // слова), dblclick отменит копирование раньше, чем сработает
            // таймер
            clearTimeout(pendingClickTimer);
            pendingClickTimer = setTimeout(doCopy, 300);
          });
          cell.addEventListener('dblclick', () => clearTimeout(pendingClickTimer));
        });
      });
    }

    function processAllCells() {
      document.querySelectorAll('table').forEach(processCellsTable);
    }

    processAllCells();
    new MutationObserver(processAllCells).observe(document.body, { childList: true, subtree: true });

    log('Копирование значения ячейки по клику включено');
  }

  // ==================================================================
  // 10. ШАБЛОННЫЕ КОММЕНТАРИИ ДЛЯ CHANGE TICKET
  // ==================================================================

  function initCommentTemplates() {
    const CFG = CONFIG.commentTemplates;

    addStyle('th-helper-commenttemplates-style', `
      .th-ct-trigger-wrap {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        width: 100%;
        margin: 8px 0 6px 0;
      }
      .th-ct-trigger-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 14px;
        border: none;
        border-radius: 6px;
        background: ${ACCENT};
        color: #fff;
        font-family: inherit;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        letter-spacing: 0.02em;
        transition: background .15s;
      }
      .th-ct-trigger-btn:hover { background: ${ACCENT_HOVER}; }
      .th-ct-trigger-btn svg { flex-shrink: 0; opacity: .9; }

      #th-ct-overlay {
        position: fixed;
        inset: 0;
        z-index: 999999;
        background: rgba(0,0,0,0.5);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 24px;
        box-sizing: border-box;
      }
      #th-ct-overlay.show { display: flex; }

      #th-ct-modal {
        width: 460px;
        max-width: 100%;
        max-height: 90vh;
        overflow-y: auto;
        background: ${T.bg};
        border: 1px solid ${T.border};
        border-radius: 10px;
        box-shadow: ${T.shadow};
        font-family: "Open Sans", Tahoma, Arial, sans-serif;
        font-size: 12px;
        color: ${T.text};
      }
      #th-ct-header {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 12px 16px;
        background: linear-gradient(135deg, ${ACCENT} 0%, ${ACCENT_HOVER} 100%);
        border-radius: 10px 10px 0 0;
      }
      #th-ct-header-icon {
        width: 26px; height: 26px;
        border-radius: 6px;
        background: rgba(255,255,255,0.2);
        display: flex; align-items: center; justify-content: center;
        flex-shrink: 0;
      }
      #th-ct-header-text { flex: 1; min-width: 0; }
      #th-ct-title { font-size: 13px; font-weight: 700; color: #fff; line-height: 1.3; }
      #th-ct-subtitle { font-size: 10.5px; color: rgba(255,255,255,0.8); margin-top: 2px; }

      #th-ct-body { padding: 14px 16px; }
      .th-ct-section-label {
        font-size: 10px; font-weight: 700; color: ${T.textDim};
        text-transform: uppercase; letter-spacing: .05em; margin: 0 0 7px;
      }
      .th-ct-section-label + .th-ct-section-label { margin-top: 12px; }
      .th-ct-options { display: flex; flex-direction: column; gap: 5px; }
      .th-ct-option {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 9px 12px;
        border: 1px solid ${T.border};
        border-radius: 7px;
        cursor: pointer;
        background: ${T.bg};
        text-align: left;
        font-family: inherit;
        font-size: 12px;
        color: ${T.text};
        line-height: 1.4;
        width: 100%;
        box-sizing: border-box;
        transition: border-color .15s, background .15s;
        position: relative;
      }
      .th-ct-option:hover { border-color: ${ACCENT}; }
      .th-ct-option.selected { border-color: ${ACCENT}; background: rgba(42,191,207,0.08); }
      .th-ct-option.selected::before {
        content: '';
        position: absolute;
        left: 0; top: 0; bottom: 0;
        width: 3px;
        background: ${ACCENT};
        border-radius: 7px 0 0 7px;
      }
      .th-ct-opt-label { font-weight: 600; color: ${T.text}; font-size: 12px; }
      .th-ct-opt-preview { color: ${T.textDim}; font-size: 11px; margin-top: 3px; line-height: 1.5; }
      .th-ct-input-wrap {
        display: none;
        flex-direction: column;
        gap: 4px;
        margin-top: 9px;
        padding-top: 9px;
        border-top: 1px dashed ${T.border};
      }
      .th-ct-input-wrap.visible { display: flex; }
      .th-ct-input-wrap label { font-size: 10px; color: ${T.textDim}; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
      .th-ct-field-inp {
        width: 100%;
        box-sizing: border-box;
        padding: 6px 10px;
        border: 1px solid ${T.border};
        border-radius: 6px;
        font-family: inherit;
        font-size: 12px;
        color: ${T.text};
        background: ${T.bg};
        outline: none;
      }
      .th-ct-field-inp:focus { border-color: ${ACCENT}; box-shadow: 0 0 0 2px rgba(42,191,207,0.15); }
      .th-ct-preview-wrap { margin-top: 12px; border: 1px solid ${T.border}; border-radius: 7px; overflow: hidden; }
      .th-ct-preview-label {
        padding: 5px 10px; background: ${T.panel}; font-size: 10px; font-weight: 700;
        color: ${T.textDim}; text-transform: uppercase; letter-spacing: .06em;
        border-bottom: 1px solid ${T.border};
      }
      .th-ct-preview-text {
        margin: 0; padding: 9px 11px; background: ${T.bg}; font-size: 12px; color: ${T.text};
        line-height: 1.6; white-space: pre-wrap; word-break: break-word; font-family: inherit;
        min-height: 18px;
      }
      .th-ct-radio-row {
        display: flex; gap: 0; margin-bottom: 12px;
        border: 1px solid ${T.border}; border-radius: 7px; overflow: hidden;
      }
      .th-ct-radio-row label {
        flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px;
        padding: 7px 10px; cursor: pointer; font-size: 11px; font-weight: 500;
        color: ${T.textDim}; background: ${T.panel}; border-right: 1px solid ${T.border};
        transition: background .15s, color .15s;
      }
      .th-ct-radio-row label:last-child { border-right: none; }
      .th-ct-radio-row input[type=radio] { display: none; }
      .th-ct-radio-row label.checked { background: rgba(42,191,207,0.12); color: ${ACCENT}; font-weight: 600; }
      .th-ct-ticket-ids { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
      .th-ct-ticket-id-row { display: flex; gap: 6px; align-items: center; }
      .th-ct-ticket-id-row input {
        flex: 1; padding: 6px 10px; border: 1px solid ${T.border}; border-radius: 6px;
        font-family: inherit; font-size: 12px; color: ${T.text};
        background: ${T.bg}; outline: none; box-sizing: border-box;
      }
      .th-ct-ticket-id-row input:focus { border-color: ${ACCENT}; }
      .th-ct-btn-rm {
        padding: 5px 9px; border: 1px solid ${T.border}; border-radius: 5px;
        background: ${T.panel}; color: ${T.textDim}; cursor: pointer; font-size: 14px;
        line-height: 1; font-family: inherit; transition: all .15s;
      }
      .th-ct-btn-rm:hover { background: rgba(226,75,74,0.1); color: #E24B4A; border-color: rgba(226,75,74,0.4); }
      .th-ct-btn-add-ticket {
        padding: 5px 12px; border: 1px dashed ${T.border}; border-radius: 6px;
        background: transparent; color: ${T.textDim}; cursor: pointer; font-size: 11px;
        font-family: inherit; margin-bottom: 12px; transition: all .15s;
      }
      .th-ct-btn-add-ticket:hover { border-color: ${ACCENT}; color: ${ACCENT}; }
      #th-ct-footer {
        display: flex; gap: 8px; justify-content: flex-end;
        padding: 12px 16px; border-top: 1px solid ${T.border};
      }
      #th-ct-back {
        padding: 6px 16px; border-radius: 6px; font-size: 12px; font-family: inherit; font-weight: 500;
        cursor: pointer; border: 1px solid ${T.border}; background: ${T.panel}; color: ${T.text};
      }
      #th-ct-back:hover { opacity: .85; }
      #th-ct-insert {
        padding: 6px 18px; border-radius: 6px; font-size: 12px; font-family: inherit; font-weight: 600;
        cursor: pointer; border: none; background: ${ACCENT}; color: #fff;
        display: flex; align-items: center; gap: 5px;
      }
      #th-ct-insert:hover { background: ${ACCENT_HOVER}; }
    `);

    function mk(tag, cls) {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      return e;
    }

    // Заголовки приходят с &nbsp;, разным регистром и разными апострофами —
    // сравниваем по нормализованному виду.
    function normTitle(text) {
      return (text || '')
        .replace(/ /g, ' ')
        .replace(/[’‘`´]/g, "'")
        .replace(/:\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    }

    // Строго внутри root, без отката к document — иначе на странице со
    // своим фильтром Status (или на другом открытом диалоге) можно
    // случайно прочитать чужое поле вместо поля текущего тикета.
    function findGroupIn(root, title) {
      const wanted = normTitle(title);
      for (const group of root.querySelectorAll('.input-group')) {
        const t = group.querySelector('.title');
        if (t && normTitle(t.textContent) === wanted) return group;
      }
      return null;
    }

    function getOpenTicketCard() {
      const modals = document.querySelectorAll('.modal_wrap[role="dialog"]');
      for (const m of modals) {
        if (window.getComputedStyle(m).display !== 'none') {
          return m.querySelector('.modal_content') || m;
        }
      }
      return null;
    }

    function getSelectedStatus(card) {
      const group = findGroupIn(card, CFG.statusField);
      if (!group) return null;
      const single = group.querySelector('.multiselect__single');
      if (single && single.textContent.trim()) return single.textContent.trim();
      const tag = group.querySelector('.multiselect__tag span');
      if (tag && tag.textContent.trim()) return tag.textContent.trim();
      return null;
    }

    function statusId(status) {
      if (!status) return null;
      const m = String(status).match(/^(\d+)/);
      return m ? m[1] : null;
    }

    function findTemplateGroup(status) {
      const id = statusId(status);
      if (!id) return null;
      return CFG.groups.find(g => g.ids.includes(id)) || null;
    }

    function withPrefix(text) {
      return text ? CFG.prefix + text : text;
    }

    function appendComment(textarea, text) {
      if (!textarea || !text) return;
      textarea.value = textarea.value ? textarea.value + '\n' + text : text;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // ── Модалка выбора шаблона ────────────────────────────────────────

    function removeModal() {
      const el = document.getElementById('th-ct-overlay');
      if (el) el.remove();
    }

    function makePreviewWrap(initialText) {
      const wrap = mk('div', 'th-ct-preview-wrap');
      const label = mk('div', 'th-ct-preview-label'); label.textContent = 'Итоговый комментарий';
      const box = mk('div', 'th-ct-preview-text'); box.textContent = initialText || '';
      wrap.appendChild(label); wrap.appendChild(box);
      return { wrap, box };
    }

    // Список вариантов; часть опций может нести свой input (например,
    // номер транзакции) — как у статуса 209/55.
    function buildOptions(group, body) {
      const lbl = mk('div', 'th-ct-section-label'); lbl.textContent = 'Выберите вариант';
      body.appendChild(lbl);

      const optsWrap = mk('div', 'th-ct-options');
      let selectedIdx = null;
      const { wrap: pvWrap, box: pvBox } = makePreviewWrap('');

      group.options.forEach((item, i) => {
        const optBtn = mk('button', 'th-ct-option');
        optBtn.type = 'button';
        const optLabel = mk('div', 'th-ct-opt-label'); optLabel.textContent = item.label;
        const optPreview = mk('div', 'th-ct-opt-preview');
        optPreview.textContent = withPrefix(item.input ? item.template('') : item.text);
        optBtn.appendChild(optLabel); optBtn.appendChild(optPreview);

        let inputEl = null;
        if (item.input) {
          const inputWrap = mk('div', 'th-ct-input-wrap');
          const inputLbl = mk('label'); inputLbl.textContent = item.input.placeholder;
          inputEl = mk('input', 'th-ct-field-inp');
          inputEl.type = 'text';
          inputEl.placeholder = item.input.placeholder;
          inputEl.addEventListener('click', e => e.stopPropagation());
          inputEl.addEventListener('input', () => {
            const t = withPrefix(item.template(inputEl.value.trim()));
            optPreview.textContent = t;
            if (selectedIdx === i) pvBox.textContent = t;
          });
          inputWrap.appendChild(inputLbl); inputWrap.appendChild(inputEl);
          optBtn.appendChild(inputWrap);
        }

        optBtn.addEventListener('click', () => {
          optsWrap.querySelectorAll('.th-ct-option').forEach(o => {
            o.classList.remove('selected');
            const iw = o.querySelector('.th-ct-input-wrap');
            if (iw) iw.classList.remove('visible');
          });
          optBtn.classList.add('selected');
          selectedIdx = i;
          if (item.input) {
            optBtn.querySelector('.th-ct-input-wrap').classList.add('visible');
            pvBox.textContent = withPrefix(item.template(inputEl ? inputEl.value.trim() : ''));
          } else {
            pvBox.textContent = withPrefix(item.text);
          }
        });

        optsWrap.appendChild(optBtn);
      });

      body.appendChild(optsWrap);
      body.appendChild(pvWrap);

      return () => {
        if (selectedIdx === null) return null;
        const item = group.options[selectedIdx];
        if (!item.input) return withPrefix(item.text);
        const inp = optsWrap.children[selectedIdx].querySelector('input.th-ct-field-inp');
        return withPrefix(item.template(inp ? inp.value.trim() : ''));
      };
    }

    // Одно текстовое поле (Original Ticket ID / номер транзакции).
    function buildSingleInput(group, body) {
      const lbl = mk('div', 'th-ct-section-label'); lbl.textContent = group.label;
      body.appendChild(lbl);

      const inp = mk('input', 'th-ct-field-inp');
      inp.type = 'text';
      inp.placeholder = group.placeholder;
      inp.style.marginBottom = '4px';

      const { wrap: pvWrap, box: pvBox } = makePreviewWrap(withPrefix(group.template('')));
      inp.addEventListener('input', () => {
        pvBox.textContent = withPrefix(group.template(inp.value.trim()));
      });

      body.appendChild(inp); body.appendChild(pvWrap);
      return () => withPrefix(group.template(inp.value.trim()));
    }

    // Эскалация в антифрод: переключатель «есть/нет одобренная
    // транзакция» + динамический список Ticket ID (статусы 216/98).
    function buildAntifraud(group, body) {
      const typeLbl = mk('div', 'th-ct-section-label'); typeLbl.textContent = 'Тип';
      body.appendChild(typeLbl);

      const radioRow = mk('div', 'th-ct-radio-row');
      function makeRadio(value, labelText, checked) {
        const l = mk('label');
        if (checked) l.classList.add('checked');
        const r = mk('input'); r.type = 'radio'; r.name = 'th-ct-antifraud-type'; r.value = value;
        if (checked) r.checked = true;
        const sp = mk('span'); sp.textContent = labelText;
        l.appendChild(r); l.appendChild(sp);
        return { l, r };
      }
      const { l: l1, r: r1 } = makeRadio(group.radios[0].value, group.radios[0].label, true);
      const { l: l2, r: r2 } = makeRadio(group.radios[1].value, group.radios[1].label, false);
      radioRow.appendChild(l1); radioRow.appendChild(l2);
      body.appendChild(radioRow);

      const txnApprWrap = mk('div', 'th-ct-input-wrap');
      const txnApprLbl = mk('label'); txnApprLbl.textContent = 'Номер одобренной транзакции';
      const txnApprInp = mk('input', 'th-ct-field-inp');
      txnApprInp.type = 'text'; txnApprInp.placeholder = group.approvedPlaceholder || '';
      txnApprWrap.appendChild(txnApprLbl); txnApprWrap.appendChild(txnApprInp);
      body.appendChild(txnApprWrap);

      const ticketLbl = mk('div', 'th-ct-section-label'); ticketLbl.textContent = 'Ticket ID';
      body.appendChild(ticketLbl);

      const ticketContainer = mk('div', 'th-ct-ticket-ids');
      body.appendChild(ticketContainer);
      let ticketInputs = [];

      const btnAdd = mk('button', 'th-ct-btn-add-ticket');
      btnAdd.type = 'button';
      btnAdd.textContent = '+ Добавить тикет';
      body.appendChild(btnAdd);

      const { wrap: pvWrap, box: pvBox } = makePreviewWrap('');
      body.appendChild(pvWrap);

      function update() {
        const ids = ticketInputs.map(i => i.value.trim()).filter(Boolean);
        pvBox.textContent = withPrefix(group.template(ids, txnApprInp.value.trim(), r2.checked));
      }

      function addTicketRow(val) {
        const row = mk('div', 'th-ct-ticket-id-row');
        const inp = document.createElement('input');
        inp.type = 'text'; inp.placeholder = 'Ticket ID'; inp.value = val || '';
        inp.addEventListener('input', update);
        ticketInputs.push(inp);
        const rm = mk('button', 'th-ct-btn-rm');
        rm.type = 'button'; rm.textContent = '×';
        rm.addEventListener('click', () => { ticketInputs = ticketInputs.filter(i => i !== inp); row.remove(); update(); });
        row.appendChild(inp); row.appendChild(rm);
        ticketContainer.appendChild(row);
        update();
      }

      addTicketRow('');
      btnAdd.addEventListener('click', () => addTicketRow(''));
      r1.addEventListener('change', () => {
        l1.classList.add('checked'); l2.classList.remove('checked');
        txnApprWrap.classList.remove('visible'); update();
      });
      r2.addEventListener('change', () => {
        l2.classList.add('checked'); l1.classList.remove('checked');
        txnApprWrap.classList.add('visible'); update();
      });
      txnApprInp.addEventListener('input', update);
      update();

      return () => pvBox.textContent.trim();
    }

    function showModal(group, statusLabel, textarea) {
      removeModal();

      const overlay = mk('div'); overlay.id = 'th-ct-overlay';
      const modal = mk('div'); modal.id = 'th-ct-modal';
      overlay.appendChild(modal);
      document.body.appendChild(overlay);
      overlay.classList.add('show');

      const header = mk('div'); header.id = 'th-ct-header';
      const iconWrap = mk('div'); iconWrap.id = 'th-ct-header-icon';
      iconWrap.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;
      const headerText = mk('div'); headerText.id = 'th-ct-header-text';
      const h3 = mk('div'); h3.id = 'th-ct-title'; h3.textContent = 'Шаблонный комментарий';
      const sub = mk('div'); sub.id = 'th-ct-subtitle'; sub.textContent = statusLabel || '';
      headerText.appendChild(h3); headerText.appendChild(sub);
      header.appendChild(iconWrap); header.appendChild(headerText);
      modal.appendChild(header);

      const body = mk('div'); body.id = 'th-ct-body';
      modal.appendChild(body);

      let getComment = () => null;
      if (group.kind === 'options') getComment = buildOptions(group, body);
      else if (group.kind === 'input') getComment = buildSingleInput(group, body);
      else if (group.kind === 'antifraud') getComment = buildAntifraud(group, body);

      const footer = mk('div'); footer.id = 'th-ct-footer';
      const backBtn = mk('button'); backBtn.id = 'th-ct-back'; backBtn.type = 'button';
      backBtn.textContent = '← Назад';
      backBtn.addEventListener('click', removeModal);
      footer.appendChild(backBtn);

      const insertBtn = mk('button'); insertBtn.id = 'th-ct-insert'; insertBtn.type = 'button';
      insertBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg> Вставить`;
      insertBtn.addEventListener('click', () => {
        const text = getComment();
        if (text) appendComment(textarea, text);
        removeModal();
      });
      footer.appendChild(insertBtn);

      modal.appendChild(footer);
      overlay.addEventListener('click', (e) => { if (e.target === overlay) removeModal(); });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.getElementById('th-ct-overlay')) removeModal();
    });

    // ── Кнопка над Comment (internal) ───────────────────────────────

    function updateTriggerButton() {
      const card = getOpenTicketCard();
      if (!card) return;
      const commentGroup = findGroupIn(card, CFG.commentField);
      if (!commentGroup) return;
      const textarea = commentGroup.querySelector('textarea');
      if (!textarea) return;

      let wrap = commentGroup.querySelector('.th-ct-trigger-wrap');
      if (!wrap) {
        wrap = mk('div', 'th-ct-trigger-wrap');
        const titleEl = commentGroup.querySelector('.title');
        if (titleEl && titleEl.nextSibling) commentGroup.insertBefore(wrap, titleEl.nextSibling);
        else commentGroup.insertBefore(wrap, textarea);
      }

      const statusLabel = getSelectedStatus(card);
      const group = findTemplateGroup(statusLabel);
      const existingBtn = wrap.querySelector('.th-ct-trigger-btn');

      if (group && !existingBtn) {
        const btn = mk('button', 'th-ct-trigger-btn');
        btn.type = 'button';
        btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg> Добавить шаблонный комментарий`;
        btn.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          // Свежий поиск на момент клика, а не на момент вставки кнопки —
          // статус мог смениться, пока форма была открыта.
          const freshCard = getOpenTicketCard();
          if (!freshCard) return;
          const freshStatus = getSelectedStatus(freshCard);
          const freshGroup = findTemplateGroup(freshStatus);
          if (!freshGroup) return;
          const freshCommentGroup = findGroupIn(freshCard, CFG.commentField);
          const freshTextarea = freshCommentGroup && freshCommentGroup.querySelector('textarea');
          if (!freshTextarea) return;
          showModal(freshGroup, freshStatus, freshTextarea);
        });
        wrap.insertBefore(btn, wrap.firstChild);
      } else if (!group && existingBtn) {
        existingBtn.remove();
      }
    }

    updateTriggerButton();
    new MutationObserver(updateTriggerButton).observe(document.body, { childList: true, subtree: true });

    log('Шаблонные комментарии для Change ticket включены');
  }

  // ==================================================================
  // 11. ОБМЕН СОХРАНЁННЫМИ ФИЛЬТРАМИ
  // ==================================================================

  // Сайт хранит сохранённые фильтры на сервере, по пользователю и странице.
  // Поделиться ими штатно нельзя — коллеге приходится заново выставлять
  // все поля. Здесь фильтр берётся из того же списка, что видит окно
  // «Saved filters», упаковывается в текстовый код, а у коллеги сохраняется
  // тем же запросом, которым сайт сохраняет фильтр по кнопке «Save filter».
  // В фильтре лежат внутренние номера (агентов, отделов, статусов) и набор
  // колонок, поэтому язык сайта у отправителя и получателя роли не играет.
  function initFilterShare() {
    const CFG = CONFIG.filterShare;

    addStyle('th-helper-filtershare-style', `
      .th-fs-open-btn svg { display: block; }

      #th-fs-overlay {
        position: fixed;
        inset: 0;
        z-index: 999999;
        background: rgba(0,0,0,0.5);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        box-sizing: border-box;
      }
      #th-fs-modal {
        width: 520px;
        max-width: 100%;
        max-height: 90vh;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        background: ${T.bg};
        border: 1px solid ${T.border};
        border-radius: 10px;
        box-shadow: ${T.shadow};
        font-family: "Open Sans", Tahoma, Arial, sans-serif;
        font-size: 12px;
        color: ${T.text};
      }
      #th-fs-header {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 12px 16px;
        background: linear-gradient(135deg, ${ACCENT} 0%, ${ACCENT_HOVER} 100%);
        flex-shrink: 0;
      }
      #th-fs-header-icon {
        width: 26px; height: 26px;
        border-radius: 6px;
        background: rgba(255,255,255,0.2);
        display: flex; align-items: center; justify-content: center;
        flex-shrink: 0;
      }
      #th-fs-header-text { flex: 1; min-width: 0; }
      #th-fs-title { font-size: 13px; font-weight: 700; color: #fff; line-height: 1.3; }
      #th-fs-subtitle {
        font-size: 10.5px; color: rgba(255,255,255,0.8); margin-top: 2px;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      #th-fs-close {
        border: none; background: transparent; color: rgba(255,255,255,0.85);
        font-size: 18px; line-height: 1; cursor: pointer; padding: 0 4px;
      }
      #th-fs-close:hover { color: #fff; }

      .th-fs-tabs { display: flex; border-bottom: 1px solid ${T.border}; flex-shrink: 0; }
      .th-fs-tab {
        flex: 1; padding: 9px 12px; border: none; border-bottom: 2px solid transparent;
        background: ${T.panel}; color: ${T.textDim};
        font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
      }
      .th-fs-tab.active { background: ${T.bg}; color: ${ACCENT}; border-bottom-color: ${ACCENT}; }

      .th-fs-pane {
        display: none; flex-direction: column; gap: 10px;
        padding: 14px 16px; overflow-y: auto; min-height: 0;
      }
      .th-fs-pane.active { display: flex; }
      .th-fs-hint { color: ${T.textDim}; font-size: 11px; line-height: 1.5; }
      .th-fs-state { color: ${T.textDim}; font-style: italic; }
      .th-fs-error, .th-fs-ok, .th-fs-warn {
        padding: 8px 11px; border-radius: 6px; font-size: 11px; line-height: 1.5;
      }
      .th-fs-error { background: rgba(226,75,74,0.08); border: 1px solid rgba(226,75,74,0.35); color: #E24B4A; }
      .th-fs-ok { background: rgba(63,185,80,0.10); border: 1px solid rgba(63,185,80,0.40); color: #3fb950; }
      .th-fs-warn { background: rgba(217,119,6,0.08); border: 1px solid rgba(217,119,6,0.35); color: #D97706; }

      .th-fs-selectall {
        display: flex; align-items: center; gap: 8px;
        color: ${T.textDim}; font-size: 11px; cursor: pointer;
      }
      .th-fs-list {
        display: flex; flex-direction: column;
        border: 1px solid ${T.border}; border-radius: 7px;
        max-height: 300px; overflow-y: auto;
      }
      .th-fs-item {
        display: flex; align-items: flex-start; gap: 8px;
        padding: 7px 10px; border-bottom: 1px solid ${T.border};
      }
      .th-fs-item:last-child { border-bottom: none; }
      label.th-fs-item { cursor: pointer; }
      .th-fs-item.disabled { opacity: .55; cursor: default; }
      .th-fs-item input[type=checkbox] { margin: 2px 0 0; flex-shrink: 0; cursor: pointer; }
      .th-fs-item-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
      .th-fs-item-name { font-weight: 600; color: ${T.textStrong}; word-break: break-word; }
      .th-fs-item-meta { color: ${T.textDim}; font-size: 10.5px; }
      .th-fs-item-warn { color: #D97706; font-size: 10.5px; }
      .th-fs-name-inp {
        width: 100%; box-sizing: border-box; padding: 4px 8px;
        border: 1px solid ${T.border}; border-radius: 5px; outline: none;
        background: ${T.bg}; color: ${T.textStrong};
        font-family: inherit; font-size: 12px; font-weight: 600;
      }
      .th-fs-name-inp:focus { border-color: ${ACCENT}; }

      .th-fs-code {
        width: 100%; box-sizing: border-box; min-height: 90px; padding: 8px 10px;
        border: 1px solid ${T.border}; border-radius: 6px; outline: none; resize: vertical;
        background: ${T.panel}; color: ${T.text};
        font-family: Consolas, "Courier New", monospace; font-size: 11px; word-break: break-all;
      }
      .th-fs-code:focus { border-color: ${ACCENT}; }

      .th-fs-actions { display: flex; justify-content: flex-end; gap: 8px; }
      .th-fs-primary {
        padding: 6px 18px; border-radius: 6px; border: none;
        background: ${ACCENT}; color: #fff;
        font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
      }
      .th-fs-primary:hover:not(:disabled) { background: ${ACCENT_HOVER}; }
      .th-fs-primary:disabled { opacity: .45; cursor: default; }
      .th-fs-results { display: flex; flex-direction: column; gap: 3px; font-size: 11px; }
      .th-fs-res-ok { color: #3fb950; }
      .th-fs-res-err { color: #E24B4A; }
    `);

    function mk(tag, cls, text) {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text !== undefined) e.textContent = text;
      return e;
    }

    function plural(n, forms) {
      const n10 = n % 10, n100 = n % 100;
      if (n10 === 1 && n100 !== 11) return forms[0];
      if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
      return forms[2];
    }
    const FILTER_FORMS = ['фильтр', 'фильтра', 'фильтров'];

    const REPORT_ID_RE = /^[0-9a-f]{32}$/;

    // ── Страница и её reportId ────────────────────────────────────────

    function currentReport() {
      const m = location.pathname.match(/\/backoffice\/([^/?#]+)/i);
      const known = m && CFG.reports[m[1].toLowerCase()];
      if (known) return { id: known.id, label: known.label };

      // Запасной путь: report_id в ссылках на файлы основной таблицы.
      // Окна сайта (например, «История тикета») пропускаем — у них свой номер.
      const counts = {};
      document.querySelectorAll('a[href*="report_id="]').forEach(a => {
        if (a.closest('.modal_wrap')) return;
        const mm = (a.getAttribute('href') || '').match(/report_id=([0-9a-f]{32})/i);
        if (mm) {
          const id = mm[1].toLowerCase();
          counts[id] = (counts[id] || 0) + 1;
        }
      });
      const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
      return best ? { id: best, label: document.title || 'эта страница' } : null;
    }

    function reportLabel(id) {
      const known = Object.values(CFG.reports).find(r => r.id === id);
      return known ? known.label : `страница ${id.slice(0, 8)}…`;
    }

    // ── Запросы к сайту ───────────────────────────────────────────────

    // Только плоский объект: значения — строки, числа, true/false, null или
    // массивы из них. Ровно так выглядят все фильтры сайта; всё остальное
    // в чужом коде не пропускаем дальше, чем до сообщения об ошибке.
    function isPlainForm(form) {
      if (!form || typeof form !== 'object' || Array.isArray(form)) return false;
      const scalar = v => v === null || ['string', 'number', 'boolean'].includes(typeof v);
      return Object.keys(form).every(k => {
        const v = form[k];
        return scalar(v) || (Array.isArray(v) && v.every(scalar));
      });
    }

    async function loadFilters(reportId) {
      const json = await postSiteJson(CFG.getUrl, { reportId });
      if (!json || json.success !== true || !Array.isArray(json.data)) {
        throw new Error('сервер не отдал список фильтров');
      }
      return json.data.map(row => {
        let form = null;
        try {
          form = typeof row.FilterParam === 'string' ? JSON.parse(row.FilterParam) : row.FilterParam;
        } catch (err) { /* не читается — ниже станет null */ }
        return { id: row.id, name: String(row.FilterName || ''), form: isPlainForm(form) ? form : null };
      });
    }

    async function saveFilter(reportId, name, form) {
      const json = await postSiteJson(CFG.saveUrl, { reportId, filterName: name, form });
      if (!json || json.success !== true) {
        throw new Error((json && json.message) || 'сервер не подтвердил сохранение');
      }
    }

    // ── Код: JSON → gzip → base64 ─────────────────────────────────────

    function bytesToBase64(bytes) {
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(s);
    }

    function base64ToBytes(b64) {
      const s = atob(b64);
      const out = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
      return out;
    }

    async function pipeBytes(bytes, transform) {
      const stream = new Blob([bytes]).stream().pipeThrough(transform);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    // z: — сжатый код, b: — без сжатия. Сжатие делает код в несколько раз
    // короче (в фильтрах много одинаковых кусков, например список колонок),
    // а если браузер его не умеет — код просто длиннее.
    async function encodeCode(filters) {
      const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, filters }));
      if (typeof CompressionStream === 'function') {
        try {
          return `${CFG.codePrefix}z:${bytesToBase64(await pipeBytes(bytes, new CompressionStream('gzip')))}`;
        } catch (err) {
          log('Не удалось сжать код фильтров, отдаём без сжатия', err);
        }
      }
      return `${CFG.codePrefix}b:${bytesToBase64(bytes)}`;
    }

    function validatePayload(payload) {
      if (!payload || payload.v !== 1 || !Array.isArray(payload.filters) || payload.filters.length === 0) {
        throw new Error('в коде нет фильтров');
      }
      if (payload.filters.length > CFG.maxFilters) {
        throw new Error(`в коде слишком много фильтров (${payload.filters.length})`);
      }
      return payload.filters.map((f, i) => {
        if (!f || typeof f.name !== 'string' || !REPORT_ID_RE.test(String(f.reportId)) || !isPlainForm(f.form)) {
          throw new Error(`фильтр №${i + 1} в коде повреждён`);
        }
        return { name: f.name.trim().slice(0, 200) || `Фильтр ${i + 1}`, reportId: f.reportId, form: f.form };
      });
    }

    async function decodeCode(text) {
      // Мессенджеры любят переносить длинные строки — пробелы и переносы
      // внутри кода просто выбрасываем
      const clean = String(text || '').replace(/\s+/g, '');
      const at = clean.indexOf(CFG.codePrefix);
      if (at === -1) throw new Error(`это не код фильтров — он начинается с ${CFG.codePrefix}`);
      const m = clean.slice(at + CFG.codePrefix.length).match(/^([zb]):([A-Za-z0-9+/]+=*)/);
      if (!m) throw new Error('код обрезан или повреждён — скопируйте его целиком');

      let bytes;
      try {
        bytes = base64ToBytes(m[2]);
      } catch (err) {
        throw new Error('код обрезан или повреждён — скопируйте его целиком');
      }
      if (m[1] === 'z') {
        if (typeof DecompressionStream !== 'function') {
          throw new Error('этот браузер не умеет распаковывать код — обновите браузер');
        }
        try {
          bytes = await pipeBytes(bytes, new DecompressionStream('gzip'));
        } catch (err) {
          throw new Error('код обрезан или повреждён — скопируйте его целиком');
        }
      }

      let payload;
      try {
        payload = JSON.parse(new TextDecoder().decode(bytes));
      } catch (err) {
        throw new Error('код обрезан или повреждён — скопируйте его целиком');
      }
      return validatePayload(payload);
    }

    // ── Описание фильтра одной строкой ────────────────────────────────

    const SUMMARY_FIELDS = [
      ['idStatusUser', 'Статусы'],
      ['externalStatus', 'Внешние статусы'],
      ['internalStatus', 'Внутр. статусы'],
      ['requestTypeIds', 'Типы тикета'],
      ['departments', 'Отделы'],
      ['agentId', 'Агенты'],
      ['subAgentId', 'Субагенты'],
      ['countryIds', 'Страны'],
      ['refIds', 'Рефералы'],
      ['topicId', 'Темы'],
      ['subTopicId', 'Подтемы'],
      ['adminSelect', 'Админы'],
      ['currency', 'Валюты'],
      ['epayTransactionStatus', 'Статусы депозитов'],
      ['withdrawalTransactionStatus', 'Статусы выводов'],
      ['savedColumns', 'Колонки'],
    ];

    function summarize(form) {
      const parts = [];
      SUMMARY_FIELDS.forEach(([key, label]) => {
        const v = form[key];
        if (Array.isArray(v) && v.length) parts.push(`${label} ${v.length}`);
      });
      if (form.isVip === true) parts.push('VIP');
      if (form.myTickets === true) parts.push('Мои тикеты');
      return parts.join(' · ') || 'без условий';
    }

    function uniqueName(name, taken) {
      if (!taken.has(name)) return name;
      for (let i = 2; ; i++) {
        const candidate = `${name} (${i})`;
        if (!taken.has(candidate)) return candidate;
      }
    }

    // ── Вкладка «Поделиться» ─────────────────────────────────────────

    function buildSharePane(pane, report) {
      if (!report) {
        pane.appendChild(mk('div', 'th-fs-error', 'Не удалось понять, к какой странице относятся фильтры. Откройте список тикетов и попробуйте ещё раз.'));
        return;
      }

      pane.appendChild(mk('div', 'th-fs-hint',
        'Отметьте фильтры, которыми хотите поделиться, и отправьте код коллеге в любом чате. ' +
        'У коллеги они появятся в «Saved filters» вместе с набором колонок.'));

      const state = mk('div', 'th-fs-state', 'Загрузка списка…');
      pane.appendChild(state);

      const selectAllLabel = mk('label', 'th-fs-selectall');
      const selectAll = mk('input'); selectAll.type = 'checkbox';
      selectAllLabel.appendChild(selectAll);
      selectAllLabel.appendChild(document.createTextNode('Выбрать все'));
      const list = mk('div', 'th-fs-list');
      const actions = mk('div', 'th-fs-actions');
      const copyBtn = mk('button', 'th-fs-primary', 'Скопировать код');
      copyBtn.type = 'button';
      copyBtn.disabled = true;
      actions.appendChild(copyBtn);
      const result = mk('div');
      result.style.cssText = 'display:flex;flex-direction:column;gap:8px;';

      let rows = [];

      function update() {
        const usable = rows.filter(r => r.filter.form);
        const n = usable.filter(r => r.box.checked).length;
        copyBtn.disabled = n === 0;
        copyBtn.textContent = n ? `Скопировать код (${n})` : 'Скопировать код';
        selectAll.checked = usable.length > 0 && n === usable.length;
        selectAll.indeterminate = n > 0 && n < usable.length;
      }

      selectAll.addEventListener('change', () => {
        rows.forEach(r => { if (r.filter.form) r.box.checked = selectAll.checked; });
        update();
      });

      copyBtn.addEventListener('click', async () => {
        const chosen = rows.filter(r => r.filter.form && r.box.checked).map(r => r.filter);
        if (!chosen.length) return;
        copyBtn.disabled = true;
        const code = await encodeCode(chosen.map(f => ({ name: f.name, reportId: report.id, form: f.form })));
        await copyText(code);
        result.innerHTML = '';
        result.appendChild(mk('div', 'th-fs-ok',
          `Код скопирован: ${chosen.length} ${plural(chosen.length, FILTER_FORMS)}, ${code.length} символов. ` +
          'Отправьте его коллеге целиком — у него кнопка «Обмен фильтрами» → «Добавить по коду».'));
        const box = mk('textarea', 'th-fs-code th-fs-share-code');
        box.readOnly = true;
        box.value = code;
        box.addEventListener('focus', () => box.select());
        result.appendChild(box);
        update();
      });

      loadFilters(report.id).then(filters => {
        if (!filters.length) {
          state.textContent = 'На этой странице у вас пока нет сохранённых фильтров.';
          return;
        }
        state.remove();
        rows = filters.map(filter => {
          const item = mk('label', 'th-fs-item' + (filter.form ? '' : ' disabled'));
          const box = mk('input'); box.type = 'checkbox';
          box.disabled = !filter.form;
          box.addEventListener('change', update);
          const main = mk('div', 'th-fs-item-main');
          main.appendChild(mk('div', 'th-fs-item-name', filter.name || '(без имени)'));
          main.appendChild(mk('div', 'th-fs-item-meta',
            filter.form ? summarize(filter.form) : 'Не удалось прочитать этот фильтр — пропускаем'));
          item.appendChild(box);
          item.appendChild(main);
          list.appendChild(item);
          return { filter, box };
        });
        pane.appendChild(selectAllLabel);
        pane.appendChild(list);
        pane.appendChild(actions);
        pane.appendChild(result);
        update();
      }).catch(err => {
        state.className = 'th-fs-error';
        state.textContent = `Не удалось загрузить сохранённые фильтры: ${err.message}`;
      });
    }

    // ── Вкладка «Добавить по коду» ────────────────────────────────────

    function buildImportPane(pane) {
      pane.appendChild(mk('div', 'th-fs-hint',
        'Вставьте код, который прислал коллега. Фильтры сохранятся в ваши «Saved filters» — ' +
        'заполнять поля вручную не нужно. Имя каждого фильтра можно поменять перед сохранением.'));

      const input = mk('textarea', 'th-fs-code th-fs-import-code');
      input.placeholder = `${CFG.codePrefix}…`;
      pane.appendChild(input);

      const status = mk('div');
      const list = mk('div', 'th-fs-list');
      const actions = mk('div', 'th-fs-actions');
      const addBtn = mk('button', 'th-fs-primary', 'Добавить');
      addBtn.type = 'button';
      addBtn.disabled = true;
      actions.appendChild(addBtn);
      const results = mk('div', 'th-fs-results');
      [status, list, actions, results].forEach(el => pane.appendChild(el));
      list.style.display = 'none';

      let rows = [];
      let takenByReport = {};
      let token = 0;
      let timer = null;

      function setStatus(cls, text) {
        status.className = cls || '';
        status.textContent = text || '';
      }

      function updateAddBtn() {
        const n = rows.filter(r => r.box.checked).length;
        addBtn.disabled = n === 0;
        addBtn.textContent = n ? `Добавить ${n} ${plural(n, FILTER_FORMS)}` : 'Добавить';
      }

      async function preview() {
        const my = ++token;
        rows = [];
        list.innerHTML = '';
        list.style.display = 'none';
        results.innerHTML = '';
        addBtn.disabled = true;
        addBtn.textContent = 'Добавить';

        const text = input.value.trim();
        if (!text) { setStatus('', ''); return; }

        let filters;
        try {
          filters = await decodeCode(text);
        } catch (err) {
          if (my === token) setStatus('th-fs-error', `Код не подошёл: ${err.message}.`);
          return;
        }
        if (my !== token) return;

        // Имена уже сохранённых фильтров — чтобы не затереть свой фильтр
        // с тем же именем, совпадающие имена получают номер « (2)».
        setStatus('th-fs-state', 'Проверяю, нет ли у вас фильтров с такими же именами…');
        const ids = [...new Set(filters.map(f => f.reportId))];
        const taken = {};
        let checkFailed = false;
        await Promise.all(ids.map(async id => {
          try {
            taken[id] = new Set((await loadFilters(id)).map(f => f.name));
          } catch (err) {
            taken[id] = new Set();
            checkFailed = true;
          }
        }));
        if (my !== token) return;
        takenByReport = taken;

        if (checkFailed) {
          setStatus('th-fs-warn', 'Не удалось проверить имена ваших фильтров — если у вас уже есть фильтр с таким же именем, проверьте его после сохранения.');
        } else {
          setStatus('th-fs-state', `В коде ${filters.length} ${plural(filters.length, FILTER_FORMS)}.`);
        }

        const proposedTaken = {};
        ids.forEach(id => { proposedTaken[id] = new Set(taken[id]); });

        rows = filters.map(filter => {
          const proposed = uniqueName(filter.name, proposedTaken[filter.reportId]);
          proposedTaken[filter.reportId].add(proposed);

          const item = mk('div', 'th-fs-item');
          const box = mk('input'); box.type = 'checkbox';
          box.checked = true;
          box.addEventListener('change', updateAddBtn);
          const main = mk('div', 'th-fs-item-main');
          const nameInp = mk('input', 'th-fs-name-inp');
          nameInp.type = 'text';
          nameInp.value = proposed;
          main.appendChild(nameInp);
          main.appendChild(mk('div', 'th-fs-item-meta', `${reportLabel(filter.reportId)} · ${summarize(filter.form)}`));
          if (proposed !== filter.name) {
            main.appendChild(mk('div', 'th-fs-item-warn', `У вас уже есть фильтр «${filter.name}» — этот сохранится под новым именем.`));
          }
          item.appendChild(box);
          item.appendChild(main);
          list.appendChild(item);
          return { filter, box, nameInp };
        });
        list.style.display = '';
        updateAddBtn();
      }

      input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(preview, 250);
      });

      addBtn.addEventListener('click', async () => {
        const chosen = rows.filter(r => r.box.checked);
        if (!chosen.length) return;
        const myToken = token;
        addBtn.disabled = true;
        input.disabled = true;
        results.innerHTML = '';
        let ok = 0;

        for (let i = 0; i < chosen.length; i++) {
          if (i > 0 && CFG.saveDelay > 0) await new Promise(r => setTimeout(r, CFG.saveDelay));
          if (myToken === token) addBtn.textContent = `Сохраняю ${i + 1} из ${chosen.length}…`;
          const f = chosen[i].filter;
          const taken = takenByReport[f.reportId] || new Set();
          let name = chosen[i].nameInp.value.trim() || f.name;
          // Имя могли поправить руками на уже занятое — проверяем ещё раз
          if (taken.has(name)) name = uniqueName(name, taken);
          try {
            await saveFilter(f.reportId, name, f.form);
            taken.add(name);
            ok++;
            results.appendChild(mk('div', 'th-fs-res-ok', `✓ «${name}» — ${reportLabel(f.reportId)}`));
          } catch (err) {
            results.appendChild(mk('div', 'th-fs-res-err', `✗ «${name}»: ${err.message}`));
          }
        }

        input.disabled = false;
        if (myToken !== token) return;
        rows.forEach(r => { r.box.disabled = true; r.nameInp.disabled = true; });
        addBtn.textContent = 'Готово';
        const summary = mk('div', ok === chosen.length ? 'th-fs-ok' : 'th-fs-warn',
          `Добавлено ${ok} из ${chosen.length}. Новые фильтры уже в списке «Saved filters» — откройте его, чтобы применить.`);
        results.appendChild(summary);
      });
    }

    // ── Окно ──────────────────────────────────────────────────────────

    function closeModal() {
      const el = document.getElementById('th-fs-overlay');
      if (el) el.remove();
    }

    function openModal(tab) {
      closeModal();
      const report = currentReport();

      const overlay = mk('div'); overlay.id = 'th-fs-overlay';
      const modal = mk('div'); modal.id = 'th-fs-modal';
      overlay.appendChild(modal);
      overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });

      const header = mk('div'); header.id = 'th-fs-header';
      const iconWrap = mk('div'); iconWrap.id = 'th-fs-header-icon';
      iconWrap.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/></svg>`;
      const headerText = mk('div'); headerText.id = 'th-fs-header-text';
      const title = mk('div', '', 'Обмен фильтрами'); title.id = 'th-fs-title';
      const subtitle = mk('div', '', report ? report.label : ''); subtitle.id = 'th-fs-subtitle';
      headerText.appendChild(title);
      headerText.appendChild(subtitle);
      const closeBtn = mk('button', '', '×'); closeBtn.id = 'th-fs-close'; closeBtn.type = 'button';
      closeBtn.setAttribute('aria-label', 'Закрыть');
      closeBtn.addEventListener('click', closeModal);
      header.appendChild(iconWrap);
      header.appendChild(headerText);
      header.appendChild(closeBtn);
      modal.appendChild(header);

      const tabs = mk('div', 'th-fs-tabs');
      const shareTab = mk('button', 'th-fs-tab', 'Поделиться'); shareTab.type = 'button';
      const importTab = mk('button', 'th-fs-tab', 'Добавить по коду'); importTab.type = 'button';
      tabs.appendChild(shareTab);
      tabs.appendChild(importTab);
      modal.appendChild(tabs);

      const sharePane = mk('div', 'th-fs-pane th-fs-pane-share');
      const importPane = mk('div', 'th-fs-pane th-fs-pane-import');
      modal.appendChild(sharePane);
      modal.appendChild(importPane);

      function activate(which) {
        shareTab.classList.toggle('active', which === 'share');
        importTab.classList.toggle('active', which === 'import');
        sharePane.classList.toggle('active', which === 'share');
        importPane.classList.toggle('active', which === 'import');
      }
      shareTab.addEventListener('click', () => activate('share'));
      importTab.addEventListener('click', () => activate('import'));

      buildSharePane(sharePane, report);
      buildImportPane(importPane);
      activate(tab === 'import' ? 'import' : 'share');

      document.body.appendChild(overlay);
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.getElementById('th-fs-overlay')) closeModal();
    });

    // ── Кнопка рядом с «Saved filters» ────────────────────────────────

    // Кнопку сайта ищем по иконке, а не по подписи — подпись зависит от
    // языка сайта. Окна сайта пропускаем: там такой кнопки быть не должно.
    function findSavedFiltersButton() {
      for (const icon of document.querySelectorAll('.fa-sliders-h')) {
        if (icon.closest('.modal_wrap, #th-fs-overlay')) continue;
        const btn = icon.closest('button');
        if (btn) return btn;
      }
      return null;
    }

    function ensureButton() {
      const savedBtn = findSavedFiltersButton();
      if (!savedBtn || !savedBtn.parentElement) return;
      if (savedBtn.parentElement.querySelector('.th-fs-open-btn')) return;

      const btn = mk('button', 'btn btn-success th-fs-open-btn');
      btn.type = 'button';
      btn.title = 'Обмен фильтрами: поделиться кодом или добавить фильтры коллеги';
      btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/></svg>`;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openModal();
      });
      savedBtn.after(document.createTextNode(' '), btn);
    }

    ensureButton();
    new MutationObserver(ensureButton).observe(document.body, { childList: true, subtree: true });

    log('Обмен сохранёнными фильтрами включён');
  }

  // ==================================================================
  // 12. КОПИРОВАНИЕ СТОЛБЦА ЦЕЛИКОМ
  // ==================================================================

  // При наведении на заголовок столбца появляется кнопка; клик копирует
  // значения этого столбца из всех строк текущей страницы, по одному
  // в строке. Кнопка — отдельный элемент поверх заголовка, а не внутри
  // него: заголовки сайта перетаскиваются и сортируют таблицу по клику,
  // и чужой элемент внутри них мешал бы и тому, и другому.
  function initColumnCopy() {
    const CFG = CONFIG.columnCopy;

    addStyle('th-helper-colcopy-style', `
      #th-colcopy-btn {
        position: fixed;
        z-index: 100000;
        display: none;
        align-items: center;
        gap: 4px;
        height: 22px;
        padding: 0 7px;
        border: none;
        border-radius: 5px;
        background: ${ACCENT};
        color: #fff;
        font: 600 11px/1 "Open Sans", Tahoma, Arial, sans-serif;
        white-space: nowrap;
        cursor: pointer;
        box-shadow: ${T.shadow};
      }
      #th-colcopy-btn.show { display: inline-flex; }
      #th-colcopy-btn:hover { background: ${ACCENT_HOVER}; }
      #th-colcopy-btn.th-colcopy-done { background: #3fb950; }
      #th-colcopy-btn.th-colcopy-empty { background: ${T.textDim}; }
      #th-colcopy-btn svg { flex-shrink: 0; }
    `);

    const ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'th-colcopy-btn';
    document.body.appendChild(btn);

    let currentTh = null;
    let hideTimer = null;
    let doneTimer = null;

    function headerName(th) {
      return th.textContent.replace(/\s+/g, ' ').trim();
    }

    function setIdle() {
      btn.className = 'show';
      btn.innerHTML = ICON;
      btn.title = currentTh
        ? `Скопировать все значения столбца «${headerName(currentTh)}» с этой страницы`
        : '';
    }

    // Кнопка стоит прямо над заголовком, у его правого края — внутри
    // узкого заголовка она закрывала бы название столбца. Если сверху
    // нет места (заголовок у края окна), встаёт внутрь, по центру.
    // Ширина кнопки меняется с надписью, поэтому считаем после каждой смены.
    function place() {
      if (!currentTh || !currentTh.isConnected) return;
      const r = currentTh.getBoundingClientRect();
      const w = btn.offsetWidth;
      const h = btn.offsetHeight;
      const left = Math.max(4, Math.min(r.right - w, window.innerWidth - w - 4));
      const above = r.top - h;
      const top = above >= 4 ? above : r.top + (r.height - h) / 2;
      btn.style.left = `${left}px`;
      btn.style.top = `${top}px`;
    }

    function hide() {
      clearTimeout(doneTimer);
      btn.className = '';
      currentTh = null;
    }

    // Заголовок таблицы с данными: th в thead, и у таблицы есть строки.
    // Таблица окна «История тикета» без thead сюда не попадает.
    function dataHeader(el) {
      const th = el.closest('thead th');
      if (!th) return null;
      const table = th.closest('table');
      if (!table || !table.tBodies.length || !table.tBodies[0].rows.length) return null;
      return th;
    }

    // Значения столбца по строкам текущей страницы, в порядке таблицы.
    // Ячейки со ссылками и кнопками (Ticket history, файлы) не копируются —
    // как и при копировании одной ячейки; пустые пропускаются.
    function columnValues(th) {
      const table = th.closest('table');
      const idx = th.cellIndex;
      const values = [];
      let empty = 0;
      let withLinks = 0;
      Array.from(table.tBodies).forEach(body => {
        Array.from(body.rows).forEach(row => {
          const cell = row.cells[idx];
          // Строка-заглушка вроде «нет данных» с одной ячейкой на всю ширину
          if (!cell || cell.tagName !== 'TD' || cell.colSpan > 1) return;
          if (cell.querySelector('a, button')) { withLinks++; return; }
          const value = cell.textContent.replace(/\s+/g, ' ').trim();
          if (value) values.push(value);
          else empty++;
        });
      });
      return { values, empty, withLinks };
    }

    function flash(cls, html, title) {
      clearTimeout(doneTimer);
      btn.className = `show ${cls}`;
      btn.innerHTML = html;
      btn.title = title;
      place();
      doneTimer = setTimeout(() => {
        if (!currentTh) return;
        setIdle();
        place();
      }, CFG.doneDuration);
    }

    document.addEventListener('mouseover', e => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      if (target === btn || btn.contains(target)) {
        clearTimeout(hideTimer);
        return;
      }
      const th = dataHeader(target);
      if (th) {
        clearTimeout(hideTimer);
        if (th !== currentTh) {
          currentTh = th;
          setIdle();
        }
        place();
        return;
      }
      if (currentTh) {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(hide, CFG.hideDelay);
      }
    });

    // Таблица прокручивается и вбок, и вместе со страницей — кнопка
    // осталась бы висеть над чужим заголовком
    window.addEventListener('scroll', () => { if (currentTh) hide(); }, true);

    // Нажатие не должно доходить до сайта: ни начинать перетаскивание
    // столбца, ни сортировать таблицу
    btn.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      if (!currentTh || !currentTh.isConnected) { hide(); return; }
      const name = headerName(currentTh);
      const { values, empty, withLinks } = columnValues(currentTh);
      if (!values.length) {
        flash('th-colcopy-empty', 'Нечего копировать',
          withLinks ? `В столбце «${name}» ссылки и кнопки — их значения не копируются` : `Столбец «${name}» пуст`);
        return;
      }
      const notes = [];
      if (empty) notes.push(`пустых пропущено: ${empty}`);
      if (withLinks) notes.push(`со ссылками пропущено: ${withLinks}`);
      copyText(values.join(CFG.separator)).then(() => {
        flash('th-colcopy-done', `✓ Скопировано: ${values.length}${empty ? ` · пустых: ${empty}` : ''}`,
          `«${name}»: скопировано ${values.length}${notes.length ? ` (${notes.join(', ')})` : ''}`);
        log(`Столбец «${name}» скопирован:`, values.length, notes.join(', '));
      });
    });

    log('Копирование столбца включено');
  }

  // ==================================================================
  // ТИП ТИКЕТА И SEND-ME-PAY — ОБЩЕЕ ДЛЯ СКРИНА ТРАНЗАКЦИИ И КОШЕЛЬКА
  // ==================================================================

  // Тип тикета (депозит или вывод, SMP или нет) — поля idTypePayment и
  // requestTypeName списка тикетов. Тип не меняется — запоминаем на всё
  // время страницы. Запрос тот же, что делает страница тикетов при поиске
  // по Ticket ID (CONFIG.txScreen.ticketUrl). Сбой запроса не мешает:
  // тип просто остаётся неизвестным (known: false).
  const NO_TICKET_INFO = { type: null, smp: false, known: false };
  const ticketInfos = new Map();   // ticketId → Promise<{ type, smp, known }>

  function isSmpTicketType(text) {
    const t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim().toUpperCase();
    return !!t && CONFIG.smp.ticketTypes.some(x => String(x).trim().toUpperCase() === t);
  }

  function ticketInfo(ticketId) {
    if (!ticketId) return Promise.resolve(NO_TICKET_INFO);
    if (ticketInfos.has(ticketId)) return ticketInfos.get(ticketId);
    const CFG = CONFIG.txScreen;
    const p = postSiteJson(CFG.ticketUrl, { ...CFG.ticketForm, idTicket: ticketId })
      .then(json => {
        const rows = json && Array.isArray(json.data) ? json.data : [];
        const row = rows.find(r => String(r.idTicket) === ticketId);
        if (!row) { log('Тип тикета', ticketId, 'не найден'); return NO_TICKET_INFO; }
        const info = {
          type: CFG.ticketTypes[String(row.idTypePayment)] || null,
          smp: isSmpTicketType(row.requestTypeName),
          known: true,
        };
        log('Тип тикета', ticketId, row.idTypePayment, row.requestTypeName, info);
        return info;
      })
      .catch(err => {
        log('Не удалось узнать тип тикета', ticketId, err);
        ticketInfos.delete(ticketId);
        return NO_TICKET_INFO;
      });
    ticketInfos.set(ticketId, p);
    return p;
  }

  // Ключ доступа, который скрипт взял со вкладки send-me-pay (см.
  // initSmpBridge). Нет, испорчен или слишком старый — пусто
  function smpToken() {
    const SMP = CONFIG.smp;
    let saved = null;
    try { saved = JSON.parse(store.get(SMP.tokenKey, '') || 'null'); } catch (err) { saved = null; }
    if (!saved || typeof saved.token !== 'string' || !saved.token) return '';
    if (!(Date.now() - Number(saved.at) < SMP.tokenMaxAge)) return '';
    return saved.token;
  }

  // «Нужно войти в send-me-pay»: ключа нет или его больше не принимают
  function smpLoginError(reason) {
    const err = new Error(reason);
    err.smpLogin = true;
    return err;
  }

  // Запрос к send-me-pay — через GM_xmlhttpRequest: сайт на другом домене,
  // обычный fetch туда не пустит. Ключ просрочен (401/403) — забываем его
  function smpRequest(method, path, body, binary) {
    const SMP = CONFIG.smp;
    return new Promise((resolve, reject) => {
      const token = smpToken();
      if (!token) { reject(smpLoginError('нет ключа доступа send-me-pay')); return; }
      if (typeof GM_xmlhttpRequest !== 'function') { reject(new Error('Tampermonkey не дал сделать запрос к send-me-pay')); return; }
      const headers = { 'Accept': 'application/json, text/plain, */*', ...SMP.headers, 'Authorization': 'Bearer ' + token };
      if (body) headers['Content-Type'] = 'application/json';
      GM_xmlhttpRequest({
        method,
        url: SMP.origin + path,
        headers,
        data: body ? JSON.stringify(body) : undefined,
        responseType: binary ? 'arraybuffer' : undefined,
        timeout: SMP.timeout,
        onload: r => {
          if (r.status === 401 || r.status === 403) {
            store.set(SMP.tokenKey, '');
            reject(smpLoginError('ключ доступа send-me-pay устарел'));
            return;
          }
          if (r.status < 200 || r.status >= 300) { reject(new Error(`send-me-pay ответил ${r.status}`)); return; }
          resolve(r);
        },
        onerror: () => reject(new Error('нет связи с send-me-pay')),
        ontimeout: () => reject(new Error('send-me-pay не ответил вовремя')),
      });
    });
  }

  // Вызов API send-me-pay (JSON-RPC) — возвращает result ответа
  async function smpRpc(method, params) {
    const r = await smpRequest('POST', CONFIG.smp.apiUrl, [{ jsonrpc: '2.0', id: 1, method, params }], false);
    let json;
    try { json = JSON.parse(r.responseText); } catch (err) {
      // Вместо JSON — страница входа: ключ уже не принимают
      throw smpLoginError('send-me-pay ответил не данными');
    }
    const item = Array.isArray(json) ? json[0] : json;
    if (item && item.error) throw new Error(`send-me-pay: ${item.error.message || 'ошибка'}`);
    if (!item || !item.result || typeof item.result !== 'object') throw new Error('неожиданный ответ send-me-pay');
    return item.result;
  }

  // Страница send-me-pay с номером после #: скрипт на send-me-pay сам
  // впишет его в фильтр и нажмёт «Применить» (см. initSmpBridge)
  function smpPageUrl(path, key, value) {
    return `${CONFIG.smp.origin}${path}#${key}=${encodeURIComponent(value)}`;
  }

  // ==================================================================
  // 13. СКРИН ТРАНЗАКЦИИ ПО TRANSACTION ID
  // ==================================================================

  // Скрин, приложенный к транзакции, есть только в отчётах Deposit requests
  // (колонка User info) и Withdrawal requests (Payout confirmation), а у
  // тикета — лишь номер транзакции. Значок рядом с номером делает тот же
  // запрос, что страница отчёта по Apply с ID (в отчёт по типу тикета —
  // депозит или вывод; тип неизвестен — сначала депозиты, потом выводы),
  // достаёт из строки ссылку на файл и отдаёт её превью
  // вложений: окно, Fullscreen и Open in new tab — те же, что у обычных ссылок.
  function initTxScreen() {
    const CFG = CONFIG.txScreen;
    const HEADER = 'transaction id';
    const TICKET_HEADER = CFG.ticketColumn.trim().toLowerCase();
    const TX_ID_RE = /^\d{5,20}$/;
    // Путь к файлу в любом поле строки: у депозита он лежит в dopparam —
    // JSON с полями формы оплаты, где имя поля зависит от платёжки, —
    // у вывода в поле file списком путей
    const FILE_RE = /WebUserDocuments\/[^\s"'<>?#\\]+\.[a-z0-9]{2,5}/gi;
    const STATES = ['th-txs-loading', 'th-txs-ok', 'th-txs-none', 'th-txs-missing', 'th-txs-error', 'th-txs-login'];
    const WHERE = CFG.sources.map(src => src.label).join(', ');

    addStyle('th-helper-txscreen-style', `
      .th-txs-btn {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        margin-left: 6px;
        vertical-align: middle;
        color: ${ACCENT};
        opacity: .55;
        cursor: pointer;
        user-select: none;
        transition: opacity .15s;
      }
      .th-txs-btn:hover, .th-txs-btn.th-txs-ok { opacity: 1; }
      .th-txs-btn svg { display: block; flex-shrink: 0; pointer-events: none; }
      .th-txs-btn.th-txs-loading { animation: th-txs-pulse .7s ease-in-out infinite alternate; }
      .th-txs-btn.th-txs-none, .th-txs-btn.th-txs-missing { color: ${T.textDim}; opacity: .9; }
      .th-txs-btn.th-txs-error { color: #DA3633; opacity: .9; }
      .th-txs-btn.th-txs-login { color: #d97706; opacity: 1; }
      /* Подпись — псевдоэлементом: в textContent ячейки остаётся только
         номер, и копирование ячейки и столбца берёт ровно его */
      .th-txs-btn[data-note]::after {
        content: attr(data-note);
        font-size: 10px;
        font-weight: 600;
        line-height: 1;
        white-space: nowrap;
      }
      @keyframes th-txs-pulse { from { opacity: .2; } to { opacity: 1; } }
    `);

    const ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';

    // ── Запрос к отчёту ───────────────────────────────────────────────

    function todayAt(time) {
      const d = new Date();
      const p = n => String(n).padStart(2, '0');
      return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${time}`;
    }

    // Те же поля, что отправляет форма отчёта; заполнен только ID
    function reportPayload(src, txId) {
      return {
        date_from: todayAt('00:00'),
        date_to: todayAt('23:59'),
        ...src.form,
        id: Number(txId),
      };
    }

    async function fetchRows(src, txId) {
      const json = await postSiteJson(src.url, reportPayload(src, txId));

      // Таблица приходит строкой JSON в поле data: {Success, Value: {Columns, Data}}
      let data = json && json.data;
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch (err) { data = null; }
      }
      const value = data && data.Value;
      if (!value || !Array.isArray(value.Columns) || !Array.isArray(value.Data)) {
        throw new Error((value && value.Error) || (data && data.Error) || 'неожиданный ответ отчёта');
      }
      return value.Data.map(row => {
        const obj = {};
        value.Columns.forEach((col, i) => { obj[col] = row[i]; });
        return obj;
      });
    }

    function extractFiles(row) {
      const found = [];
      Object.values(row).forEach(v => {
        if (typeof v !== 'string') return;
        (v.replace(/\\\//g, '/').match(FILE_RE) || []).forEach(path => {
          if (!found.includes(path)) found.push(path);
        });
      });
      return found;
    }

    // Ссылка того же вида, что ставит страница отчёта: у депозитов
    // /admin/amazon/?url=/WebUserDocuments/...&report_id=...&user_id=...&type=1,
    // у выводов — без «/» в начале пути и без type
    function fileLink(src, path, userId) {
      const parts = [
        'url=' + encodeURIComponent((src.pathPrefix || '') + path).replace(/%2F/gi, '/'),
        'report_id=' + src.reportId,
        'user_id=' + encodeURIComponent(userId),
      ];
      if (src.fileType !== undefined && src.fileType !== null) parts.push('type=' + src.fileType);
      return '/admin/amazon/?' + parts.join('&');
    }

    // ── SMP: скрин вывода на send-me-pay.com ─────────────────────────

    const SMP = CFG.smp;
    const SMP_WHERE = 'send-me-pay';

    const SMP_EXT = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'application/pdf': 'pdf' };

    function smpExt(name, type) {
      const m = /\.([a-z0-9]{2,5})$/i.exec(name || '');
      return m ? m[1].toLowerCase() : (SMP_EXT[String(type || '').toLowerCase()] || 'bin');
    }

    // Файл не открыть простой ссылкой — нужен ключ доступа, поэтому скачиваем
    // его и отдаём превью blob-ссылку. В конце — «#<номер>.<расширение>»:
    // браузер эту часть при загрузке не учитывает, а превью по ней узнаёт,
    // что это картинка
    const smpFiles = new Map();   // confirmationDocumentID → Promise<ссылка>

    function smpDocumentUrl(doc) {
      if (smpFiles.has(doc.id)) return smpFiles.get(doc.id);
      const p = smpRequest('GET', SMP.documentUrl + encodeURIComponent(doc.id), null, true).then(r => {
        const headerType = /^content-type:\s*([^;\r\n]+)/im.exec(r.responseHeaders || '');
        const type = doc.contentType || (headerType && headerType[1].trim()) || 'image/jpeg';
        const url = URL.createObjectURL(new Blob([r.response], { type }));
        return `${url}#${doc.id}.${smpExt(doc.name, type)}`;
      });
      smpFiles.set(doc.id, p);
      p.catch(() => smpFiles.delete(doc.id));
      return p;
    }

    async function findSmpTransaction(txId) {
      try {
        const result = await smpRpc('order.list', {
          limit: 10, offset: 0, filter: { ...SMP.filter, isDeposit: false, externalIDs: [txId] },
        });
        const orders = Array.isArray(result.orders) ? result.orders : null;
        if (!orders) throw new Error('неожиданный ответ send-me-pay');
        const mine = orders.filter(o => String(o && o.externalID) === txId);
        if (!mine.length) return { state: 'missing', where: SMP_WHERE, smp: true };
        const docs = [];
        mine.forEach(o => {
          const d = o.confirmationDocument || {};
          const id = String(o.confirmationDocumentID || d.id || '');
          if (id && !docs.some(x => x.id === id)) docs.push({ id, name: d.name || d.filename || '', contentType: d.contentType || '' });
        });
        log('SMP: ордер', txId, 'файлов подтверждения:', docs.length);
        if (!docs.length) return { state: 'none', source: SMP_WHERE, smp: true };
        const files = await Promise.all(docs.map(smpDocumentUrl));
        return { state: 'ok', files, source: SMP_WHERE, smp: true };
      } catch (err) {
        if (err.smpLogin) return { state: 'login', message: err.message, smp: true };
        throw err;
      }
    }

    // Ключа нет — открываем «Корректировки ордеров»: номер в конце адреса
    // скрипт на send-me-pay сам впишет в фильтр «ID ордера клиента», а на
    // всякий случай номер ещё и в буфере обмена
    function openSmpPage(txId) {
      copyText(txId);
      window.open(smpPageUrl(SMP.pageUrl, 'th-external-id', txId), '_blank', 'noopener');
    }

    async function findTransaction(txId, ticketId) {
      const info = await ticketInfo(ticketId);
      if (info.smp && info.type === 'withdrawal') return findSmpTransaction(txId);
      const type = info.type;
      const sources = type ? CFG.sources.filter(src => src.type === type) : CFG.sources;
      const where = sources.map(src => src.label).join(', ');
      for (const src of sources) {
        const rows = await cachedRows(src, txId);
        const row = rows.find(r => String(r.id) === txId);
        if (!row) continue;
        const files = extractFiles(row).map(path => fileLink(src, path, row[src.userColumn]));
        log('Скрин транзакции', txId, src.label, files);
        return files.length
          ? { state: 'ok', files, source: src.label }
          : { state: 'none', source: src.label };
      }
      return { state: 'missing', where };
    }

    // ── Кэш ответов ──────────────────────────────────────────────────

    // Ответ отчёта по номеру транзакции — общий для всех тикетов с этим
    // номером: второй тикет с той же транзакцией отчёт заново не спрашивает
    const rowsCache = new Map();   // «отчёт|номер» → { at, promise }

    function cachedRows(src, txId) {
      const key = `${src.label}|${txId}`;
      const hit = rowsCache.get(key);
      if (hit && Date.now() - hit.at < CFG.cacheTtl) return hit.promise;
      const promise = fetchRows(src, txId);
      rowsCache.set(key, { at: Date.now(), promise });
      // Ошибку не запоминаем — следующее наведение спросит заново
      promise.catch(() => rowsCache.delete(key));
      return promise;
    }

    // Итог зависит и от тикета (его тип выбирает отчёт), поэтому ключ —
    // номер транзакции вместе с номером тикета
    const results = new Map();   // ключ → { at, res }
    const pending = new Map();   // ключ → Promise

    function keyOf(btn) {
      return `${btn.dataset.txId}|${btn.dataset.ticketId || ''}`;
    }

    function knownResult(key) {
      const hit = results.get(key);
      return hit && Date.now() - hit.at < CFG.cacheTtl ? hit.res : null;
    }

    function lookup(key, txId, ticketId) {
      if (pending.has(key)) return pending.get(key);
      const p = findTransaction(txId, ticketId)
        .catch(err => {
          log('Не удалось найти транзакцию', txId, err);
          return { state: 'error', message: err.message };
        })
        .then(res => {
          pending.delete(key);
          // Ошибку и «нет ключа» не запоминаем: после входа в send-me-pay
          // следующее наведение должно спросить заново
          if (res.state !== 'error' && res.state !== 'login') results.set(key, { at: Date.now(), res });
          else results.delete(key);
          return res;
        });
      pending.set(key, p);
      return p;
    }

    // ── Значок ───────────────────────────────────────────────────────

    function render(btn, res) {
      const txId = btn.dataset.txId;
      btn.classList.remove(...STATES);
      btn.removeAttribute('data-note');
      btn.removeAttribute('data-th-preview-href');
      btn.removeAttribute('data-th-preview-urls');

      if (!res) {
        btn.title = `Скрин транзакции из ${WHERE}`;
      } else if (res.state === 'loading') {
        btn.classList.add('th-txs-loading');
        btn.title = `Ищу транзакцию в ${WHERE}…`;
      } else if (res.state === 'ok') {
        btn.classList.add('th-txs-ok');
        // Отсюда файл берёт превью вложений
        btn.dataset.thPreviewHref = res.files[0];
        btn.dataset.thPreviewUrls = JSON.stringify(res.files);
        if (res.files.length > 1) btn.dataset.note = String(res.files.length);
        // Нативная подсказка налезала бы на окно превью — оставляем её,
        // только если превью выключено и окно не появится
        btn.title = isFeatureEnabled('filePreview')
          ? ''
          : `Открыть скрин транзакции${res.files.length > 1 ? ` (файлов: ${res.files.length})` : ''}`;
      } else if (res.state === 'login') {
        btn.classList.add('th-txs-login');
        btn.dataset.note = 'войти в SMP';
        btn.title = `Скрин этого вывода лежит на send-me-pay, а ${res.message}. `
          + 'Откройте send-me-pay и войдите — скрипт возьмёт ключ с вкладки, и следующее наведение покажет скрин. '
          + 'Клик откроет «Корректировки ордеров» с этим номером (он же скопирован в буфер)';
      } else if (res.state === 'none') {
        btn.classList.add('th-txs-none');
        btn.dataset.note = 'нет файла';
        btn.title = `Транзакция ${txId} есть в ${res.source}, но файла к ней нет`;
      } else if (res.state === 'missing') {
        btn.classList.add('th-txs-missing');
        btn.dataset.note = 'не найдена';
        btn.title = `Транзакции ${txId} нет в ${res.where || WHERE}`;
      } else {
        btn.classList.add('th-txs-error');
        btn.dataset.note = 'ошибка';
        btn.title = `Не удалось проверить: ${res.message}. Наведите ещё раз, чтобы повторить`;
      }
    }

    // Одна транзакция одного тикета может стоять в нескольких строках —
    // обновляем все значки с тем же ключом
    function renderAll(key, res) {
      document.querySelectorAll('.th-txs-btn').forEach(btn => {
        if (keyOf(btn) === key) render(btn, res);
      });
    }

    function check(btn) {
      const key = keyOf(btn);
      const known = knownResult(key);
      if (known) return Promise.resolve(known);
      renderAll(key, { state: 'loading' });
      return lookup(key, btn.dataset.txId, btn.dataset.ticketId || '').then(res => {
        renderAll(key, res);
        return res;
      });
    }

    // Ответ пришёл, пока курсор на значке, — показываем превью сразу, не
    // дожидаясь, пока мышь сдвинется (окно превью открывается по mouseover)
    function showIfHovered(btn, key, res) {
      if (res.state !== 'ok' || !btn.isConnected || keyOf(btn) !== key) return;
      if (btn.matches(':hover')) btn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    }

    function onHover(btn) {
      if (!btn.dataset.txId) return;
      const key = keyOf(btn);
      if (knownResult(key)) return;
      check(btn).then(res => showIfHovered(btn, key, res));
    }

    function onClick(btn) {
      if (!btn.dataset.txId) return;
      const key = keyOf(btn);
      const known = knownResult(key);
      if (known && known.state === 'ok') {
        window.open(known.files[0], '_blank', 'noopener');
        return;
      }
      // Только что показали «войти в SMP» — клик открывает send-me-pay
      if (btn.classList.contains('th-txs-login')) {
        openSmpPage(btn.dataset.txId);
        return;
      }
      check(btn).then(res => {
        if (res.state === 'login') openSmpPage(btn.dataset.txId);
        else showIfHovered(btn, key, res);
      });
    }

    function makeButton() {
      const btn = document.createElement('span');
      btn.className = 'th-txs-btn';
      btn.setAttribute('role', 'button');
      btn.innerHTML = ICON;
      // Клик по значку — не клик по ячейке: копирование ячейки и
      // обработчики строки сайта его не получают
      btn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        onClick(btn);
      });
      btn.addEventListener('dblclick', e => e.stopPropagation());
      return btn;
    }

    // ── Поиск столбца и расстановка значков ──────────────────────────

    // Шапка бывает и в <thead>, и в <tr class="table-head"> (окно «История
    // тикета» собрано без <thead>) — ищем в обоих местах
    function columnIndex(table, header) {
      const th = Array.from(table.querySelectorAll('tr.table-head th, thead th'))
        .find(h => h.textContent.replace(/\s+/g, ' ').trim().toLowerCase() === header);
      return th ? th.cellIndex : -1;
    }

    // Номер тикета из той же строки; нет столбца или в ячейке не номер —
    // пустая строка, тогда тип тикета не запрашивается
    function rowTicketId(row, idx) {
      const cell = idx < 0 ? null : row.cells[idx];
      const text = cell ? cell.textContent.replace(/\s+/g, '') : '';
      return /^\d{3,20}$/.test(text) ? text : '';
    }

    // Значок ставится в конец ячейки, а номер транзакции и тикета сайт
    // может переписать в той же строке (пагинация, новый фильтр) — поэтому
    // на каждом проходе сверяем их со значком
    function processTable(table) {
      const idx = columnIndex(table, HEADER);
      if (idx < 0) return;
      const ticketIdx = columnIndex(table, TICKET_HEADER);
      Array.from(table.rows).forEach(row => {
        const cell = row.cells[idx];
        if (!cell || cell.tagName !== 'TD') return;
        let btn = cell.querySelector(':scope > .th-txs-btn');
        const txId = cell.textContent.trim();
        if (!TX_ID_RE.test(txId)) {
          if (btn) btn.remove();
          return;
        }
        if (!btn) {
          btn = makeButton();
          cell.appendChild(btn);
        }
        const ticketId = rowTicketId(row, ticketIdx);
        if (btn.dataset.txId !== txId || (btn.dataset.ticketId || '') !== ticketId) {
          btn.dataset.txId = txId;
          btn.dataset.ticketId = ticketId;
          render(btn, knownResult(keyOf(btn)));
        }
      });
    }

    function processAll() {
      document.querySelectorAll('table').forEach(processTable);
    }

    let hoverTimer = null;

    document.addEventListener('mouseover', e => {
      const btn = e.target instanceof Element ? e.target.closest('.th-txs-btn') : null;
      if (!btn || (e.relatedTarget instanceof Node && btn.contains(e.relatedTarget))) return;
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => onHover(btn), CFG.hoverDelay);
    });

    document.addEventListener('mouseout', e => {
      const btn = e.target instanceof Element ? e.target.closest('.th-txs-btn') : null;
      if (!btn || (e.relatedTarget instanceof Node && btn.contains(e.relatedTarget))) return;
      clearTimeout(hoverTimer);
    });

    processAll();
    new MutationObserver(processAll).observe(document.body, { childList: true, subtree: true });

    log('Скрин транзакции по Transaction ID включён');
  }

  // ==================================================================
  // 13а. SEND-ME-PAY: КЛЮЧ ДОСТУПА ДЛЯ ТИКЕТОВ SMP И ФИЛЬТР ПО НОМЕРУ
  // ==================================================================

  function isSmpPage() {
    try {
      return window.location.hostname === new URL(CONFIG.smp.origin).hostname;
    } catch (err) {
      return false;
    }
  }

  // Работает на вкладке send-me-pay, если включён «Скрин транзакции» или
  // «Субагент по кошельку». send-me-pay пускает к API по ключу доступа
  // (Authorization: Bearer ory_at_…), и этот ключ есть только у его
  // вкладки. Скрипт берёт ключ — из хранилища сайта или из заголовков его
  // собственных запросов — и кладёт в хранилище Tampermonkey, откуда его
  // читают значок скрина и окно кошелька на th-managment. Сайт сам
  // обновляет ключ, скрипт подхватывает новый.
  // Сами запросы сайта не меняются, ключ никуда, кроме send-me-pay, не уходит.
  function initSmpBridge() {
    const SMP = CONFIG.smp;
    const TOKEN_RE = /ory_at_[A-Za-z0-9_\-.~+/]+=*/;
    let last = '';
    try { last = (JSON.parse(store.get(SMP.tokenKey, '') || 'null') || {}).token || ''; } catch (err) { last = ''; }
    let lastSavedAt = 0;
    let headerSeen = false;

    function save(token, from) {
      if (!token) return;
      // Тот же ключ — только обновляем отметку времени, и не чаще раза в минуту
      if (token === last && Date.now() - lastSavedAt < 60000) return;
      last = token;
      lastSavedAt = Date.now();
      store.set(SMP.tokenKey, JSON.stringify({ token, at: lastSavedAt }));
      log('send-me-pay: ключ доступа сохранён —', from);
    }

    function onHeader(value) {
      const m = /^\s*Bearer\s+(\S+)/i.exec(String(value || ''));
      if (!m) return;
      headerSeen = true;
      save(m[1], 'запрос сайта');
    }

    // Ключ, который сайт держит в localStorage / sessionStorage, — по виду
    // ory_at_…; название записи не важно
    function scanStorage() {
      [pageWindow.localStorage, pageWindow.sessionStorage].some(st => {
        try {
          for (let i = 0; i < st.length; i++) {
            const m = TOKEN_RE.exec(st.getItem(st.key(i)) || '');
            if (m) { save(m[0], 'хранилище сайта'); return true; }
          }
        } catch (err) { /* хранилище недоступно */ }
        return false;
      });
    }

    // Ключ из заголовка запросов сайта к своему API: читаем Authorization,
    // запрос уходит как был
    function hookRequests() {
      try {
        const proto = pageWindow.XMLHttpRequest && pageWindow.XMLHttpRequest.prototype;
        const orig = proto && proto.setRequestHeader;
        if (orig && !orig.__thSmp) {
          const wrapped = function (name, value) {
            try { if (/^authorization$/i.test(name)) onHeader(value); } catch (err) { /* не мешаем запросу */ }
            return orig.apply(this, arguments);
          };
          wrapped.__thSmp = true;
          proto.setRequestHeader = wrapped;
        }
      } catch (err) { log('send-me-pay: не удалось подключиться к XHR', err); }
      try {
        const origFetch = pageWindow.fetch;
        if (origFetch && !origFetch.__thSmp) {
          const wrappedFetch = function (input, init) {
            try {
              const h = (init && init.headers) || (input && input.headers);
              const v = h && (typeof h.get === 'function' ? h.get('authorization') : (h.Authorization || h.authorization));
              if (v) onHeader(v);
            } catch (err) { /* не мешаем запросу */ }
            return origFetch.apply(this, arguments);
          };
          wrappedFetch.__thSmp = true;
          pageWindow.fetch = wrappedFetch;
        }
      } catch (err) { log('send-me-pay: не удалось подключиться к fetch', err); }
    }

    // Страницу открыл Team Helper: после # в адресе — что вписать в фильтр
    //   th-external-id — «Корректировки ордеров», поле «ID ордера клиента»
    //                    (значок скрина без ключа доступа)
    //   th-requisite   — «Поиск по реквизитам», поле «Номер счета»
    //                    (окно кошелька без ключа доступа)
    // Вписываем номер, нажимаем «Применить» и убираем его из адреса
    const FILTERS = [
      {
        key: 'th-external-id',
        valid: /^\d{3,30}$/,
        input: () => document.getElementById(CONFIG.txScreen.smp.filterInputId),
        apply: CONFIG.txScreen.smp.applyButton,
      },
      {
        key: 'th-requisite',
        // Номер счёта бывает и с пробелами (IBAN)
        valid: /^\S.{1,62}\S$/,
        input: () => inputByLabel(CONFIG.walletLookup.smp.filterLabel),
        apply: CONFIG.walletLookup.smp.applyButton,
      },
    ];

    // Поле формы фильтра по подписи над ним (у «Номер счета» нет id)
    function inputByLabel(label) {
      const want = label.replace(/\s+/g, ' ').trim().toLowerCase();
      for (const item of document.querySelectorAll('.ant-form-item')) {
        const l = item.querySelector('.ant-form-item-label label');
        if (l && l.textContent.replace(/\s+/g, ' ').trim().toLowerCase() === want) {
          return item.querySelector('input.ant-input, input[type="text"], input:not([type])');
        }
      }
      return null;
    }

    function autoFilter() {
      let params;
      try { params = new URLSearchParams(window.location.hash.replace(/^#/, '')); } catch (err) { return; }
      const f = FILTERS.find(x => params.has(x.key));
      if (!f) return;
      const value = (params.get(f.key) || '').trim();
      if (!f.valid.test(value)) return;
      const started = Date.now();
      const timer = setInterval(() => {
        const input = f.input();
        if (!input) {
          if (Date.now() - started > 30000) clearInterval(timer);
          return;
        }
        clearInterval(timer);
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        setTimeout(() => {
          const apply = Array.from(document.querySelectorAll('button'))
            .find(b => b.textContent.trim() === f.apply);
          if (apply) apply.click();
          try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (err) { /* адрес не меняем */ }
          log('send-me-pay: фильтр', f.key, value, apply ? 'применён' : '— кнопка не найдена');
        }, 300);
      }, 300);
    }

    scanStorage();
    hookRequests();
    // Пока ключ не пришёл в заголовке, заглядываем в хранилище сайта раз в минуту
    setInterval(() => { if (!headerSeen) scanStorage(); }, 60000);
    autoFilter();
    log('send-me-pay: помощник для тикетов SMP включён');
  }

  // ==================================================================
  // 14. СУБАГЕНТ ПО КОШЕЛЬКУ (AGENT WALLET)
  // ==================================================================

  // Выделил номер в поле Agent wallet формы тикета (или в столбце Agent's
  // wallet таблицы) — рядом всплывает окно в стиле поиска лимитов: чей это
  // кошелёк. Где искать, решает тип тикета: у SMP M — реквизиты провайдеров
  // на send-me-pay («Поиск по реквизитам»), у остальных — лист Payment
  // references. Тип неизвестен — ищем и там, и там. Если кошелёк нашёлся
  // у нескольких субагентов (провайдеров) — над результатом их список,
  // листается стрелками; первым идёт самый свежий.
  function initWalletLookup() {
    const CFG = CONFIG.walletLookup;
    const SCFG = CFG.smp;

    // Заголовки приходят с &nbsp;, двоеточием, разным регистром и с
    // притяжательным 's: в форме поле называется «Agent wallet», а столбец
    // таблицы — «Agent's wallet». Апострофы бывают прямые и типографские.
    // Убираем 's и апострофы, чтобы оба варианта сводились к «agent wallet»
    // («User's wallet» → «user wallet» — с кошельком агента не совпадает).
    const norm = text => (text || '')
      .replace(/\u00a0/g, ' ')
      .replace(/:\s*$/, '')
      .replace(/['’‘`´]s\b/gi, '')
      .replace(/['’‘`´]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    const FIELD = norm(CFG.fieldTitle);
    const COLUMN = norm(CFG.column);

    addStyle('th-helper-wallet-style', `
      #th-wal-popup {
        position: fixed;
        z-index: 999999;
        display: none;
        flex-direction: column;
        background: ${T.bg};
        border: 1px solid ${T.border};
        border-radius: 10px;
        box-shadow: ${T.shadow};
        font-family: "Open Sans", Tahoma, Arial, sans-serif;
        font-size: 12px;
        color: ${T.text};
        width: ${CFG.width}px;
        max-height: calc(100vh - 32px);
        clip-path: inset(0 round 10px);
        animation: th-wal-appear .16s cubic-bezier(0.34, 1.4, 0.64, 1) both;
        transform-origin: top center;
      }
      @keyframes th-wal-appear {
        from { opacity: 0; transform: scale(0.88) translateY(-4px); }
        to   { opacity: 1; transform: scale(1) translateY(0); }
      }
      #th-wal-popup.th-wal-hiding { animation: th-wal-vanish .1s ease both; }
      @keyframes th-wal-vanish {
        to { opacity: 0; transform: scale(0.94) translateY(-3px); }
      }

      #th-wal-header {
        display: flex;
        align-items: center;
        gap: 7px;
        padding: 9px 12px 8px;
        background: linear-gradient(135deg, ${ACCENT} 0%, ${ACCENT_HOVER} 100%);
        flex-shrink: 0;
      }
      #th-wal-header-icon {
        width: 22px; height: 22px;
        border-radius: 5px;
        background: rgba(255,255,255,0.2);
        color: #fff;
        display: flex; align-items: center; justify-content: center;
        flex-shrink: 0;
      }
      #th-wal-header-icon svg { width: 13px; height: 13px; }
      #th-wal-header-text { flex: 1; min-width: 0; }
      #th-wal-label {
        font-size: 9px; font-weight: 700;
        letter-spacing: .08em; text-transform: uppercase;
        color: rgba(255,255,255,0.8);
        margin-bottom: 1px;
      }
      #th-wal-query {
        font-size: 11.5px; font-weight: 600; color: #fff;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      #th-wal-open {
        color: rgba(255,255,255,0.7);
        text-decoration: none;
        flex-shrink: 0;
        display: flex; align-items: center;
        transition: color .1s;
      }
      #th-wal-open:hover { color: #fff; }
      #th-wal-open svg { width: 13px; height: 13px; }

      #th-wal-state {
        display: none;
        align-items: center;
        gap: 8px;
        padding: 14px;
        font-size: 11.5px;
        color: ${T.textDim};
        line-height: 1.4;
      }
      #th-wal-state.loading { color: ${ACCENT}; }
      #th-wal-state.login { color: #d97706; }
      #th-wal-state svg { width: 15px; height: 15px; flex-shrink: 0; }
      #th-wal-state-body { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      #th-wal-state-action, .th-wal-note a {
        color: ${ACCENT_HOVER};
        font-weight: 700;
        text-decoration: none;
      }
      #th-wal-state-action:hover, .th-wal-note a:hover { text-decoration: underline; }

      /* Пояснения над результатом: похожие номера, второе место не проверено */
      #th-wal-notes {
        display: none;
        flex-direction: column;
        gap: 3px;
        padding: 7px 12px;
        background: rgba(217,119,6,0.08);
        border-bottom: 1px solid ${T.border};
        flex-shrink: 0;
      }
      .th-wal-note { font-size: 11px; color: #b45309; line-height: 1.4; }

      /* Кошелёк у нескольких субагентов — список всех, выбранный подсвечен */
      #th-wal-subs {
        display: none;
        flex-direction: column;
        background: ${T.panel};
        border-bottom: 1px solid ${T.border};
        flex-shrink: 0;
      }
      #th-wal-subs-title {
        padding: 7px 12px 5px;
        font-size: 11px;
        font-weight: 700;
        color: #d97706;
      }
      #th-wal-subs-list {
        display: flex;
        flex-direction: column;
        gap: 3px;
        padding: 0 8px 8px;
        max-height: 150px;
        overflow-y: auto;
        overscroll-behavior: contain;
      }
      .th-wal-sub {
        display: flex;
        flex-direction: column;
        gap: 1px;
        width: 100%;
        padding: 5px 8px;
        border: 1px solid ${T.border};
        border-radius: 6px;
        background: ${T.bg};
        color: ${T.text};
        font: inherit;
        text-align: left;
        cursor: pointer;
        transition: border-color .1s, background .1s;
      }
      .th-wal-sub:hover { border-color: ${ACCENT}; }
      .th-wal-sub.active { border-color: ${ACCENT}; background: rgba(42,191,207,0.1); }
      .th-wal-sub-name { font-size: 11.5px; font-weight: 700; color: ${T.textStrong}; word-break: break-word; }
      .th-wal-sub-meta { font-size: 10.5px; color: ${T.textDim}; }

      #th-wal-heading {
        display: none;
        flex-direction: column;
        gap: 2px;
        padding: 8px 12px 7px;
        background: rgba(42,191,207,0.07);
        border-bottom: 1px solid rgba(42,191,207,0.15);
        flex-shrink: 0;
      }
      #th-wal-heading-label {
        font-size: 9px; font-weight: 700;
        letter-spacing: .08em; text-transform: uppercase;
        color: ${T.textDim};
      }
      #th-wal-heading-main { display: flex; align-items: baseline; gap: 8px; }
      #th-wal-heading-name {
        font-size: 13px; font-weight: 700;
        color: ${ACCENT_HOVER};
        line-height: 1.3;
        word-break: break-word;
      }
      #th-wal-heading-id { font-size: 11px; color: ${T.textDim}; white-space: nowrap; }
      .th-wal-file { color: ${T.textDim}; }

      #th-wal-result {
        display: none;
        flex-direction: column;
        overflow-y: auto;
        overscroll-behavior: contain;
        min-height: 0;
        flex: 1 1 auto;
      }
      #th-wal-result::-webkit-scrollbar { width: 4px; }
      #th-wal-result::-webkit-scrollbar-track { background: transparent; }
      #th-wal-result::-webkit-scrollbar-thumb { background: ${T.border}; border-radius: 4px; }
      .th-wal-row { display: flex; border-bottom: 1px solid ${T.border}; }
      .th-wal-row:last-child { border-bottom: none; }
      .th-wal-col-label {
        width: 96px;
        flex-shrink: 0;
        padding: 6px 10px;
        background: ${T.panel};
        border-right: 1px solid ${T.border};
        font-size: 10px;
        font-weight: 700;
        color: ${T.textDim};
        text-transform: uppercase;
        letter-spacing: .05em;
        line-height: 1.35;
        word-break: break-word;
      }
      .th-wal-col-value {
        flex: 1;
        padding: 6px 10px;
        font-size: 11.5px;
        color: ${T.text};
        line-height: 1.45;
        word-break: break-word;
        min-width: 0;
      }
      .th-wal-detail + .th-wal-detail { margin-top: 4px; }
      .th-wal-section {
        padding: 5px 10px;
        background: ${T.panel};
        border-bottom: 1px solid ${T.border};
        font-size: 10px;
        font-weight: 700;
        letter-spacing: .06em;
        text-transform: uppercase;
        color: ${T.textDim};
      }
      .th-wal-status { font-weight: 700; }
      .th-wal-status-active { color: #16a34a; }
      .th-wal-status-inactive { color: #d97706; }
      .th-wal-status-deleted { color: #dc2626; }
      .th-wal-detail-key { font-size: 10.5px; color: ${T.textDim}; unicode-bidi: plaintext; }
      .th-wal-hl {
        background: #fde047;
        color: #1c1917;
        border-radius: 2px;
        padding: 0 1px;
        font-weight: 700;
      }

      #th-wal-arrow {
        position: fixed;
        z-index: 999998;
        display: none;
        pointer-events: none;
        width: 12px; height: 7px;
      }
    `);

    const popup = document.createElement('div');
    popup.id = 'th-wal-popup';
    popup.innerHTML = `
      <div id="th-wal-header">
        <div id="th-wal-header-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
               stroke-linecap="round" stroke-linejoin="round">
            <path d="M20 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-4a2 2 0 0 0 0 4h4v4a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V5"/>
          </svg>
        </div>
        <div id="th-wal-header-text">
          <div id="th-wal-label">Чей кошелёк</div>
          <div id="th-wal-query">…</div>
        </div>
        <a id="th-wal-open" target="_blank" rel="noopener" title="Открыть лист Payment references">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
               stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
            <polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
          </svg>
        </a>
      </div>

      <div id="th-wal-state">
        <svg id="th-wal-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></svg>
        <div id="th-wal-state-body">
          <span id="th-wal-state-text"></span>
          <a id="th-wal-state-action" target="_blank" rel="noopener"></a>
        </div>
      </div>

      <div id="th-wal-notes"></div>

      <div id="th-wal-subs">
        <div id="th-wal-subs-title"></div>
        <div id="th-wal-subs-list"></div>
      </div>

      <div id="th-wal-heading">
        <div id="th-wal-heading-label">Субагент</div>
        <div id="th-wal-heading-main">
          <span id="th-wal-heading-name"></span>
          <span id="th-wal-heading-id"></span>
        </div>
      </div>
      <div id="th-wal-result"></div>
    `;
    document.body.appendChild(popup);

    const arrow = document.createElement('div');
    arrow.id = 'th-wal-arrow';
    arrow.innerHTML = `<svg width="12" height="7" viewBox="0 0 12 7">
      <path id="th-wal-arrow-path" d="M6 0L12 7H0Z" fill="${T.bg}"/></svg>`;
    document.body.appendChild(arrow);

    const $ = id => popup.querySelector('#' + id);
    const stateEl = $('th-wal-state');
    const stateIcon = $('th-wal-state-icon');
    const stateText = $('th-wal-state-text');
    const stateAction = $('th-wal-state-action');
    const notesEl = $('th-wal-notes');
    const openEl = $('th-wal-open');
    const headingLabel = $('th-wal-heading-label');
    const subsEl = $('th-wal-subs');
    const subsTitle = $('th-wal-subs-title');
    const subsList = $('th-wal-subs-list');
    const headingEl = $('th-wal-heading');
    const headingName = $('th-wal-heading-name');
    const headingId = $('th-wal-heading-id');
    const resultEl = $('th-wal-result');
    const queryEl = $('th-wal-query');

    const ICON_SPINNER = '<circle cx="12" cy="12" r="9" stroke-dasharray="28 57" stroke-linecap="round">'
      + '<animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12"'
      + ' dur="0.9s" repeatCount="indefinite"/></circle>';
    const ICON_EMPTY = '<circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/>'
      + '<line x1="12" y1="16" x2="12.01" y2="16"/>';
    const ICON_ERROR = '<circle cx="12" cy="12" r="9"/><line x1="15" y1="9" x2="9" y2="15"/>'
      + '<line x1="9" y1="9" x2="15" y2="15"/>';

    const ICON_LOGIN = '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>';

    let found = null;      // { groups, notes } — ответ по текущему кошельку
    let curIdx = 0;        // выбранный субагент
    let wallet = '';
    let ctxKey = '';       // тикет, в котором выделен кошелёк (тип или номер)
    let lastRect = null;
    let runSeq = 0;        // защита от позднего ответа по предыдущему выделению
    let hideTimer = null;

    // ── Запрос ───────────────────────────────────────────────────────

    const str = v => (v === null || v === undefined ? '' : String(v).trim());

    // Строки листа — записи об использовании реквизитов: один кошелёк
    // у одного субагента может дать десяток строк с разным текстом
    // реквизитов. Поэтому строки собираются по субагентам: в каждой
    // группе строки от свежих к старым, группы — по последнему Last used.
    const byDateDesc = (a, b) => str(b[CFG.dateColumn]).localeCompare(str(a[CFG.dateColumn]));
    function groupBySubagent(data) {
      const map = new Map();
      data.forEach(row => {
        if (!row || typeof row !== 'object') return;
        const key = str(row[CFG.subagentIdColumn]) || str(row[CFG.subagentColumn]);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(row);
      });
      return Array.from(map.values()).map(rows => {
        rows.sort(byDateDesc);
        const dates = rows.map(r => str(r[CFG.dateColumn])).filter(Boolean);
        return {
          rows,
          latest: rows[0],
          name: str(rows[0][CFG.subagentColumn]),
          id: str(rows[0][CFG.subagentIdColumn]),
          last: dates[0] || '',
          first: dates[dates.length - 1] || '',
        };
      }).sort((a, b) => b.last.localeCompare(a.last));
    }

    // Ответ по кошельку помним cacheTtl. Ошибку и «нужен вход в SMP» не
    // запоминаем — следующее выделение спросит заново
    function cached(map, key, make) {
      const hit = map.get(key);
      if (hit && Date.now() - hit.at < CFG.cacheTtl) return hit.promise;
      const promise = make();
      map.set(key, { at: Date.now(), promise });
      promise.catch(() => {
        const cur = map.get(key);
        if (cur && cur.promise === promise) map.delete(key);
      });
      return promise;
    }

    // Payment references: группы с kind 'th', у каждой — названия и порядок
    // столбцов листа
    const thCache = new Map();   // кошелёк → { at, promise }
    function lookupTh(w) {
      return cached(thCache, w, () => postSiteJson(CFG.url, { wallet: w }).then(json => {
        if (!json || json.success === false || !Array.isArray(json.data)) {
          throw new Error('неожиданный ответ листа Payment references');
        }
        const columns = json.columns && typeof json.columns === 'object' ? json.columns : {};
        const order = Array.isArray(json.columns_allow) && json.columns_allow.length
          ? json.columns_allow
          : Object.keys(columns).length ? Object.keys(columns) : Object.keys(json.data[0] || {});
        const groups = groupBySubagent(json.data).map(g => ({ ...g, kind: 'th', columns, order }));
        log('Кошелёк', w, '— строк в Payment references:', json.data.length, ', субагентов:', groups.length);
        return { groups };
      }));
    }

    // ── send-me-pay: реквизиты провайдеров ───────────────────────────

    // Номер счёта сравниваем без пробелов и дефисов, без учёта регистра
    const compactNumber = v => str(v).replace(/[\s-]+/g, '').toLowerCase();

    function searchSmp(value) {
      return smpRpc(SCFG.method, {
        limit: SCFG.limit,
        offset: 0,
        options: { ...SCFG.options, clientIDs: SCFG.clientIDs },
        value: { [SCFG.valueKey]: value },
      }).then(result => {
        // Пустой список сервер может прислать как null
        const list = result.subjects == null ? [] : result.subjects;
        if (!Array.isArray(list)) throw new Error('неожиданный ответ send-me-pay');
        return list.filter(x => x && typeof x === 'object');
      });
    }

    // Состояние реквизита: удалён (видно только с unscoped), деактивирован
    // или активен
    function smpStatus(x) {
      if (x.deletedAt) return 'deleted';
      if (x.deactivatedAt || x.isActive === false) return 'inactive';
      return 'active';
    }
    const smpSeen = x => [x.createdAt, x.activatedAt, x.deactivatedAt, x.deletedAt].map(str).sort().pop() || '';

    // Реквизиты собираются по провайдеру (agent). Внутри группы — сначала
    // активные, потом от новых к старым; группы — так же
    function groupByProvider(list) {
      const map = new Map();
      list.forEach(x => {
        const agent = x.agent && typeof x.agent === 'object' ? x.agent : {};
        const key = str(x.agentID) || str(agent.id) || str(agent.name);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(x);
      });
      const rank = x => (smpStatus(x) === 'active' ? 0 : 1);
      const byFresh = (a, b) => rank(a) - rank(b) || smpSeen(b).localeCompare(smpSeen(a));
      return Array.from(map.values()).map(rows => {
        rows.sort(byFresh);
        const agent = rows[0].agent && typeof rows[0].agent === 'object' ? rows[0].agent : {};
        return {
          kind: 'smp',
          rows,
          latest: rows[0],
          name: str(agent.name),
          id: str(rows[0].agentID) || str(agent.id),
          active: rows.some(x => smpStatus(x) === 'active'),
          last: rows.map(smpSeen).sort().pop() || '',
        };
      }).sort((a, b) => (b.active - a.active) || b.last.localeCompare(a.last));
    }

    // Поиск по номеру на странице «Поиск по реквизитам» — с 3 символов,
    // то есть сервер находит и номера, где выделенный — лишь часть. Если
    // есть точное совпадение, показываем только его; если нет — что нашлось,
    // с пометкой. Номер с пробелами, не найденный как есть, ищем ещё раз слитно
    const smpCache = new Map();   // кошелёк → { at, promise }
    function lookupSmp(w) {
      return cached(smpCache, w, async () => {
        const compact = w.replace(/\s+/g, '');
        let list = await searchSmp(w);
        if (!list.length && compact !== w) list = await searchSmp(compact);
        const exact = list.filter(x => compactNumber(x.value && x.value[SCFG.valueKey]) === compactNumber(w));
        const groups = groupByProvider(exact.length ? exact : list);
        log('Кошелёк', w, '— реквизитов на send-me-pay:', list.length, ', точно:', exact.length, ', провайдеров:', groups.length);
        return { groups, partial: !exact.length && list.length > 0 };
      });
    }

    // ── Где искать: по типу тикета ───────────────────────────────────

    const ticketNumber = text => {
      const t = str(text).replace(/\s+/g, '');
      return /^\d{3,20}$/.test(t) ? t : '';
    };

    // Значение поля формы тикета по заголовку: <div class="input-group">
    // <span class="title">…</span> и поле ввода, выпадающий список или текст
    function formFieldValue(root, title) {
      const want = norm(title);
      for (const group of root.querySelectorAll('.input-group')) {
        const t = group.querySelector('.title');
        if (!t || norm(t.textContent) !== want) continue;
        const inp = group.querySelector('input:not(.multiselect__input), textarea');
        if (inp && inp.value.trim()) return inp.value.trim();
        const single = group.querySelector('.multiselect__single');
        if (single) return single.textContent.trim();
        return group.textContent.replace(t.textContent, '').replace(/\s+/g, ' ').trim();
      }
      return '';
    }

    // Тип и номер тикета, к которому относится выделенный кошелёк:
    // в таблице — столбцы Ticket type и Ticket ID той же строки, в форме —
    // поле Ticket type (если есть) и номер из заголовка «Change ticket no.…»
    function ticketContext(el) {
      const ctx = { type: '', ticketId: '' };
      if (!el || !el.closest) return ctx;
      if (inWalletColumn(el)) {
        const td = el.closest('td');
        const row = td.closest('tr');
        const table = td.closest('table');
        const headRow = table.querySelector('tr.table-head') || table.querySelector('thead tr');
        const cellText = title => {
          const want = norm(title);
          const head = headRow && Array.from(headRow.cells).find(c => norm(c.textContent) === want);
          const cell = head && row.cells[head.cellIndex];
          return cell ? cell.textContent.replace(/\s+/g, ' ').trim() : '';
        };
        ctx.type = cellText(CFG.ticketTypeColumn);
        ctx.ticketId = ticketNumber(cellText(CFG.ticketIdColumn));
        return ctx;
      }
      const group = el.closest('.input-group');
      const root = group && (group.closest('.modal_content') || group.closest('.modal_wrap') || group.closest('form'));
      if (!root) return ctx;
      ctx.type = formFieldValue(root, CFG.ticketTypeColumn);
      const title = Array.from(root.querySelectorAll('div.title'))
        .map(t => /(?:no\.?|№)\s*(\d{3,20})/i.exec(t.textContent))
        .find(Boolean);
      ctx.ticketId = title ? title[1] : ticketNumber(formFieldValue(root, CFG.ticketIdColumn));
      return ctx;
    }

    // 'smp' — тикет SMP M, 'th' — любой другой, 'both' — тип не узнали
    function whereToLook(ctx) {
      if (ctx.type) return Promise.resolve(isSmpTicketType(ctx.type) ? 'smp' : 'th');
      if (!ctx.ticketId) return Promise.resolve('both');
      return ticketInfo(ctx.ticketId).then(info => (info.smp ? 'smp' : info.known ? 'th' : 'both'));
    }

    // ── Отрисовка ────────────────────────────────────────────────────

    // Текст с подсвеченным номером кошелька — узлами, без innerHTML
    function appendHighlighted(el, text, query) {
      const q = query.toLowerCase();
      const low = text.toLowerCase();
      let pos = 0;
      let i = q ? low.indexOf(q) : -1;
      while (i !== -1) {
        if (i > pos) el.appendChild(document.createTextNode(text.slice(pos, i)));
        const mark = document.createElement('span');
        mark.className = 'th-wal-hl';
        mark.textContent = text.slice(i, i + q.length);
        el.appendChild(mark);
        pos = i + q.length;
        i = low.indexOf(q, pos);
      }
      if (pos < text.length) el.appendChild(document.createTextNode(text.slice(pos)));
    }

    // Путь к файлу реквизитов (BTDocuments/…/requisites/<хеш>.jpg) —
    // показываем только имя файла, полный путь в подсказке
    const FILE_RX = /^[\w.-]+(\/[\w.-]+)+\.(jpe?g|png|gif|webp|bmp|pdf)$/i;

    // details — строка JSON вида {"Номер кошелька": "0103…"}: каждое поле
    // отдельно, название над значением (названия бывают на арабском)
    function renderDetails(el, text) {
      let obj = null;
      try { obj = JSON.parse(text); } catch (err) { obj = null; }
      const pairs = obj && typeof obj === 'object' && !Array.isArray(obj)
        ? Object.keys(obj).map(k => [k.replace(/_+/g, ' ').trim(), str(obj[k])])
        : [['', text]];
      renderPairs(el, pairs);
    }

    function renderPairs(el, pairs) {
      pairs.forEach(([key, value]) => {
        const line = document.createElement('div');
        line.className = 'th-wal-detail';
        if (key) {
          const k = document.createElement('div');
          k.className = 'th-wal-detail-key';
          k.textContent = key;
          line.appendChild(k);
        }
        const v = document.createElement('div');
        if (FILE_RX.test(value)) {
          v.className = 'th-wal-file';
          v.textContent = value.split('/').pop();
          v.title = value;
        } else {
          appendHighlighted(v, value, wallet);
        }
        line.appendChild(v);
        el.appendChild(line);
      });
    }

    function plural(n, one, few, many) {
      const m10 = n % 10;
      const m100 = n % 100;
      if (m10 === 1 && m100 !== 11) return one;
      if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
      return many;
    }
    const recordsText = n => `${n} ${plural(n, 'запись', 'записи', 'записей')}`;

    function addRow(label, fill) {
      const line = document.createElement('div');
      line.className = 'th-wal-row';
      const l = document.createElement('div');
      l.className = 'th-wal-col-label';
      l.textContent = label;
      const v = document.createElement('div');
      v.className = 'th-wal-col-value';
      if (typeof fill === 'function') fill(v); else v.textContent = fill;
      line.appendChild(l);
      line.appendChild(v);
      resultEl.appendChild(line);
    }

    // Ссылка в шапке окна — туда, где искали: лист Payment references или
    // «Поиск по реквизитам» на send-me-pay с этим номером
    function setOpenLink(kind) {
      if (kind === 'smp') {
        openEl.href = smpPageUrl(SCFG.pageUrl, 'th-requisite', wallet);
        openEl.title = 'Открыть «Поиск по реквизитам» на send-me-pay с этим номером';
      } else {
        openEl.href = CFG.url;
        openEl.title = 'Открыть лист Payment references';
      }
    }

    // Выбранный субагент (провайдер): заголовок и его данные
    function renderResult() {
      const g = found.groups[curIdx];
      headingLabel.textContent = g.kind === 'smp' ? 'Провайдер на send-me-pay' : 'Субагент';
      headingName.textContent = g.name || '—';
      headingId.textContent = g.id ? `ID ${g.id}` : '';
      headingEl.style.display = 'flex';
      setOpenLink(g.kind);

      resultEl.innerHTML = '';
      if (g.kind === 'smp') renderSmpGroup(g); else renderThGroup(g);
      resultEl.style.display = 'flex';
      resultEl.scrollTop = 0;
    }

    // Payment references. Если строк у субагента несколько, в обычных
    // столбцах — все разные значения (обычно одно), Last used — самый
    // свежий, реквизиты — из самой свежей строки, и отдельной строкой —
    // сколько всего записей и дата первой.
    function renderThGroup(g) {
      const skip = new Set([CFG.subagentColumn, CFG.subagentIdColumn, ...Object.values(CFG.joinIds)]);
      g.order.forEach(key => {
        if (skip.has(key) || !(key in g.latest)) return;
        const label = str(g.columns[key]) || key;
        if (key === CFG.dateColumn) {
          if (g.last) addRow(label, g.last);
          if (g.rows.length > 1) {
            addRow('Записей', recordsText(g.rows.length) + (g.first ? `, первая ${g.first}` : ''));
          }
          return;
        }
        if (key === CFG.detailsColumn) {
          const text = str(g.latest[key]);
          if (text) addRow(label, v => renderDetails(v, text));
          return;
        }
        const idKey = CFG.joinIds[key];
        const values = [];
        g.rows.forEach(row => {
          let text = str(row[key]);
          const id = idKey ? str(row[idKey]) : '';
          if (id) text = text ? `${text} (${id})` : id;
          if (text && !values.includes(text)) values.push(text);
        });
        if (values.length) addRow(label, values.join(', '));
      });
    }

    // Дата send-me-pay (ISO, UTC) — в местном времени, как ГГГГ-ММ-ДД ЧЧ:ММ
    function smpDate(value) {
      const d = new Date(str(value));
      if (!str(value) || isNaN(d.getTime()) || d.getFullYear() < 2000) return '';
      const p2 = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
    }

    const SMP_VALUE_LABELS = {
      current_number: 'Номер счёта', name: 'Владелец', bank_name: 'Банк',
      bank_code: 'Код банка', bank_branch: 'Отделение',
    };
    const SMP_STATUS = { active: 'активен', inactive: 'деактивирован', deleted: 'удалён' };

    function smpStatusText(x) {
      const status = smpStatus(x);
      const when = status === 'deleted' ? smpDate(x.deletedAt)
        : status === 'inactive' ? smpDate(x.deactivatedAt)
        : smpDate(x.activatedAt);
      return SMP_STATUS[status] + (when ? (status === 'active' ? ` с ${when}` : ` ${when}`) : '');
    }

    // Направление метода: у реквизита оно в настройках метода клиента
    function smpDirection(x) {
      const cm = x.clientMethod && typeof x.clientMethod === 'object' ? x.clientMethod : {};
      const apm = x.agentPaymentMethod && typeof x.agentPaymentMethod === 'object' ? x.agentPaymentMethod : {};
      const dep = typeof cm.isDeposit === 'boolean' ? cm.isDeposit : apm.isDeposit;
      return dep === true ? 'депозит' : dep === false ? 'вывод' : '';
    }

    // send-me-pay: каждый реквизит провайдера с этим номером отдельно
    // (обычно он один) — состояние, сам реквизит, метод, страна, субагент
    // в TH, когда и кем создан
    function renderSmpGroup(g) {
      g.rows.forEach((x, i) => {
        if (g.rows.length > 1) {
          const sec = document.createElement('div');
          sec.className = 'th-wal-section';
          sec.textContent = `Реквизит ${i + 1} из ${g.rows.length}`;
          resultEl.appendChild(sec);
        }
        addRow('Статус', v => {
          v.classList.add('th-wal-status', `th-wal-status-${smpStatus(x)}`);
          v.textContent = smpStatusText(x);
        });
        const value = x.value && typeof x.value === 'object' ? x.value : {};
        const keys = Object.keys(value).filter(k => value[k] !== null && typeof value[k] !== 'object' && str(value[k]));
        keys.sort((a, b) => (a === SCFG.valueKey ? -1 : b === SCFG.valueKey ? 1 : 0));
        if (keys.length) {
          addRow('Реквизит', v => renderPairs(v, keys.map(k => [SMP_VALUE_LABELS[k] || k.replace(/_+/g, ' ').trim(), str(value[k])])));
        }
        if (str(x.name) && str(x.name) !== str(value.name)) addRow('Название', str(x.name));
        const method = x.method && typeof x.method === 'object' ? x.method : {};
        const methodText = [str(method.name), smpDirection(x)].filter(Boolean).join(' · ');
        if (methodText) addRow('Метод', methodText);
        const country = [str(x.countryID), str(x.currencyID)].filter(Boolean).join(' · ');
        if (country) addRow('Страна', country);
        const cm = x.clientMethod && typeof x.clientMethod === 'object' ? x.clientMethod : {};
        if (str(cm.subagentID) && str(cm.subagentID) !== '0') addRow('Субагент в TH', str(cm.subagentID));
        if (smpDate(x.createdAt)) addRow('Создан', smpDate(x.createdAt));
        const author = x.author && typeof x.author === 'object' ? x.author : {};
        const alias = author.alias && typeof author.alias === 'object' ? str(author.alias.alias) : '';
        const who = alias || str(author.nickname);
        if (who) addRow('Автор', who);
      });
    }

    // Список субагентов — только если кошелёк нашёлся у нескольких
    function renderSubs() {
      const n = found ? found.groups.length : 0;
      if (n < 2) { subsEl.style.display = 'none'; return; }
      const kinds = new Set(found.groups.map(g => g.kind));
      subsTitle.textContent = kinds.size > 1
        ? `Кошелёк нашёлся у ${n}: в Payment references и на send-me-pay`
        : kinds.has('smp')
          ? `Номер есть у ${n} ${plural(n, 'провайдера', 'провайдеров', 'провайдеров')} на send-me-pay`
          : `Кошелёк есть у ${n} ${plural(n, 'субагента', 'субагентов', 'субагентов')}`;
      subsList.innerHTML = '';
      found.groups.forEach((g, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'th-wal-sub' + (i === curIdx ? ' active' : '');
        b.dataset.idx = String(i);
        const name = document.createElement('span');
        name.className = 'th-wal-sub-name';
        name.textContent = g.name || '—';
        const meta = document.createElement('span');
        meta.className = 'th-wal-sub-meta';
        if (g.kind === 'smp') {
          const method = g.latest.method && typeof g.latest.method === 'object' ? str(g.latest.method.name) : '';
          const count = g.rows.length > 1 ? `${g.rows.length} ${plural(g.rows.length, 'реквизит', 'реквизита', 'реквизитов')}` : '';
          meta.textContent = [kinds.size > 1 ? 'send-me-pay' : '', method, SMP_STATUS[smpStatus(g.latest)], count]
            .filter(Boolean).join(' · ');
        } else {
          const bank = str(g.latest[CFG.bankColumn]);
          const count = g.rows.length > 1 ? recordsText(g.rows.length) : '';
          meta.textContent = [kinds.size > 1 ? 'Payment references' : '', g.id ? `ID ${g.id}` : '', bank, g.last, count]
            .filter(Boolean).join(' · ');
        }
        b.appendChild(name);
        b.appendChild(meta);
        subsList.appendChild(b);
      });
      subsEl.style.display = 'flex';
    }

    // action — ссылка под текстом (открыть send-me-pay, когда нужен вход)
    function showState(kind, text, iconMarkup, action) {
      stateEl.className = kind;
      stateEl.style.display = 'flex';
      stateIcon.innerHTML = iconMarkup;
      stateText.textContent = text;
      if (action) {
        stateAction.textContent = action.text;
        stateAction.href = action.href;
        stateAction.style.display = '';
      } else {
        stateAction.style.display = 'none';
        stateAction.removeAttribute('href');
      }
      resultEl.style.display = 'none';
      subsEl.style.display = 'none';
      headingEl.style.display = 'none';
      notesEl.style.display = 'none';
    }

    // Пояснения над результатом; у пояснения может быть ссылка
    function renderNotes(notes) {
      notesEl.innerHTML = '';
      notes.forEach(n => {
        const line = document.createElement('div');
        line.className = 'th-wal-note';
        line.appendChild(document.createTextNode(n.text));
        if (n.link) {
          line.appendChild(document.createTextNode(' '));
          const a = document.createElement('a');
          a.href = n.link.href;
          a.target = '_blank';
          a.rel = 'noopener';
          a.textContent = n.link.text;
          line.appendChild(a);
        }
        notesEl.appendChild(line);
      });
      notesEl.style.display = notes.length ? 'flex' : 'none';
    }

    const smpLoginLink = () => ({ text: 'Открыть поиск на send-me-pay →', href: smpPageUrl(SCFG.pageUrl, 'th-requisite', wallet) });

    const SEARCHING = {
      th: 'Ищу в Payment references…',
      smp: 'Тикет SMP — ищу на send-me-pay…',
      both: 'Тип тикета не узнать — ищу в Payment references и на send-me-pay…',
    };
    const NOT_FOUND = {
      th: 'Кошелька нет в Payment references',
      smp: 'Номера нет на send-me-pay (Поиск по реквизитам)',
      both: 'Кошелька нет ни в Payment references, ни на send-me-pay',
    };

    const settle = p => p.then(value => ({ ok: true, value }), error => ({ ok: false, error }));

    async function run(w, rect, ctx) {
      const seq = ++runSeq;
      wallet = w;
      found = null;
      curIdx = 0;
      queryEl.textContent = w;
      setOpenLink('th');
      showState('loading', ctx.type || !ctx.ticketId ? 'Ищу…' : 'Узнаю тип тикета…', ICON_SPINNER);
      place(rect);

      const where = await whereToLook(ctx);
      if (seq !== runSeq) return;
      log('Кошелёк', w, 'тикет', ctx, '→ ищем:', where);
      setOpenLink(where === 'th' ? 'th' : 'smp');
      showState('loading', SEARCHING[where], ICON_SPINNER);
      place(rect);

      const thTask = where !== 'smp' ? settle(lookupTh(w)) : null;
      const smpTask = where !== 'th' ? settle(lookupSmp(w)) : null;
      const th = thTask && await thTask;
      const smp = smpTask && await smpTask;
      if (seq !== runSeq) return;

      const groups = [];
      const notes = [];
      if (th && th.ok) groups.push(...th.value.groups);
      if (smp && smp.ok) {
        groups.push(...smp.value.groups);
        if (smp.value.partial) notes.push({ text: 'На send-me-pay нет точного совпадения — показаны номера, похожие на этот.' });
      }
      const smpLogin = !!(smp && !smp.ok && smp.error.smpLogin);
      [th, smp].forEach(r => { if (r && !r.ok) log('Кошелёк: ошибка запроса', w, r.error); });

      if (groups.length) {
        if (th && !th.ok) notes.push({ text: `Payment references не проверен: ${th.error.message}.` });
        if (smpLogin) notes.push({ text: `send-me-pay не проверен: ${smp.error.message}.`, link: smpLoginLink() });
        else if (smp && !smp.ok) notes.push({ text: `send-me-pay не проверен: ${smp.error.message}.` });
        found = { groups, notes };
        stateEl.style.display = 'none';
        renderNotes(notes);
        renderSubs();
        renderResult();
      } else if (smpLogin) {
        setOpenLink('smp');
        const thPart = th && th.ok ? 'В Payment references кошелька нет, а на send-me-pay' : 'Тикет SMP — кошелёк ищется на send-me-pay, а';
        showState('login', `${thPart} ${smp.error.message}. Войдите в send-me-pay — скрипт возьмёт ключ с вкладки — и выделите номер ещё раз.`,
          ICON_LOGIN, smpLoginLink());
      } else if ((th && !th.ok) || (smp && !smp.ok)) {
        const parts = [];
        if (th && !th.ok) parts.push((smp ? 'Payment references: ' : '') + th.error.message);
        else if (th) parts.push('в Payment references кошелька нет');
        if (smp && !smp.ok) parts.push((th ? 'send-me-pay: ' : '') + smp.error.message);
        else if (smp) parts.push('на send-me-pay номера нет');
        showState('error', `Не удалось проверить кошелёк: ${parts.join('; ')}`, ICON_ERROR);
      } else {
        showState('empty', NOT_FOUND[where], ICON_EMPTY);
      }
      // После ответа высота окна меняется — позицию считаем заново
      place(rect);
    }

    // ── Позиционирование: над полем, а если места нет — под ним ─────

    function place(rect) {
      lastRect = rect;
      clearTimeout(hideTimer);
      popup.classList.remove('th-wal-hiding');
      popup.style.display = 'flex';

      const gap = 10;
      const margin = 8;
      const maxH = window.innerHeight - margin * 2;
      popup.style.maxHeight = maxH + 'px';

      const pw = popup.offsetWidth || CFG.width;
      const ph = Math.min(popup.offsetHeight || 80, maxH);

      let left = rect.left + rect.width / 2 - pw / 2;
      if (left + pw > window.innerWidth - margin) left = window.innerWidth - pw - margin;
      if (left < margin) left = margin;

      let top = rect.top - ph - gap;
      let below = false;
      if (top < margin) {
        const topIfBelow = rect.bottom + gap;
        if (topIfBelow + ph <= window.innerHeight - margin) {
          top = topIfBelow;
          below = true;
        } else {
          top = margin;
        }
      }
      popup.style.left = left + 'px';
      popup.style.top = top + 'px';

      const ax = Math.min(Math.max(rect.left + rect.width / 2 - 6, left + 12), left + pw - 18);
      const path = arrow.querySelector('#th-wal-arrow-path');
      if (path) path.setAttribute('fill', below ? ACCENT : T.bg);
      arrow.style.left = ax + 'px';
      arrow.style.top = (below ? top - 7 : top + ph) + 'px';
      arrow.querySelector('svg').style.transform = below ? 'rotate(0deg)' : 'rotate(180deg)';
      arrow.style.display = 'block';
    }

    function hide() {
      runSeq++;
      clearTimeout(hideTimer);
      if (popup.style.display === 'none' || popup.style.display === '') return;
      popup.classList.add('th-wal-hiding');
      arrow.style.display = 'none';
      hideTimer = setTimeout(() => {
        popup.style.display = 'none';
        popup.classList.remove('th-wal-hiding');
        found = null;
        curIdx = 0;
      }, 110);
    }

    // ── Где выделение ────────────────────────────────────────────────

    function elementOf(node) {
      if (!node) return null;
      return node.nodeType === 3 ? node.parentElement : node;
    }

    // Поле формы тикета: <div class="input-group"><span class="title">Agent wallet</span><input …>
    function inWalletField(el) {
      const group = el && el.closest ? el.closest('.input-group') : null;
      const title = group && group.querySelector('.title');
      return !!title && norm(title.textContent) === FIELD;
    }

    // Ячейка столбца Agent's wallet в таблице тикетов. Заголовок ищется
    // так же, как в «Скрине транзакции»: строка шапки (tr.table-head или
    // thead) и ячейка с тем же cellIndex
    function inWalletColumn(el) {
      const td = el && el.closest ? el.closest('td') : null;
      const table = td && td.closest('table');
      if (!table || td.closest('thead, tfoot')) return false;
      const headRow = table.querySelector('tr.table-head') || table.querySelector('thead tr');
      const head = headRow && headRow.cells[td.cellIndex];
      return !!head && norm(head.textContent).includes(COLUMN);
    }

    function clean(text) {
      const t = (text || '').replace(/\s+/g, ' ').trim();
      return t.length >= CFG.minLength && t.length <= CFG.maxLength ? t : '';
    }

    // Выделение внутри <input> в window.getSelection() не видно — его
    // берём из selectionStart/selectionEnd самого поля
    function selectedWallet() {
      const act = document.activeElement;
      if (act && (act.tagName === 'INPUT' || act.tagName === 'TEXTAREA') && inWalletField(act)) {
        const from = act.selectionStart;
        const to = act.selectionEnd;
        if (typeof from !== 'number' || typeof to !== 'number' || to <= from) return null;
        const text = clean(act.value.slice(from, to));
        return text ? { text, rect: act.getBoundingClientRect(), el: act } : null;
      }
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      const a = elementOf(sel.anchorNode);
      const f = elementOf(sel.focusNode);
      const inside = el => inWalletField(el) || inWalletColumn(el);
      if (!inside(a) && !inside(f)) return null;
      const text = clean(sel.toString());
      return text ? { text, rect: sel.getRangeAt(0).getBoundingClientRect(), el: inside(a) ? a : f } : null;
    }

    function check() {
      const hit = selectedWallet();
      if (!hit) { hide(); return; }
      const ctx = ticketContext(hit.el);
      const key = `${ctx.type}|${ctx.ticketId}`;
      if (hit.text === wallet && key === ctxKey && popup.style.display === 'flex' && !popup.classList.contains('th-wal-hiding')) {
        place(hit.rect);
        return;
      }
      ctxKey = key;
      run(hit.text, hit.rect, ctx);
    }

    // ── События ──────────────────────────────────────────────────────

    function select(idx) {
      if (!found || !found.groups[idx]) return;
      curIdx = idx;
      subsList.querySelectorAll('.th-wal-sub').forEach((b, i) => b.classList.toggle('active', i === idx));
      const active = subsList.children[idx];
      if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
      renderResult();
      if (lastRect) place(lastRect);
    }
    function step(delta) {
      if (!found || found.groups.length < 2) return;
      select((curIdx + delta + found.groups.length) % found.groups.length);
    }
    // Переход на send-me-pay — номер ещё и в буфере, на всякий случай
    popup.addEventListener('click', e => {
      const a = e.target instanceof Element ? e.target.closest('a') : null;
      if (a && a.href && a.href.indexOf(CONFIG.smp.origin) === 0) copyText(wallet);
    });

    subsList.addEventListener('click', e => {
      const b = e.target instanceof Element ? e.target.closest('.th-wal-sub') : null;
      if (b) select(Number(b.dataset.idx));
    });

    document.addEventListener('mouseup', e => {
      if (popup.contains(e.target)) return;
      // Выделение появляется не мгновенно после отпускания кнопки
      setTimeout(check, 15);
    });

    // Выделение с клавиатуры в самом поле: Shift+стрелки, Shift+Home/End, Ctrl+A
    document.addEventListener('keyup', e => {
      if (!(e.target instanceof Element) || !inWalletField(e.target)) return;
      const selectKey = e.shiftKey || ((e.ctrlKey || e.metaKey) && e.key && e.key.toLowerCase() === 'a');
      if (selectKey) check();
    });

    document.addEventListener('mousedown', e => {
      if (popup.contains(e.target) || arrow.contains(e.target)) return;
      hide();
    });

    document.addEventListener('keydown', e => {
      if (popup.style.display !== 'flex') return;
      if (e.key === 'Escape') { hide(); return; }
      // Стрелки листают строки, только когда фокус не в поле ввода —
      // иначе они нужны для движения курсора в поле
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      // ↑/↓ — только когда фокус в самом окне (на кнопке субагента), иначе
      // они прокручивают страницу
      const inPopup = popup.contains(t);
      if (e.key === 'ArrowLeft' || (inPopup && e.key === 'ArrowUp')) { if (inPopup) e.preventDefault(); step(-1); }
      if (e.key === 'ArrowRight' || (inPopup && e.key === 'ArrowDown')) { if (inPopup) e.preventDefault(); step(1); }
    });

    document.addEventListener('scroll', e => {
      if (popup.contains(e.target)) return;
      hide();
    }, { passive: true, capture: true });

    log('Субагент по кошельку включён: лист', CFG.url, ', для SMP — send-me-pay', SCFG.pageUrl);
  }

  // ==================================================================
  // ПАНЕЛЬ НАСТРОЕК: ВКЛЮЧЕНИЕ И ВЫКЛЮЧЕНИЕ ФУНКЦИЙ БЕЗ ПРАВКИ КОДА
  // ==================================================================

  // Порядок и подписи держим синхронно с CONFIG.features
  const FEATURE_LABELS = {
    filePreview: 'Превью вложений',
    prevStatus: 'Предыдущий статус, кто закрыл и кто в работе',
    limitsFinder: 'Поиск лимитов в Confluence',
    adminDirectory: 'Справочник админов',
    messengerId: 'Автоподстановка Reddy ID',
    autoDateRange: 'Автоподстановка дат',
    ticketCopy: 'Копирование данных тикета',
    commentTemplates: 'Шаблонные комментарии для Change ticket',
    fileButtons: 'Кнопки вместо ссылок на файлы',
    cellCopy: 'Копирование значения ячейки по клику',
    filterShare: 'Обмен сохранёнными фильтрами',
    columnCopy: 'Копирование столбца целиком',
    txScreen: 'Скрин транзакции по Transaction ID',
    walletLookup: 'Субагент по кошельку (Agent wallet)',
  };

  // CONFIG.features задаёт дефолт при первом запуске; панель настроек и
  // пункт меню Tampermonkey пишут поверх него через store — переживает
  // обновления скрипта и общее для всех трёх доменов.
  function isFeatureEnabled(name) {
    return store.get('feature:' + name, CONFIG.features[name] ? '1' : '0') === '1';
  }

  function isReportPage() {
    const path = window.location.pathname.toLowerCase();
    return CONFIG.reportPages.paths.some(p => path.includes(p.toLowerCase()));
  }

  // Включена ли функция и нужна ли она на этой странице: на страницах
  // отчётов запускаются только функции из CONFIG.reportPages.features
  function shouldRun(name) {
    if (!isFeatureEnabled(name)) return false;
    return !isReportPage() || CONFIG.reportPages.features.includes(name);
  }

  // ---------------------------------------------------------------------------
  // makeDraggable — плавающую кнопку можно перетащить мышью.
  // Общий хелпер (одинаковый во всех скриптах), но каждый скрипт несёт свою копию
  // и работает без остальных. Позиция хранится локально в браузере пользователя
  // (GM_setValue, если он выдан скрипту, иначе localStorage) под ключом storeKey.
  // Запоминается ближайший угол экрана и отступ от него, поэтому при изменении
  // размера окна кнопка держится своего угла и не уезжает за край.
  // Клик после перетаскивания не срабатывает. Alt+клик — вернуть кнопку на место.
  //   opts.exclude — селектор внутренних элементов, за которые не тащим (например, меню).
  // ---------------------------------------------------------------------------
  function makeDraggable(el, storeKey, opts) {
    opts = opts || {};
    if (!el || el.__dragInit) return;
    el.__dragInit = true;
    var THRESHOLD = 5, MARGIN = 4;
    var hasGM = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';
    var load = function () {
      try {
        var raw = hasGM ? GM_getValue(storeKey, null) : localStorage.getItem(storeKey);
        var p = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
        return p && typeof p.dx === 'number' && typeof p.dy === 'number' ? p : null;
      } catch (e) { return null; }
    };
    var save = function (p) {
      try {
        var s = p ? JSON.stringify(p) : null;
        if (hasGM) GM_setValue(storeKey, s);
        else if (s) localStorage.setItem(storeKey, s);
        else localStorage.removeItem(storeKey);
      } catch (e) { /* хранилище недоступно — просто не запоминаем */ }
    };
    var initial = { left: el.style.left, top: el.style.top, right: el.style.right, bottom: el.style.bottom };
    var clamp = function (v, max) { return Math.max(MARGIN, Math.min(v, Math.max(MARGIN, max - MARGIN))); };
    var place = function (left, top) {
      var r = el.getBoundingClientRect();
      el.style.left = clamp(left, window.innerWidth - r.width) + 'px';
      el.style.top = clamp(top, window.innerHeight - r.height) + 'px';
      el.style.right = 'auto';
      el.style.bottom = 'auto';
    };
    var dragging = false;
    var apply = function () {
      if (dragging) return;
      var p = load();
      if (!p) return;
      var r = el.getBoundingClientRect();
      if (!r.width && !r.height) return; // скрыта — разместим, когда появится
      place(p.h === 'right' ? window.innerWidth - r.width - p.dx : p.dx,
            p.v === 'bottom' ? window.innerHeight - r.height - p.dy : p.dy);
    };
    var toAnchor = function () {
      var r = el.getBoundingClientRect();
      var right = window.innerWidth - r.right, bottom = window.innerHeight - r.bottom;
      return {
        h: r.left <= right ? 'left' : 'right', dx: Math.round(Math.max(0, r.left <= right ? r.left : right)),
        v: r.top <= bottom ? 'top' : 'bottom', dy: Math.round(Math.max(0, r.top <= bottom ? r.top : bottom)),
      };
    };

    var start = null, suppressClick = false, prevUserSelect = '';
    el.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || e.altKey) return;
      if (opts.exclude && e.target.closest && e.target.closest(opts.exclude)) return;
      var r = el.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, id: e.pointerId };
      dragging = false;
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', finish, true);
      window.addEventListener('pointercancel', finish, true);
    });
    var onMove = function (e) {
      if (!start || e.pointerId !== start.id) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!dragging) {
        if (Math.abs(dx) < THRESHOLD && Math.abs(dy) < THRESHOLD) return;
        dragging = true;
        prevUserSelect = document.body.style.userSelect;
        document.body.style.userSelect = 'none';
        el.style.cursor = 'grabbing';
      }
      e.preventDefault();
      place(start.left + dx, start.top + dy);
    };
    var finish = function (e) {
      if (!start || (e && e.pointerId !== start.id)) return;
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', finish, true);
      if (dragging) {
        suppressClick = true;
        setTimeout(function () { suppressClick = false; }, 0);
        document.body.style.userSelect = prevUserSelect;
        el.style.cursor = '';
        save(toAnchor());
      }
      start = null;
      dragging = false;
    };
    // Глушим клик, который браузер шлёт после перетаскивания, и Alt+клик (сброс позиции).
    window.addEventListener('click', function (e) {
      if (!el.contains(e.target)) return;
      if (suppressClick) {
        suppressClick = false;
        e.preventDefault(); e.stopImmediatePropagation();
      } else if (e.altKey) {
        e.preventDefault(); e.stopImmediatePropagation();
        save(null);
        el.style.left = initial.left; el.style.top = initial.top;
        el.style.right = initial.right; el.style.bottom = initial.bottom;
      }
    }, true);

    window.addEventListener('resize', apply);
    if (typeof ResizeObserver === 'function') new ResizeObserver(apply).observe(el);
    apply();
  }

  function initSettingsPanel() {
    addStyle('th-helper-settings-style', `
      #th-settings-btn {
        position: fixed;
        left: 20px;
        bottom: 20px;
        z-index: 100000;
        width: 40px;
        height: 40px;
        border: 1px solid ${T.border};
        border-radius: 50%;
        background: ${T.panel};
        color: ${T.textDim};
        font-size: 18px;
        line-height: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        box-shadow: ${T.shadow};
        opacity: .55;
        transition: opacity .15s, color .15s, border-color .15s;
      }
      #th-settings-btn:hover {
        opacity: 1;
        color: ${ACCENT};
        border-color: ${ACCENT};
      }

      #th-settings-overlay {
        position: fixed;
        inset: 0;
        z-index: 999999;
        background: rgba(0,0,0,0.5);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 24px;
        box-sizing: border-box;
      }
      #th-settings-overlay.show { display: flex; }

      #th-settings-panel {
        width: 360px;
        max-width: 100%;
        max-height: 90vh;
        overflow-y: auto;
        background: ${T.bg};
        border: 1px solid ${T.border};
        border-radius: 10px;
        box-shadow: ${T.shadow};
        font-family: "Open Sans", Tahoma, Arial, sans-serif;
        font-size: 12px;
        color: ${T.text};
      }
      #th-settings-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 16px;
        border-bottom: 1px solid ${T.border};
      }
      #th-settings-title {
        font-size: 13px;
        font-weight: 700;
        color: ${T.textStrong};
      }
      #th-settings-close {
        border: none;
        background: transparent;
        color: ${T.textDim};
        font-size: 18px;
        line-height: 1;
        cursor: pointer;
        padding: 0 4px;
      }
      #th-settings-close:hover { color: ${T.textStrong}; }

      #th-settings-body { padding: 4px 16px; }

      .th-settings-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 9px 0;
        border-bottom: 1px solid ${T.border};
        cursor: pointer;
      }
      .th-settings-row:last-child { border-bottom: none; }
      .th-settings-row-label { color: ${T.text}; }

      .th-toggle {
        position: relative;
        display: inline-block;
        flex: 0 0 auto;
        width: 36px;
        height: 20px;
      }
      .th-toggle-input {
        position: absolute;
        inset: 0;
        margin: 0;
        opacity: 0;
        cursor: pointer;
        z-index: 1;
      }
      .th-toggle-track {
        position: absolute;
        inset: 0;
        background: ${T.border};
        border-radius: 999px;
        transition: background .15s;
      }
      .th-toggle-thumb {
        position: absolute;
        top: 2px;
        left: 2px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #fff;
        box-shadow: 0 1px 3px rgba(0,0,0,.3);
        transition: transform .15s;
      }
      .th-toggle-input:checked + .th-toggle-track { background: ${ACCENT}; }
      .th-toggle-input:checked + .th-toggle-track .th-toggle-thumb { transform: translateX(16px); }

      #th-settings-notice {
        display: none;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin: 12px 16px 14px;
        padding: 8px 10px;
        border-radius: 6px;
        background: ${T.panel};
        border: 1px solid ${T.border};
        color: ${T.textDim};
        font-size: 11px;
      }
      #th-settings-notice.show { display: flex; }
      #th-settings-reload {
        flex: 0 0 auto;
        border: none;
        border-radius: 6px;
        background: ${ACCENT};
        color: #fff;
        font-size: 11px;
        font-weight: 600;
        padding: 5px 12px;
        cursor: pointer;
        transition: background .15s;
      }
      #th-settings-reload:hover { background: ${ACCENT_HOVER}; }
    `);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'th-settings-btn';
    btn.title = 'Настройки Team Helper';
    btn.textContent = '⚙';
    document.body.appendChild(btn);
    makeDraggable(btn, 'th-settings-btn-pos');

    const rowsHtml = Object.keys(FEATURE_LABELS).map(name => `
      <label class="th-settings-row">
        <span class="th-settings-row-label">${FEATURE_LABELS[name]}</span>
        <span class="th-toggle">
          <input type="checkbox" class="th-toggle-input" data-feature="${name}">
          <span class="th-toggle-track"><span class="th-toggle-thumb"></span></span>
        </span>
      </label>
    `).join('');

    const overlay = document.createElement('div');
    overlay.id = 'th-settings-overlay';
    overlay.innerHTML = `
      <div id="th-settings-panel">
        <div id="th-settings-header">
          <div id="th-settings-title">Team Helper — настройки</div>
          <button type="button" id="th-settings-close" aria-label="Закрыть">×</button>
        </div>
        <div id="th-settings-body">${rowsHtml}</div>
        <div id="th-settings-notice">
          <span>Изменения вступят в силу после обновления страницы.</span>
          <button type="button" id="th-settings-reload">Обновить</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const notice = overlay.querySelector('#th-settings-notice');
    const checkboxes = Array.from(overlay.querySelectorAll('.th-toggle-input'));

    function openPanel() {
      checkboxes.forEach(cb => { cb.checked = isFeatureEnabled(cb.dataset.feature); });
      notice.classList.remove('show');
      overlay.classList.add('show');
    }

    function closePanel() {
      overlay.classList.remove('show');
    }

    btn.addEventListener('click', () => {
      if (overlay.classList.contains('show')) closePanel(); else openPanel();
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closePanel();
    });

    overlay.querySelector('#th-settings-close').addEventListener('click', closePanel);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && overlay.classList.contains('show')) closePanel();
    });

    checkboxes.forEach(cb => {
      cb.addEventListener('change', () => {
        store.set('feature:' + cb.dataset.feature, cb.checked ? '1' : '0');
        notice.classList.add('show');
      });
    });

    overlay.querySelector('#th-settings-reload').addEventListener('click', () => {
      location.reload();
    });

    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('Team Helper: Настройки', openPanel);
    }

    log('Панель настроек готова');
  }

  // ==================================================================
  // ЗАПУСК
  // ==================================================================

  function start() {
    // На send-me-pay.com — только помощник для тикетов SMP (ключ доступа и
    // фильтр по номеру): функции списка тикетов там не нужны
    if (isSmpPage()) {
      if (isFeatureEnabled('txScreen') || isFeatureEnabled('walletLookup')) initSmpBridge();
      return;
    }
    initSettingsPanel();
    if (shouldRun('filePreview')) initFilePreview();
    if (shouldRun('prevStatus')) initPrevStatus();
    if (shouldRun('limitsFinder')) initLimitsFinder();
    if (shouldRun('adminDirectory')) initAdminDirectory();
    if (shouldRun('messengerId')) initMessengerId();
    if (shouldRun('autoDateRange')) initAutoDateRange();
    if (shouldRun('ticketCopy')) initTicketCopy();
    if (shouldRun('commentTemplates')) initCommentTemplates();
    if (shouldRun('fileButtons')) initFileButtons();
    if (shouldRun('cellCopy')) initCellCopy();
    if (shouldRun('filterShare')) initFilterShare();
    if (shouldRun('columnCopy')) initColumnCopy();
    if (shouldRun('txScreen')) initTxScreen();
    if (shouldRun('walletLookup')) initWalletLookup();
    log('Скрипт запущен на', window.location.pathname);
  }

  if (document.body) {
    start();
  } else {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  }

})();
