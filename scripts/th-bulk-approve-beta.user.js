// ==UserScript==
// @name         TH Management — Bulk Approve Tickets (BETA)
// @namespace    th-management-bulk-approve-beta
// @version      0.41
// @description  Открывает каждый видимый тикет и переводит его в целевой статус, нажав Apply: "Bulk Approve (225)" — для тикетов с External Status "Approved (M)" выставляет "225 Approved by agent" (перед прогоном можно вставить список Ticket ID, и тогда скрипт сам подставляет их в фильтр страницы пачками по 100, либо нажать «Запустить по экрану» и работать с тем, что уже выведено); "Bulk Response (239)" — для тикетов, у которых транзакция в статусе rejected, а External Status — один из семи (The money has not been sent, cancel it (M); Adjust the payout amount (M); 185; 191; 199; 203; 238), выставляет "239 Response to user (M)" (если в списке Amount = 0, сумма берётся из колонки Transaction Amount и вписывается числом в поле Amount by receipt, после чего скрипт проверяет, что она действительно сохранилась; если взять нечего или сумма не сохранилась — тикет выносится в отдельный список). Колонки ищутся по названию в шапке таблицы (с резервным номером на случай, если названия не найдены). Ловит swal2-окна (кроме "OK!") и выводит список тикет-Transaction ID в финальном alert для ручной проверки на дубликаты. В конце показывает итоговое окно, из которого можно скопировать таблицу «Ticket ID / Transaction ID / Amount» для учёта. В сводке видно, сколько обработанных тикетов были свежими, а сколько зависшими (по колонке Processing Date). Третий режим — «по списку (225)»: оператор приносит список «Ticket ID → Transaction ID», скрипт вписывает номер транзакции в тикеты, у которых он пуст, и закрывает их как 225; с включённым автопилотом он сам подставляет тикеты из списка в фильтр страницы пачками по 100 и нажимает Apply, пока список не кончится. Есть кнопка СТОП.
// @match        https://th-managment.com/en/admin/backoffice/paymentsupport*
// @match        https://managment.io/en/admin/backoffice/paymentsupport*
// @match        https://my-managment.com/en/admin/backoffice/paymentsupport*
// @grant        none
// @updateURL    https://raw.githubusercontent.com/partenkoEgor/Monitoring/main/scripts/th-bulk-approve-beta.user.js
// @downloadURL  https://raw.githubusercontent.com/partenkoEgor/Monitoring/main/scripts/th-bulk-approve-beta.user.js
// ==/UserScript==

// ОБКАТОЧНАЯ ВЕРСИЯ. Основана на th-bulk-approve.user.js 2.10.
//
// Живёт отдельным файлом, чтобы команда продолжала работать на стабильном
// скрипте, пока новое проверяется на бою. Это ВРЕМЕННЫЙ файл: когда обкатка
// закончится, содержимое уезжает в основной скрипт, а этот удаляется —
// порядок переноса расписан в README, раздел про бету.
//
// От стабильного отличается только тем, что обязано отличаться: шапкой,
// id элементов на странице, подписями кнопок и префиксом в консоли. Имена
// window.__bulkApprove* намеренно оставлены прежними, чтобы обратный перенос
// был копированием, а не вылавливанием переименований.

(function () {
  'use strict';

  // ------------------------------------------------------------------
  // НАСТРОЙКИ — при необходимости поправь под реальную разметку
  // ------------------------------------------------------------------
  const CONFIG = {
    // Пауза между шагами (мс) — если Vue не успевает среагировать, увеличь
    stepDelay: 250,
    // Максимальное время ожидания появления/исчезновения элемента (мс)
    waitTimeout: 8000,
    // Пауза между обработкой тикетов
    betweenTicketsDelay: 2000,
    // Сколько ждать возвращения таблицы, если она вдруг стала пустой
    // (перезагрузка страницы, ошибки сервера, повторное применение фильтров)
    tableReloadTimeout: 15000,
    // Сколько ждать, пока оператор закроет висящее окно сайта, прежде чем
    // остановить прогон
    blockingPopupTimeout: 5000,
    // Столько ошибок подряд — и прогон останавливается сам
    maxConsecutiveFailures: 3,
    // Проверять после Apply, что подставленная сумма действительно сохранилась
    // (см. verifyAmountSaved). Выключать стоит только для отладки: без этого
    // тикет может закрыться со статусом, но без суммы, и никто не заметит.
    verifyAmountSaved: true,
    // Сколько ждать (мс), пока значение появится в строке таблицы после Apply
    // (с 3.3.1 / 0.32): на медленном сайте таблица перечитывается не сразу
    verifyRowWait: 5000,
    // Сколько ждать (мс), пока окно Edit при перепроверке заполнит поле
    verifyFieldLoadTimeout: 6000,
    // Сколько раз открыть окно, если поле так и осталось пустым, и пауза (мс)
    // между попытками — прежде чем объявить, что значение не сохранилось
    verifyFieldAttempts: 2,
    verifyRetryDelay: 5000,
    // С какого возраста тикет считается зависшим (часы). Возраст берётся из
    // колонки Processing Date и считается на момент обработки тикета.
    staleAfterHours: 24,

    // ── Догрузка данных после ввода Transaction ID ────────────────────
    // Вписав номер транзакции, сайт идёт за её данными и дозаполняет
    // остальные поля окна. Трогать Status до конца этой загрузки нельзя:
    // ответ сервера перетирает выбранный статус.
    //
    // Замеры на боевой странице (дважды, разброс менее 50 мс): сайт шлёт ДВЕ
    // независимые волны запросов от одного события ввода — первую примерно
    // через 500 мс, вторую примерно через 3000 мс, и между ними 2,4 секунды
    // полной тишины. Поэтому ждать «тишину после последнего ответа» нельзя:
    // она закончилась бы ровно в этом разрыве.
    transactionLoadEndpoints: [
      'checkPaymentSupportRequestByTrxId', // занята ли транзакция другим тикетом
      'getTransactionInfo',
      'GetSubAgentInfo',
    ],
    // Ждём ИМЕННО этот запрос, а не время. Два замера одинаково показали
    // старт второй волны около 3000 мс от ввода, но теми же данными не
    // отличается гипотеза «волна идёт от ответа первой» — в обоих замерах
    // первая ответила одинаково быстро. Если верна вторая гипотеза, на
    // тикете с медленным сервером волна уедет дальше любого разумного
    // порога. Ожидание самого запроса снимает вопрос целиком.
    transactionLoadSecondWave: 'getTransactionInfo',
    // Своя граница для второй волны: у тикета с несуществующей транзакцией
    // её может не быть вовсе, и без отдельного срока такой тикет висел бы
    // весь transactionLoadTimeout.
    transactionLoadSecondWaveTimeout: 8000,
    // Нижняя граница от момента ввода — страховка на случай, не учтённый выше
    transactionLoadSettleAfterInput: 5000,
    // И не раньше этого с последнего ответа
    transactionLoadQuietPeriod: 800,
    // Сколько ждать ПЕРВОГО запроса. Не ушёл — значит сайт не увидел ввод
    transactionLoadFirstRequestTimeout: 3000,
    // Жёсткий потолок ожидания догрузки
    transactionLoadTimeout: 20000,
    // Как часто перепроверять журнал, пока ждём
    transactionLoadPollInterval: 150,

    // ── Автопилот: скрипт сам набирает пачки тикетов в фильтр ─────────
    // Ровно столько тикетов умещается на одну страницу выдачи. Больше —
    // и сайт включает пагинацию, а ею пользоваться нельзя: страницы
    // нестабильны, и прогон по ним молча терял бы тикеты.
    autopilotChunkSize: 100,
    // Сколько ждать, пока таблица перестроится после Apply
    autopilotTableTimeout: 40000,
    // Не раньше этого от нажатия Apply. Vue сносит старую таблицу не
    // мгновенно, и без этой паузы мы приняли бы ещё не тронутую выдачу
    // предыдущей пачки за новую.
    autopilotTableSettleMin: 1500,
    // Столько состав таблицы не должен меняться, чтобы считать её готовой
    autopilotTableQuietPeriod: 1000,
    // Пустая выдача — законный исход (в пачке нет ни одного живого тикета),
    // но отличить её от «ещё грузится» можно только временем
    autopilotEmptyConfirm: 8000,
    // Столько пустых пачек подряд — и прогон останавливается. Триста
    // тикетов подряд, которых сайт не показал, — это сломанный фильтр,
    // а не совпадение.
    autopilotMaxEmptyChunks: 3,
    // Пауза между пачками
    autopilotBetweenChunksDelay: 1500,

    // ── Проверка списка на сайте до прогона (с 0.16) ──────────────────
    // Скрипт повторяет запрос, которым страница грузит таблицу, подставив в
    // него номера из списка, и до первого окна Edit узнаёт статус каждого
    // тикета. Пачка та же, что у автопилота: столько строк сайт отдаёт на
    // одну страницу выдачи (perPage в запросе страницы).
    precheckChunkSize: 100,
    // Пауза между запросами проверки — чтобы не долбить сайт подряд
    precheckBetweenRequestsDelay: 300,
    // Сколько раз повторить запрос, если сайт ответил «перегружен» (429/5xx)
    // или ещё собирает выдачу; пауза растёт с каждой попыткой
    precheckRetries: 3,
    precheckRetryDelay: 1000,
    // Предохранитель от бесконечного листания одной пачки
    precheckMaxPages: 20,
    // Сколько ждать, пока страница отправит свой запрос после нажатия Apply
    precheckTemplateTimeout: 10000,
    // Состояние тикетов, колонка Date of ticket update: сколько историй
    // тикетов спрашивать одновременно и пауза между запросами потока (мс)
    historyConcurrency: 2,
    historyBetweenRequestsDelay: 200,
    // Справочник сотрудников (Confluence, колонка «Сотрудник»): сколько ждать (мс)
    staffTimeout: 15000,
    // Проверка дублей до прогона (с 0.17): тот же запрос, которым окно Edit
    // спрашивает сайт, не занята ли транзакция, — сразу после ввода номера.
    // Ответ { data: { id: null } } — свободна, { data: { id: N } } — уже у
    // обращения N. Запрос только спрашивает и ничего не меняет.
    duplicateCheckUrl: '/admin/paymentconsultant/checkPaymentSupportRequestByTrxId',
    // Сколько таких запросов держать в работе одновременно. На 0.17 было 4 —
    // и сайт отбивал часть из них ответом 529 «слишком много запросов».
    duplicateCheckConcurrency: 2,
    // Пауза после каждого запроса у каждого из одновременных потоков
    duplicateCheckDelay: 150,

    // ── Проверка запроса сохранения (с 0.19) ──────────────────────────
    // Apply в окне Edit отправляет POST …/admin/backoffice/RequestsProceed
    // (форма: requestId, externalStatusId, transactionId, …). Во время прогона
    // скрипт сверяет его до отправки и не пропускает несовпадающий.
    saveEndpoint: 'RequestsProceed',
    // Сколько после закрытия окна ждать ответа сервера на сохранение
    saveResponseWait: 3000,

    // ── Сессия во время прогона (с 0.16) ──────────────────────────────
    // Длинный прогон идёт часами. Раз в столько скрипт делает лёгкий запрос
    // к сайту: он и продлевает сессию, и показывает, что она ещё жива.
    keepaliveInterval: 180000,
    // Ответ «страница входа» перепроверяется через столько, прежде чем
    // остановить прогон: один странный ответ — ещё не истёкшая сессия
    sessionRecheckDelay: 5000,
  };

  // ------------------------------------------------------------------
  // WORKFLOWS — каждый описывает свой вариант массовой обработки:
  // какие тикеты брать (по External Status) и в какой статус их переводить.
  // Кнопка на экране создаётся по одной на каждый workflow.
  // ------------------------------------------------------------------
  // Один и тот же матчер статуса используют два режима — обычный 225 и 225
  // по списку. Держим его в одном месте, чтобы копии не разъехались.
  const MATCH_225 = (text) => {
    const t = text.trim().toLowerCase();
    return t.includes('225') && t.includes('approved by agent');
  };

  const WORKFLOWS = [
    {
      id: '225',
      buttonLabel: 'BETA Bulk Approve (225)',
      buttonColor: '#2ABFCF',
      // Обрабатывать тикет только если его External Status есть в этом списке
      // (без учёта регистра, лишних пробелов и числового кода в начале —
      // см. normalizeExternalStatus). Остальные тикеты пропускаются.
      requiredExternalStatuses: ['Approved (M)'],
      // Перед прогоном спрашиваем список Ticket ID. Он НЕ обязателен: в
      // окне есть «Запустить по экрану» — прежнее поведение этой кнопки.
      // Со списком включается автопилот, и скрипт сам набирает тикеты в
      // фильтр страницы пачками, как в режиме «по списку (225)».
      allowTicketIdList: true,
      // Текст, который печатается в поле поиска статуса (как это делает человек)
      searchTerm: '225',
      // Текст, который должен встречаться в опции статуса (нечувствительно к регистру)
      statusMatch: MATCH_225,
      // Только для текста в диалогах подтверждения/отчёта
      targetStatusLabel: '225 Approved by agent',
      // id статуса в запросе сохранения (externalStatusId) — по списку
      // статусов сайта GetRequestStatusesExternal: «225 Approved by agent (M)»
      // = id 212. Не путать с «212 Another project (M)»: у того 212 — это
      // код в названии, а id 388.
      saveStatusId: 212,
    },
    {
      id: '239',
      buttonLabel: 'BETA Bulk Response (239)',
      buttonColor: '#8E6FCE',
      // Пул статусов намеренно широкий: в Response to user закрывают любой
      // вывод, по которому транзакция отклонена, а причина отказа у каждого
      // своя — отсюда и разные External Status. Что именно объединяет эти
      // тикеты, проверяется отдельно, по колонке Transaction Status
      // (см. requiredTransactionStatus).
      requiredExternalStatuses: [
        'The money has not been sent, cancel it (M)',
        'Adjust the payout amount (M)',
        '185 Limit reached on the recipient side (M)',
        "191 Recipient's details are not correct (M)",
        '199 Request statement for payout (M)',
        '203 Sent (M)',
        '238 Revision needed (M)',
        // Те же по смыслу статусы у тикетов SMP (с 0.34): названия те же, но
        // без «(M)» и со своими кодами; «Sent» и «Revision needed» у SMP —
        // 52 и 81 вместо 203 и 238
        '43 Limit reached on the recipient side',
        "46 Recipient's details are not correct",
        '50 Request statement for payout',
        '52 Sent',
        '53 The money has not been sent, cancel it',
        '38 Adjust the payout amount',
        '81 Revision needed',
      ],
      // Обязательное условие: транзакция должна быть отклонена. Один External
      // Status этого не гарантирует — например «203 Sent (M)» стоит и у
      // нормальных отправок, где закрывать тикет ответом пользователю нельзя.
      // Если колонки Transaction Status на экране нет, прогон не начнётся:
      // проверить условие нечем, а обрабатывать «на авось» тут слишком дорого.
      requiredTransactionStatus: 'rejected',
      // Ищем по общей части названия: у BT M и у SMP «Response to user» свой
      searchTerm: 'Response to user',
      // Цели (с 0.34): тикету BT M — «239 Response to user (M)», тикету SMP —
      // «70 Response to user». Совпадение точное: «… Response to user
      // (limit)» и подобные не подходят. Какую из двух брать, решает
      // «семейство» тикета: статус с «(M)» → цель с «(M)», без — без.
      targetStatuses: [
        { name: '239 Response to user (M)', id: 219 },
        { name: '70 Response to user', id: 331 },
      ],
      statusMatch: (text) =>
        ['239 Response to user (M)', '70 Response to user'].some(
          (name) => normStatusName(name) === normStatusName(text)
        ),
      targetStatusLabel: '239 Response to user (M) / 70 Response to user (SMP)',
      // «239 Response to user (M)» = id 219 в списке статусов сайта
      saveStatusId: 219,
      // У части тикетов 239 в колонке Amount стоит 0. Раньше их просто
      // пропускали, и оператор доделывал руками: копировал сумму из колонки
      // Transaction Amount в поле "Amount by receipt" и менял статус. Теперь
      // скрипт делает это сам, а после Apply проверяет, что сумма реально
      // сохранилась (см. verifyAmountSaved). Если брать нечего (Transaction
      // Amount пуст, не число или тоже 0) — тикет по-прежнему пропускается и
      // уходит в список для ручной проверки.
      fillAmountFromTransaction: true,
    },
    {
      // Тикеты, которые надо закрыть как 225, но у которых не заполнен
      // Transaction ID — сайт без него закрыть не даст. Номера транзакций
      // оператор приносит списком «Ticket ID → Transaction ID» из своей
      // таблицы; скрипт спрашивает этот список перед прогоном.
      //
      // Отбор двойной: тикет должен быть И в списке, И в нужном External
      // Status. Список сам по себе — данные, набранные руками, и опечатка в
      // номере не должна закрывать случайный тикет.
      id: '225-list',
      buttonLabel: 'BETA Bulk Approve по списку (225)',
      buttonColor: '#E0A02C',
      requiredExternalStatuses: ['Approved (M)'],
      searchTerm: '225',
      statusMatch: MATCH_225,
      targetStatusLabel: '225 Approved by agent',
      // id статуса в запросе сохранения (externalStatusId) — по списку
      // статусов сайта GetRequestStatusesExternal: «225 Approved by agent (M)»
      // = id 212. Не путать с «212 Another project (M)»: у того 212 — это
      // код в названии, а id 388.
      saveStatusId: 212,
      fillTransactionIdFromList: true,
    },
    {
      // Отправка на обработку (с 0.29): к Inside comment каждого тикета
      // дописывается один и тот же текст — через « // », старый комментарий
      // не стирается — и ставится статус «209 Sent for processing (M)».
      // Берутся только тикеты BT M в статусе Approved (M).
      id: 'sfp',
      buttonLabel: 'BETA Sent for processing (209)',
      buttonColor: '#3A8F5C',
      requiredExternalStatuses: ['Approved (M)'],
      // Колонка Ticket type таблицы (поле requestTypeName ответа сайта)
      requiredTicketType: 'BT M',
      allowTicketIdList: true,
      searchTerm: '209',
      statusMatch: (text) => {
        const t = text.trim().toLowerCase();
        return t.includes('209') && t.includes('sent for processing');
      },
      targetStatusLabel: '209 Sent for processing (M)',
      // «209 Sent for processing (M)» = id 204 в списке статусов сайта
      // (у «55 Sent for processing» другого типа тикетов id 317)
      saveStatusId: 204,
      appendComment: true,
      // Своя память списка: обработанное здесь — не обработанное в 225
      storageKey: 'th-bulk-approve:sfp-list:v1-beta',
    },
    {
      // Статус по списку (с 0.33): любой статус из справочника сайта по
      // списку Ticket ID, через окно Edit. Какой статус выставить и из каких
      // текущих External Status брать тикеты, оператор выбирает в окне
      // списка; комментарий в Inside comment — по желанию (дописывается
      // через « // »). Тип тикета любой: если у тикета в окне Edit нет
      // выбранного статуса, он пропускается. Поля searchTerm, statusMatch,
      // saveStatusId и requiredExternalStatuses заполняет buildCustomWorkflow
      // по выбору в окне.
      id: 'status-list',
      buttonLabel: 'BETA Статус по списку',
      buttonColor: '#C2185B',
      customStatus: true,
      requiredExternalStatuses: [],
      allowTicketIdList: true,
      commentOptional: true,
      skipIfStatusMissing: true,
      targetStatusLabel: '(выбирается в окне)',
      storageKey: 'th-bulk-approve:status-list:v1-beta',
    },
  ];

  // Общее состояние выполнения (используется кнопкой СТОП)
  const state = {
    isRunning: false,
    stopRequested: false,
  };

  // Причина автоматической остановки прогона (залипшая модалка и т.п.);
  // показывается в финальном alert вместо "Остановлено пользователем"
  let runAbortReason = null;

  // ------------------------------------------------------------------
  // Человеческие формулировки для технических кодов ошибок (reason).
  // Раньше в итоговом окне была только цифра «Ошибок: N», а расшифровка
  // лежала в консоли — оператор не знал ни какие тикеты упали, ни почему.
  // Ключи должны совпадать с reason в результатах processTicket.
  // ------------------------------------------------------------------
  const REASON_LABELS = {
    'row-disappeared': 'строка исчезла из таблицы — тикет даже не открывали',
    'no-edit-link': 'в строке нет кнопки Edit',
    'modal-not-shown': 'окно Edit не открылось',
    'modal-title-unreadable': 'не удалось прочитать номер тикета в заголовке окна — ничего не меняли',
    'modal-ticket-mismatch': 'открылся ДРУГОЙ тикет — ничего не меняли',
    'transaction-not-rejected': 'транзакция не в статусе rejected — тикет не открывали',
    'no-transaction-status-column':
      'не удалось прочитать колонку Transaction Status — не с чем сверять, тикет не открывали',
    // У этой причины есть своя строка в сводке, но формулировка нужна и здесь:
    // в режиме по списку такой тикет попадает в список «посмотреть глазами».
    'wrong-external-status': 'External Status тикета не подходит для этого режима — не трогали',
    'not-in-list': 'тикета нет в поданном списке — не трогали',
    'target-family-mismatch':
      'в окне Edit нет «Response to user» для типа этого тикета (BT M — «239 … (M)», SMP — «70 …») — ничего не меняли',
    'status-not-offered':
      'в окне Edit у этого тикета нет выбранного статуса (видимо, другой тип тикета) — ничего не меняли',
    'wrong-ticket-type': 'тип тикета (колонка Ticket type) не подходит для этого режима — не трогали',
    'no-ticket-type-column':
      'не удалось прочитать колонку Ticket type — не с чем сверять, тикет не открывали',
    'no-comment-field': 'в окне нет поля Comment (internal) — дописать комментарий некуда, статус не меняли',
    'comment-not-accepted':
      'сайт не принял дописанный комментарий (поле сбросилось) — статус не меняли',
    'transaction-id-mismatch':
      'Transaction ID уже заполнен, и не тем номером, что в списке — ничего не меняли, нужна ручная проверка ' +
      '(если номер в тикете неверный — прогони список с галочкой «Переписывать Transaction ID»)',
    'no-transaction-id-field': 'в окне нет поля Transaction ID — вписать некуда',
    'popup-before-apply':
      'перед Apply на экране висело окно сайта — Apply не нажимали, тикет не тронут',
    'transaction-duplicate-known':
      'в прошлом прогоне сайт сказал, что транзакция занята другим обращением — тикет не открывали',
    'transaction-duplicate':
      'сайт сказал, что эта транзакция уже занята другим обращением — статус НЕ меняли, ' +
      'Apply НЕ нажимали, тикет нужно разобрать руками',
    'unknown-popup':
      'сайт показал незнакомое окно — статус НЕ меняли, Apply НЕ нажимали, прогон остановлен',
    'transaction-id-not-accepted':
      'сайт не принял вписанный Transaction ID (поле сбросилось) — статус не меняли',
    'transaction-load-not-started':
      'сайт не среагировал на вписанный Transaction ID (не ушёл ни один запрос) — статус не меняли',
    'transaction-load-timeout':
      'сайт не закончил догружать данные транзакции — статус не меняли, проверь вручную',
    'no-amount-receipt-field': 'в окне нет поля Amount by receipt — сумму вписать некуда',
    'amount-format-unclear': 'не понял формат суммы в Transaction Amount — не стал рисковать и вписывать',
    'amount-not-accepted': 'сайт не принял вписанную сумму (поле сбросилось) — ничего не меняли, проверь вручную',
    'no-status-field': 'в окне не появилось поле Status (сайт не отрисовал форму)',
    'no-multiselect-tags': 'поле Status непривычной вёрстки — скрипт его не понял',
    'dropdown-not-opened-or-no-match': 'не открылся список статусов или нужного статуса в нём нет',
    'no-apply-button': 'не найдена кнопка Apply',
    'modal-not-closed': 'нажали Apply, но окно не закрылось — ПРОВЕРЬ ВРУЧНУЮ, сохранился ли статус',
    'save-blocked': 'защита сохранения не пропустила запрос: он ушёл бы не с тем тикетом, статусом или номером — тикет НЕ изменён',
    'save-rejected': 'сервер ответил, что сохранение не прошло — ПРОВЕРЬ ВРУЧНУЮ',
    'blocking-popup': 'на экране висело незакрытое окно сайта',
    'stale-modal-before-edit': 'не закрылось окно от предыдущего тикета',
    exception: 'непредвиденная ошибка скрипта (подробности в консоли)',
  };

  // Закрыт ли тикет из списка. Один предикат на живой счётчик в панели и на
  // итоговый отчёт: две копии этого условия однажды разойдутся, и человек
  // увидит в панели одно число, а в отчёте другое.
  //
  // «Вписали, но не проверили» закрытым НЕ считается: непроверенный тикет
  // должен остаться в списке и попасть под следующий прогон.
  function isListTicketClosed(result) {
    return (
      result.status === 'success' &&
      result.txVerified !== 'not-saved' &&
      result.txVerified !== 'unverified'
    );
  }

  function describeReason(reason) {
    return REASON_LABELS[reason] || `неизвестная причина: ${reason}`;
  }

  // Спец. класс ошибки, которым прерываем цепочку await'ов при нажатии СТОП
  class StopSignal extends Error {}

  // ------------------------------------------------------------------
  // ЖУРНАЛ СЕТЕВЫХ ЗАПРОСОВ.
  //
  // Нужен ровно для одного: поймать момент, когда сайт закончил догружать
  // данные после ввода Transaction ID. По DOM это не ловится — между вводом
  // и обновлением полей 3,6 секунды тишины, а само обновление может свестись
  // к паре секунд в поле даты, которых на другом тикете не будет вовсе.
  //
  // Обёртка СТРОГО пассивная: отмечает старт и финиш, возвращает ровно то,
  // что вернул оригинал, не трогает аргументы и не глотает ошибки.
  // ------------------------------------------------------------------
  const requestLog = { seq: 0, entries: [] };
  const MAX_REQUEST_LOG = 200;

  function noteRequestStart(url) {
    const entry = {
      id: ++requestLog.seq,
      url: String(url == null ? '' : url),
      startedAt: Date.now(),
      finishedAt: null,
    };
    requestLog.entries.push(entry);
    if (requestLog.entries.length > MAX_REQUEST_LOG) {
      requestLog.entries.splice(0, requestLog.entries.length - MAX_REQUEST_LOG);
    }
    return entry;
  }

  function installRequestLog() {
    // Флаг-часовой: при повторной инъекции скрипта две обёртки поверх друг
    // друга давали бы двойные записи.
    if (window.__bulkApproveRequestLogInstalled) return;
    window.__bulkApproveRequestLogInstalled = true;

    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;

    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      try {
        this.__bulkApproveUrl = url;
        this.__bulkApproveMethod = method;
      } catch (e) {
        /* журнал не имеет права мешать запросу */
      }
      return origOpen.call(this, method, url, ...rest);
    };

    // Заголовки запроса нужны только запросу списка тикетов: с ними (в том
    // числе с защитным токеном) скрипт потом повторяет его сам
    if (typeof origSetHeader === 'function') {
      XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
        try {
          if (!this.__bulkApproveHeaders) this.__bulkApproveHeaders = {};
          this.__bulkApproveHeaders[name] = value;
        } catch (e) {
          /* см. выше */
        }
        return origSetHeader.call(this, name, value);
      };
    }

    XMLHttpRequest.prototype.send = function (...args) {
      // Сохранение тикета во время прогона — сначала сверка. Не прошло —
      // запрос не уходит на сервер вовсе.
      let save = null;
      try {
        save = inspectSaveRequest(this.__bulkApproveMethod, this.__bulkApproveUrl, args[0]);
      } catch (e) {
        /* см. выше */
      }
      if (save && save.block) return undefined;
      if (save && save.guard) {
        const xhr = this;
        const guard = save.guard;
        this.addEventListener('loadend', () => {
          noteSaveResponse(guard, xhr.status, typeof xhr.responseText === 'string' ? xhr.responseText : '');
        });
      }
      try {
        const entry = noteRequestStart(this.__bulkApproveUrl);
        this.addEventListener('loadend', () => {
          entry.finishedAt = Date.now();
        });
        noteListRequest(this.__bulkApproveMethod, this.__bulkApproveUrl, args[0], this.__bulkApproveHeaders);
        // Справочник статусов (с 0.33) — ответ запроса, который страница
        // шлёт при открытии окна Edit
        if (isStatusDirectoryUrl(this.__bulkApproveUrl)) {
          const xhr = this;
          this.addEventListener('loadend', () => {
            try {
              noteStatusDirectory(
                typeof xhr.response === 'object' && xhr.response !== null
                  ? JSON.stringify(xhr.response)
                  : xhr.responseText
              );
            } catch (e) {
              /* см. выше */
            }
          });
        }
      } catch (e) {
        /* см. выше */
      }
      return origSend.apply(this, args);
    };

    const origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      // Свои запросы (проверка списка, продление сессии) скрипт шлёт мимо
      // журнала: иначе ожидание «сайт догрузил таблицу» приняло бы их за
      // запросы страницы.
      window.__bulkApproveNativeFetch = origFetch;
      window.fetch = function (input, ...rest) {
        let save = null;
        try {
          const init0 = rest[0] || {};
          save = inspectSaveRequest(
            init0.method || (input && input.method) || 'GET',
            input && input.url ? input.url : input,
            init0.body
          );
        } catch (e) {
          /* см. выше */
        }
        if (save && save.block) {
          return Promise.reject(new TypeError('Bulk Approve: сохранение остановлено защитой скрипта'));
        }
        let entry = null;
        try {
          entry = noteRequestStart(input && input.url ? input.url : input);
          const init = rest[0] || {};
          noteListRequest(
            init.method || (input && input.method) || 'GET',
            input && input.url ? input.url : input,
            init.body,
            headersToObject(init.headers)
          );
        } catch (e) {
          /* см. выше */
        }
        const done = () => {
          if (entry) entry.finishedAt = Date.now();
        };
        let result;
        try {
          result = origFetch.call(this, input, ...rest);
        } catch (e) {
          done();
          throw e;
        }
        if (result && typeof result.then === 'function') {
          if (save && save.guard) {
            const guard = save.guard;
            result
              .then((r) => r.clone().text().then((t) => noteSaveResponse(guard, r.status, t)))
              .catch(() => noteSaveResponse(guard, 0, ''));
          }
          if (isStatusDirectoryUrl(input && input.url ? input.url : input)) {
            result
              .then((r) => r.clone().text().then((t) => noteStatusDirectory(t)))
              .catch(() => {});
          }
          // Возвращаем ИСХОДНЫЙ промис: цепочка вызывающего не меняется
          result.then(done, done);
        } else {
          done();
        }
        return result;
      };
    }
  }

  // Отметка «сейчас» в журнале: всё, что стартовало позже неё, относится к
  // текущему шагу, а не к тому, что висело на странице раньше.
  function requestLogMark() {
    return requestLog.seq;
  }

  function matchesEndpoint(url, needle) {
    // Пустой адрес — не совпадение ни с чем. В замерах попадался запрос,
    // у которого URL не прочитался; такие просто не считаются отслеживаемыми
    // и не должны ронять ожидание.
    return url !== '' && url.toLowerCase().includes(String(needle).toLowerCase());
  }

  // Сколько запросов, начатых после отметки, ещё не завершились. В отличие
  // от trackedRequestsSince здесь не важно, куда запрос шёл: за выдачей
  // таблицы сайт ходит с пустым URL (проверено на боевой странице), и
  // опознать этот запрос по адресу невозможно — считаем любые.
  function requestsInFlightSince(mark) {
    return requestLog.entries.filter((e) => e.id > mark && e.finishedAt === null).length;
  }

  function trackedRequestsSince(mark) {
    return requestLog.entries.filter(
      (e) =>
        e.id > mark &&
        CONFIG.transactionLoadEndpoints.some((needle) => matchesEndpoint(e.url, needle))
    );
  }

  // ------------------------------------------------------------------
  // ПРОВЕРКА ЗАПРОСА СОХРАНЕНИЯ (с 0.19).
  //
  // Apply в окне Edit отправляет RequestsProceed: номер тикета (requestId),
  // статус (externalStatusId — id из списка статусов сайта) и Transaction ID.
  // Это то, что реально уйдёт на сервер, — и последняя точка, где ещё можно
  // не дать чужой транзакции уехать не в тот тикет.
  //
  // Во время прогона скрипт ВЗВОДИТ проверку перед своим нажатием Apply и
  // пропускает сохранение, только если в нём ровно тот тикет, нужный статус
  // и (в режиме «по списку») номер из списка. Иначе запрос не отправляется
  // вовсе, тикет остаётся нетронутым, прогон останавливается. Сохранение во
  // время прогона, которого скрипт не начинал, тоже не уходит.
  //
  // Вне прогона (человек работает руками) скрипт этот запрос не трогает.
  // Сам скрипт этот запрос не отправляет никогда.
  // ------------------------------------------------------------------
  let saveGuard = null; // { ticketId, statusId, expectedTx, expectedComment, seen, response, blocked }

  function armSaveGuard(ticketId, workflow, expectedTx, expectedComment, statusIdOverride) {
    saveGuard = {
      ticketId: String(ticketId),
      statusId: String(workflow.saveStatusId),
      // У одного статуса в справочнике бывает несколько id — по одному на
      // тип тикета (режим «Статус по списку», с 0.33). Подходит любой из них.
      // У Bulk Response для BT M и SMP (с 0.34) id выбран по тикету — только он
      statusIds: (statusIdOverride != null
        ? [statusIdOverride]
        : workflow.saveStatusIds || [workflow.saveStatusId]
      ).map((id) => String(id)),
      expectedTx: expectedTx == null || expectedTx === '' ? null : String(expectedTx),
      // Режим Sent for processing: Inside comment, который должен уйти (с 0.29)
      expectedComment: expectedComment == null ? null : String(expectedComment),
      seen: [],
      response: null,
      blocked: null,
    };
    return saveGuard;
  }

  function disarmSaveGuard(guard) {
    if (saveGuard === guard) saveGuard = null;
  }

  // Значение поля из тела запроса: форма, строка параметров или JSON.
  // undefined — тело прочитать не удалось.
  function readRequestField(body, name) {
    if (body == null) return undefined;
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      const v = body.get(name);
      return v == null ? null : String(v);
    }
    if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
      const v = body.get(name);
      return v == null ? null : String(v);
    }
    if (typeof body === 'string') {
      try {
        const obj = JSON.parse(body);
        if (obj && typeof obj === 'object') return obj[name] == null ? null : String(obj[name]);
      } catch (e) {
        const v = new URLSearchParams(body).get(name);
        return v == null ? null : String(v);
      }
    }
    return undefined;
  }

  // null — не наш запрос или прогон не идёт; { block: true } — не пускать;
  // { guard } — пропущен, ответ запишется в guard.
  function inspectSaveRequest(method, url, body) {
    if (String(method || '').toUpperCase() !== 'POST') return null;
    if (!matchesEndpoint(String(url == null ? '' : url), CONFIG.saveEndpoint)) return null;
    if (!state.isRunning) return null;

    const block = (why) => {
      const text =
        `ЗАЩИТА СОХРАНЕНИЯ: ${why}. Запрос на сервер НЕ отправлен — тикет не изменён. ` +
        `Прогон остановлен: проверь этот тикет вручную, обнови страницу и запусти заново.`;
      console.error(`[BulkApproveBETA] ${text}`);
      if (saveGuard) {
        // Остановку оформит обработка тикета: ей надо сначала закрыть окно
        saveGuard.blocked = text;
      } else {
        if (!runAbortReason) runAbortReason = text;
        state.stopRequested = true;
        updateButtonsUI();
      }
      return { block: true };
    };

    const requestId = readRequestField(body, 'requestId');
    if (!saveGuard) {
      return block(
        `во время прогона страница отправила сохранение тикета ${requestId || '(не прочитал номер)'}, ` +
        `хотя скрипт ничего не сохранял`
      );
    }
    const g = saveGuard;
    if (requestId === undefined) return block(`не смог прочитать запрос сохранения тикета ${g.ticketId}`);
    if (extractTicketNumber(requestId) !== extractTicketNumber(g.ticketId)) {
      return block(`уходило сохранение тикета ${requestId || '(пусто)'}, а в работе тикет ${g.ticketId}`);
    }
    const statusId = readRequestField(body, 'externalStatusId');
    if (!g.statusIds.includes(String(statusId).trim())) {
      return block(
        `тикет ${g.ticketId}: уходил статус с id ${statusId == null ? '(нет поля)' : statusId}, ` +
        `а нужен id ${g.statusIds.join(' или ')}`
      );
    }
    if (g.expectedTx !== null) {
      const tx = readRequestField(body, 'transactionId');
      if (String(tx == null ? '' : tx).trim() !== g.expectedTx) {
        return block(
          `тикет ${g.ticketId}: уходил Transaction ID "${tx == null ? '' : tx}", ` +
          `а по списку должен быть "${g.expectedTx}"`
        );
      }
    }
    if (g.expectedComment !== null) {
      const comment = readRequestField(body, 'commentSupport');
      if (String(comment == null ? '' : comment).trim() !== g.expectedComment.trim()) {
        return block(
          `тикет ${g.ticketId}: уходил Inside comment "${comment == null ? '' : comment}", ` +
          `а должен был "${g.expectedComment}"`
        );
      }
    }
    g.seen.push({ requestId, statusId, at: Date.now() });
    return { guard: g };
  }

  // Ответ сервера на пропущенное сохранение: { data: { success: true,
  // message: "ОК!" }, success: true } — принято, всё остальное — нет.
  function noteSaveResponse(guard, status, text) {
    let ok = false;
    let message = '';
    try {
      const json = JSON.parse(text);
      ok = !!(json && json.success === true && json.data && json.data.success === true);
      message = (json && json.data && json.data.message) || (json && json.message) || '';
    } catch (e) {
      message = status ? `сайт ответил ${status}` : 'ответа нет';
    }
    guard.response = { ok, status, message: String(message) };
  }

  // ------------------------------------------------------------------
  // ЗАПРОС СПИСКА ТИКЕТОВ (с 0.16).
  //
  // Таблицу страница грузит одним POST-запросом: в теле все фильтры, номера
  // Ticket ID — строкой через перенос (idTicket), страница (page) и размер
  // (perPage). Ответ — JSON со строками таблицы: idTicket,
  // nameExternalStatus, idTransaction и остальные колонки.
  //
  // Сам запрос скрипт не собирает: он запоминает тот, что отправила
  // страница, — со всеми заголовками и защитным токеном — и повторяет его,
  // меняя только номера и страницу. Добавит сайт в запрос новое поле — оно
  // подтянется само, угадывать ничего не надо.
  //
  // Через этот запрос скрипт только ЧИТАЕТ. Закрытие тикета по-прежнему идёт
  // через окно Edit со всеми проверками.
  // ------------------------------------------------------------------
  let listRequestTemplate = null; // { url, body, headers, capturedAt }

  // ------------------------------------------------------------------
  // СПРАВОЧНИК СТАТУСОВ САЙТА (с 0.33).
  //
  // Нужен режиму «Статус по списку»: из него оператор выбирает, какой
  // статус выставить, а скрипт узнаёт точный id статуса для защиты
  // сохранения. Сам скрипт справочник не запрашивает: при открытии окна
  // Edit страница шлёт GetRequestStatusesExternal, и скрипт запоминает
  // ответ — список { id, name, requestTypeId, … }. У одного названия может
  // быть несколько id, по одному на тип тикета. Справочник хранится в этом
  // браузере, чтобы не подхватывать его заново после перезагрузки.
  // ------------------------------------------------------------------
  const STATUS_DIRECTORY_KEY = 'th-bulk-approve:status-directory:v1-beta';
  let statusDirectory = readStatusDirectory(); // Map id → { id, name, requestTypeId }

  function isStatusDirectoryUrl(url) {
    return matchesEndpoint(String(url == null ? '' : url), 'GetRequestStatusesExternal');
  }

  function readStatusDirectory() {
    try {
      const raw = window.localStorage.getItem(STATUS_DIRECTORY_KEY);
      const list = raw ? JSON.parse(raw).statuses : [];
      return new Map((Array.isArray(list) ? list : []).map((st) => [String(st.id), st]));
    } catch (e) {
      return new Map();
    }
  }

  // Ответ разбирается терпимо: ищем в нём массив объектов с id и name,
  // где бы он ни лежал (data, data.data и т. п.)
  function noteStatusDirectory(text) {
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      return;
    }
    const found = [];
    const walk = (v, depth) => {
      if (depth > 5 || v == null || typeof v !== 'object') return;
      if (Array.isArray(v)) {
        const isList =
          v.length > 0 &&
          v.every((x) => x && typeof x === 'object' && x.id != null && typeof x.name === 'string');
        if (isList) {
          found.push(...v);
          return;
        }
        v.forEach((x) => walk(x, depth + 1));
        return;
      }
      Object.values(v).forEach((x) => walk(x, depth + 1));
    };
    walk(json, 0);
    if (found.length === 0) return;
    found.forEach((st) => {
      const id = String(st.id);
      statusDirectory.set(id, {
        id,
        name: String(st.name).replace(/\s+/g, ' ').trim(),
        requestTypeId: st.requestTypeId == null ? null : String(st.requestTypeId),
      });
    });
    try {
      window.localStorage.setItem(
        STATUS_DIRECTORY_KEY,
        JSON.stringify({ savedAt: Date.now(), statuses: [...statusDirectory.values()] })
      );
    } catch (e) {
      /* хранилище недоступно — справочник проживёт до перезагрузки страницы */
    }
  }

  // Статус из «семейства» BT M — с «(M)» в конце названия
  function isMStatus(value) {
    return /\(m\)\s*$/i.test(String(value == null ? '' : value).trim());
  }

  function normStatusName(value) {
    return unifyApostrophes(value).replace(/\s+/g, ' ').trim().toLowerCase();
  }

  // Апострофы бывают разные: у одних статусов сайта «Recipient's», у
  // других — «Recipient’s» (типографский, например у SMP). По смыслу это
  // один и тот же статус, поэтому при сравнении все виды апострофа и
  // одиночной кавычки считаются одним (с 0.36).
  function unifyApostrophes(value) {
    return String(value == null ? '' : value).replace(/[\u2018\u2019\u201A\u201B\u02BC\u02B9\u0060\u00B4\u2032]/g, "'");
  }

  // Названия статусов справочника без повторов, по алфавиту
  function statusDirectoryNames() {
    const byNorm = new Map();
    statusDirectory.forEach((st) => {
      if (!byNorm.has(normStatusName(st.name))) byNorm.set(normStatusName(st.name), st.name);
    });
    return [...byNorm.values()].sort((a, b) => a.localeCompare(b));
  }

  function statusIdsByName(name) {
    const wanted = normStatusName(name);
    return [...statusDirectory.values()]
      .filter((st) => normStatusName(st.name) === wanted)
      .map((st) => st.id);
  }

  // Рабочий режим «Статус по списку» по выбору в окне:
  // { target, sources: [...], comment }
  function buildCustomWorkflow(base, choice) {
    const target = choice.target;
    const ids = statusIdsByName(target);
    return {
      ...base,
      requiredExternalStatuses: choice.sources.slice(),
      targetStatusLabel: target,
      // Ищем в выпадающем списке по полному названию, выбираем точное совпадение
      searchTerm: target,
      statusMatch: (text) => normStatusName(text) === normStatusName(target),
      saveStatusId: ids[0],
      saveStatusIds: ids,
      appendComment: !!choice.comment,
    };
  }

  function headersToObject(h) {
    if (!h) return {};
    if (Array.isArray(h)) return Object.fromEntries(h);
    if (typeof h.forEach === 'function') {
      const out = {};
      h.forEach((value, key) => {
        out[key] = value;
      });
      return out;
    }
    return typeof h === 'object' ? { ...h } : {};
  }

  // Узнаёт запрос списка по телу, а не по адресу: адрес у него пустой
  // (страница шлёт его «на себя», см. requestsInFlightSince).
  function noteListRequest(method, url, body, headers) {
    if (String(method || '').toUpperCase() !== 'POST' || typeof body !== 'string') return;
    if (body.indexOf('idTicket') === -1) return;
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch (e) {
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    if (!('idTicket' in parsed) || !('page' in parsed) || !('perPage' in parsed)) return;
    let resolved;
    try {
      resolved = new URL(url == null ? '' : String(url), window.location.href);
    } catch (e) {
      return;
    }
    resolved.hash = '';
    listRequestTemplate = {
      url: resolved.href,
      body: parsed,
      headers: { ...(headers || {}) },
      capturedAt: Date.now(),
    };
  }

  function siteQueryAvailable() {
    return typeof window.__bulkApproveNativeFetch === 'function';
  }

  function listRequestHeaders() {
    const h = { ...listRequestTemplate.headers };
    const has = (name) => Object.keys(h).some((k) => k.toLowerCase() === name.toLowerCase());
    if (!has('Content-Type')) h['Content-Type'] = 'application/json';
    if (!has('Accept')) h.Accept = 'application/json, text/plain, */*';
    if (!has('X-Requested-With')) h['X-Requested-With'] = 'XMLHttpRequest';
    if (!has('X-CSRF-TOKEN')) {
      const meta = document.querySelector('meta[name="csrf-token"]');
      if (meta && meta.getAttribute('content')) h['X-CSRF-TOKEN'] = meta.getAttribute('content');
    }
    return h;
  }

  // Статусы, при которых сайт просто перегружен и запрос стоит повторить
  const RETRYABLE_HTTP = [429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 529];

  // Колонки ГЕО, Реферал и Агент — поля nameCountry, nameRef и nameAgent.
  // undefined — поля в ответе нет вовсе (колонка выключена в настройках
  // таблицы): это не «пусто», а «нет данных».
  function optionalText(r, key) {
    if (!(key in r)) return undefined;
    return r[key] == null ? '' : String(r[key]).trim();
  }

  // Одна страница выдачи для набора Ticket ID. Возвращает:
  //   { kind: 'ok', rows, hasMore } — данные;
  //   { kind: 'expired', detail }   — вместо данных страница входа;
  //   { kind: 'retry', detail }     — сайт перегружен или ещё считает;
  //   { kind: 'error', detail }     — что-то непонятное, дальше не идём.
  async function fetchListPage(ids, page) {
    const body = {
      ...listRequestTemplate.body,
      idTicket: ids.join('\n'),
      page,
      perPage: CONFIG.precheckChunkSize,
    };
    let resp;
    try {
      resp = await window.__bulkApproveNativeFetch.call(window, listRequestTemplate.url, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: listRequestHeaders(),
        body: JSON.stringify(body),
      });
    } catch (e) {
      return { kind: 'retry', detail: `запрос не дошёл до сайта (${(e && e.message) || e})` };
    }
    let text = '';
    try {
      text = await resp.text();
    } catch (e) {
      return { kind: 'retry', detail: 'ответ сайта оборвался' };
    }
    if (resp.status === 401 || resp.status === 419) {
      return { kind: 'expired', detail: `сайт ответил ${resp.status}` };
    }
    if (!resp.ok) {
      return RETRYABLE_HTTP.includes(resp.status)
        ? { kind: 'retry', detail: `сайт ответил ${resp.status}` }
        : { kind: 'error', detail: `сайт ответил ${resp.status}` };
    }
    // Данные приходят JSON'ом. HTML с кодом 200 — это страница входа, на
    // которую сайт перенаправляет, когда сессия кончилась.
    if (/^\s*</.test(text)) {
      return { kind: 'expired', detail: 'вместо данных пришла страница входа' };
    }
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      return { kind: 'error', detail: 'ответ сайта не читается' };
    }
    if (json && json.is_polling) {
      return { kind: 'retry', detail: 'сайт ещё собирает выдачу' };
    }
    if (!json || json.success === false || !Array.isArray(json.data)) {
      return { kind: 'error', detail: 'сайт ответил не в том виде, который знает скрипт' };
    }
    const rows = json.data
      .flat()
      .filter((r) => r && typeof r === 'object')
      .map((r) => ({
        ticketId: String(r.idTicket == null ? '' : r.idTicket).trim(),
        externalStatus: String(r.nameExternalStatus == null ? '' : r.nameExternalStatus).trim(),
        transactionId: r.idTransaction == null ? '' : String(r.idTransaction).trim(),
        // Нужен проверке дублей: сайт спрашивает о транзакции с её типом
        paymentTypeId: r.idTypePayment == null ? null : String(r.idTypePayment).trim(),
        // Колонка Agent's files — для кнопки проверки (с 0.20). undefined —
        // поля в ответе нет вовсе: это не «пусто», а «не знаю».
        agentFiles: 'documentsExternal' in r ? (r.documentsExternal == null ? '' : String(r.documentsExternal)) : undefined,
        // Для файла Excel проверки Agent's files (с 0.21)
        country: String(r.nameCountry == null ? '' : r.nameCountry).trim(),
        userId: r.idUser == null ? '' : String(r.idUser).trim(),
        subagent: String(r.nameSubagent == null ? '' : r.nameSubagent).trim(),
        // Для «Состояния тикетов»: ГЕО, Реферал, Агент (как в отдельном
        // скрипте 1.2+). undefined — поля в ответе нет
        geo: optionalText(r, 'nameCountry'),
        referral: optionalText(r, 'nameRef'),
        agent: optionalText(r, 'nameAgent'),
        // Колонка Transaction status таблицы — поле status; на всякий случай
        // запасное transactionStatusName
        txStatus: String(r.status || r.transactionStatusName || '').trim(),
        department: String(r.department == null ? '' : r.department).trim(),
        agentWallet: String(r.walletAccountNumber == null ? '' : r.walletAccountNumber).trim(),
        userWallet: String(r.numberWallet == null ? '' : r.numberWallet).trim(),
        // Inside comment (с 0.22)
        insideComment: String(r.commentSupport == null ? '' : r.commentSupport).trim(),
        // Колонка Ticket type — для режима Sent for processing (с 0.29).
        // undefined — поля в ответе нет: тогда тип сверит прогон по таблице
        ticketType: 'requestTypeName' in r ? String(r.requestTypeName == null ? '' : r.requestTypeName).trim() : undefined,
        // Колонка Type (с 0.25) — по ней видно VIP. undefined — поля в ответе нет
        userType: 'userType' in r ? String(r.userType == null ? '' : r.userType).trim() : undefined,
      }))
      .filter((r) => r.ticketId !== '');
    return { kind: 'ok', rows, hasMore: !!(json.otherData && json.otherData.hasMore) };
  }

  // Строки сайта для списка Ticket ID — пачками, со страницами и повторами.
  // { ok: true, rows: Map ticketId → строка } или { ok: false, expired, detail }.
  async function queryTicketsOnSite(ids, { onProgress, isCancelled } = {}) {
    const rows = new Map();
    const chunks = chunkArray(ids, CONFIG.precheckChunkSize);
    let done = 0;
    for (let c = 0; c < chunks.length; c++) {
      for (let page = 1; ; page++) {
        if (page > CONFIG.precheckMaxPages) {
          return { ok: false, detail: 'сайт отдаёт слишком много страниц выдачи' };
        }
        let res;
        for (let attempt = 0; ; attempt++) {
          if (isCancelled && isCancelled()) return { ok: false, cancelled: true };
          res = await fetchListPage(chunks[c], page);
          if (res.kind !== 'retry' || attempt >= CONFIG.precheckRetries) break;
          await sleep(CONFIG.precheckRetryDelay * (attempt + 1));
        }
        if (res.kind === 'expired') return { ok: false, expired: true, detail: res.detail };
        if (res.kind !== 'ok') return { ok: false, detail: res.detail };
        res.rows.forEach((r) => rows.set(r.ticketId, r));
        if (!res.hasMore) break;
        await sleep(CONFIG.precheckBetweenRequestsDelay);
      }
      done += chunks[c].length;
      if (onProgress) onProgress(done, ids.length);
      if (c < chunks.length - 1) await sleep(CONFIG.precheckBetweenRequestsDelay);
    }
    return { ok: true, rows };
  }

  // ИСТОРИЯ ТИКЕТА — колонка Date of ticket update.
  //
  // В выдаче списка этой даты нет, поэтому по каждому найденному тикету
  // скрипт отдельно читает его историю — тем же запросом, что окно History
  // (и In Progress Finder): POST /admin/backoffice/paymentsupporthistory.
  // Берётся самая свежая запись истории — её dateEdit, колонка
  // «Date of ticket update». Запрос только ЧИТАЕТ.
  function historyHeaders() {
    const h = {
      'X-Requested-With': 'XMLHttpRequest',
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    const meta = document.querySelector('meta[name="csrf-token"]');
    if (meta && meta.getAttribute('content')) h['X-CSRF-TOKEN'] = meta.getAttribute('content');
    return h;
  }

  // Самая свежая дата среди строк истории. Формат сайта «2026-10-31 21:12:14»
  // сравнивается как строка; если формат другой — берём первую строку
  // (сайт отдаёт новые записи сверху).
  function latestHistoryDate(data) {
    const dates = (Array.isArray(data) ? data : [])
      .map((r) => (r && r.dateEdit != null ? String(r.dateEdit).trim() : ''))
      .filter(Boolean);
    if (dates.length === 0) return '';
    const iso = /^\d{4}-\d{2}-\d{2}/;
    if (!dates.every((d) => iso.test(d))) return dates[0];
    return dates.reduce((best, d) => (d > best ? d : best));
  }

  // Колонка «Последний pay_mena»: кто из pay_mena_<номер> последним стоял в
  // колонке Admin истории (adminProcessedLogin). Остальные админы — боты,
  // pay_mena_antifraud_…, pay_support_mena_…, пустые — пропускаются. Порядок —
  // как у даты: по dateEdit, а если формат другой — первая подходящая строка
  // (сайт отдаёт новые сверху). { login, name } или null; name — имя из той
  // же записи (adminProcessedName), запасное для колонки «Сотрудник».
  const TS_PAY_MENA_RE = /^pay_mena_\d+$/i;
  function lastPayMena(data) {
    const text = (v) => (v != null ? String(v).trim() : '');
    const rows = (Array.isArray(data) ? data : [])
      .filter(Boolean)
      .map((r) => ({ date: text(r.dateEdit), login: text(r.adminProcessedLogin), name: text(r.adminProcessedName) }))
      .filter((r) => TS_PAY_MENA_RE.test(r.login));
    if (rows.length === 0) return null;
    const iso = /^\d{4}-\d{2}-\d{2}/;
    const best = rows.every((r) => iso.test(r.date))
      ? rows.reduce((b, r) => (r.date > b.date ? r : b))
      : rows[0];
    return { login: best.login, name: best.name };
  }

  // СПРАВОЧНИК СОТРУДНИКОВ — колонка «Сотрудник (команда // должность // ФИО)».
  // Источник и расшифровка — как у In Progress Finder: Confluence «Расшифровка
  // логинов L2 PS», строки pay_mena_<N> | имя | отдел «Команда // Должность
  // [// статус]» [| логин в системе | статус]. Подпись:
  //   «Команда // Должность // Фамилия Имя», если ФИО есть;
  //   логин в системе, если ФИО ещё не внесено;
  //   в конце « // переведен» / « // не работает», если человек ушёл из отдела.
  // Справочник не загрузился или человека в нём нет — имя из истории тикета.
  const TS_STAFF_STATUS_RE = /^(переведен|переведён|не работает)$/i;
  // Строки таблицы (массивы текстов ячеек) → Map номер pay_mena → подпись
  function parseStaffRows(rows) {
    const out = new Map();
    const text = (v) => (v != null ? String(v).trim() : '');
    (rows || []).forEach((c) => {
      const m = /^pay_mena_(\d+)$/i.exec(text(c && c[0]));
      if (!m) return;
      let name = text(c[1]);
      let sysLogin = text(c[3]);
      let status = text(c[4]);
      const parts = text(c[2]).split(/\s*\/\/\s*/).filter(Boolean);
      const last = parts[parts.length - 1];
      if (last && TS_STAFF_STATUS_RE.test(last) && (!status || last.toLowerCase() === status.toLowerCase())) {
        status = last;
        parts.pop();
      }
      if (sysLogin && name.toLowerCase() === sysLogin.toLowerCase()) name = '';
      // Без столбца «логин в системе» имя без пробела — это логин (aytzhan.a), а не ФИО
      if (!sysLogin && name && !/\s/.test(name)) {
        sysLogin = name;
        name = '';
      }
      const team = parts.shift() || '';
      const label = (name ? [team, parts.join(' // '), name].filter(Boolean) : [sysLogin].filter(Boolean))
        .concat(status ? [status] : [])
        .join(' // ');
      if (label) out.set(Number(m[1]), label);
    });
    return out;
  }
  function staffLabel(payMena, dir) {
    if (!payMena) return '';
    const m = /^pay_mena_(\d+)$/i.exec(payMena.login);
    const label = m && dir ? dir.get(Number(m[1])) : '';
    if (label) return label;
    return payMena.name && payMena.name.toLowerCase() !== payMena.login.toLowerCase() ? payMena.name : '';
  }

  // У Bulk Approve @grant none — в Confluence на другом домене сам он сходить
  // не может. Строки справочника отдаёт Team Helper (или отдельный скрипт
  // «Состояние тикетов»), если он стоит на этой же странице.
  function requestStaffRows() {
    return typeof window.__thAdminDirectoryRows === 'function'
      ? Promise.resolve().then(() => window.__thAdminDirectoryRows())
      : Promise.reject(new Error('на странице нет Team Helper — справочник из Confluence загружает он'));
  }

  // Почему справочник не загрузился в последней проверке ('' — загрузился)
  let staffNote = '';
  // Map номер → подпись или { error } — не дольше CONFIG.staffTimeout
  async function loadStaffDirectory() {
    let timer;
    try {
      const rows = await Promise.race([
        requestStaffRows(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Confluence не ответил вовремя')), CONFIG.staffTimeout);
        }),
      ]);
      const dir = parseStaffRows(Array.isArray(rows) ? rows : []);
      if (dir.size === 0) throw new Error('в справочнике нет строк pay_mena_<N>');
      return dir;
    } catch (e) {
      return { error: (e && e.message) || String(e) };
    } finally {
      clearTimeout(timer);
    }
  }

  // { kind: 'ok', date } / { kind: 'expired' } / { kind: 'retry' | 'error', detail }
  async function fetchHistoryDate(ticketId) {
    let resp;
    try {
      resp = await window.__bulkApproveNativeFetch.call(window, '/admin/backoffice/paymentsupporthistory', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: historyHeaders(),
        body: 'ticketId=' + encodeURIComponent(ticketId) + '&is_iframe=1',
      });
    } catch (e) {
      return { kind: 'retry', detail: 'запрос не дошёл до сайта' };
    }
    let text = '';
    try {
      text = await resp.text();
    } catch (e) {
      return { kind: 'retry', detail: 'ответ сайта оборвался' };
    }
    if (resp.status === 401 || resp.status === 419) return { kind: 'expired' };
    if (!resp.ok) {
      return RETRYABLE_HTTP.includes(resp.status)
        ? { kind: 'retry', detail: `сайт ответил ${resp.status}` }
        : { kind: 'error', detail: `сайт ответил ${resp.status}` };
    }
    if (/^\s*</.test(text)) return { kind: 'expired' };
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      return { kind: 'retry', detail: 'ответ сайта не читается' };
    }
    if (!json || json.success === false || !Array.isArray(json.data)) {
      return { kind: 'error', detail: 'история пришла не в том виде' };
    }
    return { kind: 'ok', date: latestHistoryDate(json.data), payMena: lastPayMena(json.data) };
  }

  // Даты по списку тикетов: Map ticketId → дата ('' — истории нет;
  // HISTORY_FAILED — не загрузилась), рядом payMenas: Map ticketId →
  // последний pay_mena (то же HISTORY_FAILED). { ok: true, dates, payMenas }
  // или { ok: false, expired | cancelled }.
  const HISTORY_FAILED = 'история не загрузилась';
  async function queryHistoryDates(ids, { onProgress, isCancelled } = {}) {
    const dates = new Map();
    const payMenas = new Map();
    let next = 0;
    let done = 0;
    let expired = false;
    const worker = async () => {
      while (next < ids.length && !expired) {
        if (isCancelled && isCancelled()) return;
        const id = ids[next++];
        let res;
        for (let attempt = 0; ; attempt++) {
          if (isCancelled && isCancelled()) return;
          res = await fetchHistoryDate(id);
          if (res.kind !== 'retry' || attempt >= CONFIG.precheckRetries) break;
          await sleep(CONFIG.precheckRetryDelay * (attempt + 1));
        }
        if (res.kind === 'expired') {
          expired = true;
          return;
        }
        if (res.kind === 'ok') {
          dates.set(id, res.date);
          payMenas.set(id, res.payMena);
        } else {
          dates.set(id, HISTORY_FAILED);
          payMenas.set(id, HISTORY_FAILED);
          console.warn(`[BulkApproveBETA] История #${id}: ${res.detail}`);
        }
        done++;
        if (onProgress) onProgress(done, ids.length);
        await sleep(CONFIG.historyBetweenRequestsDelay);
      }
    };
    const n = Math.max(1, Math.min(CONFIG.historyConcurrency, ids.length));
    await Promise.all(Array.from({ length: n }, worker));
    if (expired) return { ok: false, expired: true };
    if (isCancelled && isCancelled()) return { ok: false, cancelled: true };
    return { ok: true, dates, payMenas };
  }

  // Своего запроса у скрипта нет, пока страница не отправила свой. Таблица
  // при открытии страницы грузится раньше, чем запускается скрипт, поэтому
  // первый раз скрипт сам жмёт Apply у фильтров — ровно то, что сделал бы
  // человек. Фильтры страницы при этом не меняются.
  async function ensureListRequestTemplate(isCancelled) {
    if (listRequestTemplate) return true;
    if (!siteQueryAvailable()) return false;
    const btn = getFilterApplyButton();
    if (!btn) return false;
    fireClick(btn);
    const end = Date.now() + CONFIG.precheckTemplateTimeout;
    while (!listRequestTemplate && Date.now() < end) {
      if (isCancelled && isCancelled()) return false;
      await sleep(100);
    }
    return !!listRequestTemplate;
  }

  // Занята ли транзакция другим обращением — тем же запросом, что шлёт окно
  // Edit после ввода номера. Возвращает:
  //   { kind: 'free' }               — свободна ({ data: { id: null } });
  //   { kind: 'duplicate', owner }   — уже у обращения owner;
  //   { kind: 'own' }                — сайт назвал этот же тикет: не дубль;
  //   { kind: 'expired' | 'retry' | 'error', detail }.
  // Дублем считается ТОЛЬКО ответ, где назван другой тикет. Всё непонятное —
  // не дубль: такой тикет пойдёт в прогон, и окно Edit проверит его само.
  async function checkDuplicateOnSite(ticketId, transactionId, paymentTypeId) {
    let resp;
    try {
      resp = await window.__bulkApproveNativeFetch.call(
        window,
        new URL(CONFIG.duplicateCheckUrl, window.location.href).href,
        {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: listRequestHeaders(),
          body: JSON.stringify({
            trxId: String(transactionId),
            paymentTypeId: Number(paymentTypeId),
            requestId: Number(ticketId),
          }),
        }
      );
    } catch (e) {
      return { kind: 'retry', detail: `запрос не дошёл до сайта (${(e && e.message) || e})` };
    }
    let text = '';
    try {
      text = await resp.text();
    } catch (e) {
      return { kind: 'retry', detail: 'ответ сайта оборвался' };
    }
    if (resp.status === 401 || resp.status === 419) {
      return { kind: 'expired', detail: `сайт ответил ${resp.status}` };
    }
    if (!resp.ok) {
      return RETRYABLE_HTTP.includes(resp.status)
        ? { kind: 'retry', detail: `сайт ответил ${resp.status}` }
        : { kind: 'error', detail: `сайт ответил ${resp.status}` };
    }
    if (/^\s*</.test(text)) {
      return { kind: 'expired', detail: 'вместо данных пришла страница входа' };
    }
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      return { kind: 'error', detail: 'ответ сайта не читается' };
    }
    if (!json || json.success !== true || !json.data || typeof json.data !== 'object' || !('id' in json.data)) {
      return { kind: 'error', detail: 'сайт ответил не в том виде, который знает скрипт' };
    }
    const owner = json.data.id;
    if (owner === null) return { kind: 'free' };
    const ownerId = String(owner).trim();
    if (!/^\d+$/.test(ownerId)) {
      return { kind: 'error', detail: `непонятный номер обращения в ответе: ${ownerId}` };
    }
    if (extractTicketNumber(ownerId) === extractTicketNumber(ticketId)) return { kind: 'own' };
    return { kind: 'duplicate', owner: ownerId };
  }

  // Проверка дублей для набора { ticketId, transactionId, paymentTypeId }:
  // несколько запросов одновременно, с повторами при перегрузке сайта.
  // { ok: true, results: Map ticketId → результат } или { ok: false, expired, detail }.
  //
  // Перегрузка (529, 429, 5xx) — общая для всех потоков: если сайт отбил
  // один запрос, он отобьёт и соседний, поэтому на паузу встают все сразу,
  // а не только тот, кому не повезло.
  async function checkDuplicatesOnSite(items, { onProgress, isCancelled } = {}) {
    const results = new Map();
    let next = 0;
    let done = 0;
    let stop = null;
    let pauseUntil = 0;
    const waitForPause = async () => {
      for (;;) {
        const wait = pauseUntil - Date.now();
        if (wait <= 0) return;
        await sleep(wait);
      }
    };
    const worker = async () => {
      while (!stop && next < items.length) {
        const item = items[next++];
        let res;
        for (let attempt = 0; ; attempt++) {
          await waitForPause();
          if (isCancelled && isCancelled()) {
            stop = stop || { ok: false, cancelled: true };
            return;
          }
          res = await checkDuplicateOnSite(item.ticketId, item.transactionId, item.paymentTypeId);
          if (res.kind !== 'retry' || attempt >= CONFIG.precheckRetries) break;
          pauseUntil = Math.max(pauseUntil, Date.now() + CONFIG.precheckRetryDelay * (attempt + 1));
        }
        if (res.kind === 'expired') {
          stop = stop || { ok: false, expired: true, detail: res.detail };
          return;
        }
        results.set(item.ticketId, res);
        done++;
        if (onProgress) onProgress(done, items.length);
        await sleep(CONFIG.duplicateCheckDelay);
      }
    };
    const workers = [];
    for (let i = 0; i < Math.max(1, CONFIG.duplicateCheckConcurrency); i++) workers.push(worker());
    await Promise.all(workers);
    return stop || { ok: true, results };
  }

  // Каких тикетов касается проверка дублей: подходящий статус, а номер в
  // тикете пуст или другой — то есть прогон стал бы его вписывать. Тот же
  // номер уже в тикете: вписывать нечего, и окно Edit сайт не спросит.
  function precheckDuplicateCandidates(workflow, ids, pairs, rows) {
    if (!workflow.fillTransactionIdFromList) return [];
    return ids
      .map((id) => ({ id, row: rows.get(id), wanted: String(pairs.get(id) == null ? '' : pairs.get(id)) }))
      .filter(
        ({ row, wanted }) =>
          row &&
          wanted !== '' &&
          row.paymentTypeId &&
          /^\d+$/.test(row.paymentTypeId) &&
          matchesRequiredExternalStatus(workflow, row.externalStatus) &&
          row.transactionId !== wanted
      )
      .map(({ id, row, wanted }) => ({ ticketId: id, transactionId: wanted, paymentTypeId: row.paymentTypeId }));
  }

  // Итог проверки списка: что прогонять, что пропустить, не открывая, и
  // чего сайт не нашёл. Статус сравнивается тем же правилом, что и в прогоне.
  // dupChecks — ответы проверки дублей (Map ticketId → результат) или null.
  function summarizePrecheck(workflow, ids, pairs, rows, dupChecks) {
    const ready = [];
    const wrongStatus = [];
    const notFound = [];
    const txOther = [];
    const duplicates = [];
    let dupUnchecked = 0;
    let txEmpty = 0;
    let txSame = 0;
    ids.forEach((id) => {
      const row = rows.get(id);
      if (!row) {
        notFound.push(id);
        return;
      }
      if (!matchesRequiredExternalStatus(workflow, row.externalStatus)) {
        wrongStatus.push({ ticketId: id, externalStatus: row.externalStatus });
        return;
      }
      // Чужой тип тикета — туда же: пропуск без открытия. В сводке он виден
      // отдельной строкой «тип тикета …» среди статусов.
      if (
        workflow.requiredTicketType &&
        row.ticketType !== undefined &&
        !sameTicketType(row.ticketType, workflow.requiredTicketType)
      ) {
        wrongStatus.push({ ticketId: id, externalStatus: `тип тикета ${row.ticketType || '(пусто)'}` });
        return;
      }
      const dup = dupChecks ? dupChecks.get(id) : null;
      if (dup && dup.kind === 'duplicate') {
        duplicates.push({
          ticketId: id,
          transactionId: String(pairs.get(id)),
          ownerTicketId: dup.owner,
        });
        return;
      }
      // Ответ не «свободна» и не «этот же тикет» (перегрузка, ошибка, непонятный
      // ответ) — проверить не удалось; тикет идёт в прогон, его проверит окно Edit
      if (dup && dup.kind !== 'free' && dup.kind !== 'own') dupUnchecked++;
      ready.push(id);
      if (workflow.fillTransactionIdFromList) {
        const wanted = String(pairs.get(id) == null ? '' : pairs.get(id));
        if (row.transactionId === '') txEmpty++;
        else if (row.transactionId === wanted) txSame++;
        else txOther.push({ ticketId: id, current: row.transactionId, wanted });
      }
    });
    return {
      checkedAt: Date.now(),
      checked: ids.length,
      pairsMode: !!workflow.fillTransactionIdFromList,
      dupChecked: !!dupChecks,
      ready,
      wrongStatus,
      notFound,
      duplicates,
      dupUnchecked,
      txEmpty,
      txSame,
      txOther,
    };
  }

  // 1 тикет, 2 тикета, 5 тикетов
  function pluralRu(n, one, few, many) {
    const n100 = Math.abs(n) % 100;
    const n10 = n100 % 10;
    if (n100 > 10 && n100 < 20) return many;
    if (n10 === 1) return one;
    if (n10 >= 2 && n10 <= 4) return few;
    return many;
  }

  // «Статус — сколько» по убыванию: для сводки, а не для поштучного списка
  function countByStatus(items) {
    const counts = new Map();
    items.forEach((w) => {
      const name = w.externalStatus || '(пусто)';
      counts.set(name, (counts.get(name) || 0) + 1);
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }

  // ------------------------------------------------------------------
  // СЕССИЯ ВО ВРЕМЯ ПРОГОНА (с 0.16).
  //
  // Прогон на сотни тикетов идёт часами, и сессия сайта может кончиться
  // посреди него. Тогда тикеты просто перестают сохраняться, а в отчёте
  // остаются «три ошибки подряд» без внятной причины. Раз в несколько минут
  // скрипт запрашивает один тикет тем же запросом списка: это продлевает
  // сессию, а страница входа вместо данных значит, что она уже кончилась.
  // ------------------------------------------------------------------
  let keepaliveTimer = null;
  let keepaliveBusy = false;
  // Причина остановки из-за сессии. Прогон смотрит на неё между тикетами, а
  // не обрывает текущий на полуслове: оборванный после Apply тикет остался
  // бы непроверенным, а доведённый до конца честно попадёт в отчёт.
  let sessionExpiredReason = null;

  function pickPingTicketId() {
    if (currentListPairs && currentListPairs.size > 0) return currentListPairs.keys().next().value;
    const row = getTicketRows()[0];
    return row ? getTicketIdFromRow(row) : null;
  }

  async function sessionExpiredDetail(ticketId) {
    const res = await fetchListPage([ticketId], 1);
    return res.kind === 'expired' ? res.detail : null;
  }

  async function keepalivePing(workflow) {
    if (!state.isRunning) {
      stopKeepalive();
      return;
    }
    if (keepaliveBusy || state.stopRequested || sessionExpiredReason) return;
    // Без запомненного запроса пинговать нечем. При автопилоте он есть
    // всегда — пачки подставляются через тот же Apply.
    if (!listRequestTemplate || !siteQueryAvailable()) return;
    const ticketId = pickPingTicketId();
    if (!ticketId) return;
    keepaliveBusy = true;
    try {
      let detail = await sessionExpiredDetail(ticketId);
      if (!detail) return;
      // Один странный ответ — ещё не повод бросать прогон
      await sleep(CONFIG.sessionRecheckDelay);
      if (!state.isRunning || state.stopRequested) return;
      detail = await sessionExpiredDetail(ticketId);
      if (!detail) return;
      sessionExpiredReason =
        `СЕССИЯ ИСТЕКЛА: сайт вместо данных отвечает страницей входа (${detail}). ` +
        `Прогон остановлен после тикета, который был в работе. ` +
        (currentListPairs
          ? `Обнови страницу, войди заново и запусти тот же список — сделанное сохранено.`
          : `Обнови страницу, войди заново и запусти прогон снова.`);
      console.error(`[BulkApproveBETA/${workflow.id}] ${sessionExpiredReason}`);
      setProgress({ action: 'сессия истекла — останавливаюсь после этого тикета' });
    } catch (e) {
      console.warn(`[BulkApproveBETA/${workflow.id}] Проверка сессии не удалась:`, e);
    } finally {
      keepaliveBusy = false;
    }
  }

  function startKeepalive(workflow) {
    stopKeepalive();
    sessionExpiredReason = null;
    keepaliveTimer = setInterval(() => {
      keepalivePing(workflow);
    }, CONFIG.keepaliveInterval);
  }

  function stopKeepalive() {
    if (keepaliveTimer) {
      clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
  }

  function checkStop() {
    if (state.stopRequested) {
      throw new StopSignal('Остановлено пользователем');
    }
  }

  // ------------------------------------------------------------------
  // Отлов swal2-окон (SweetAlert2), кроме стандартного "OK!" успеха
  // ------------------------------------------------------------------
  // Известный безопасный паттерн (как в отдельном auto-close скрипте):
  // иконка success + текст "OK!" + кнопка "OK" + БЕЗ кнопки отмены —
  // это штатное подтверждение сохранения, его просто закрываем и не логируем.
  // Всё остальное (предупреждения о дублях, любые другие сообщения) —
  // логируем в capturedPopups с привязкой к тикету, который обрабатывался
  // в этот момент, и показываем в конце прогона.

  const capturedPopups = []; // { ticketId, transactionId, icon, title, content, hadCancel, timestamp }
  let currentTicketId = null; // тикет, который обрабатывается прямо сейчас (для привязки логов)
  let currentTransactionId = null; // Transaction ID этого же тикета
  // Номер, который стоял в тикете до того, как его переписали по галочке
  // «Переписывать Transaction ID». null — ничего не переписывали.
  let currentReplacedTransactionId = null;

  function normalizeOk(text) {
    return text
      .replace(/О/g, 'O')
      .replace(/о/g, 'o')
      .replace(/К/g, 'K')
      .replace(/к/g, 'k');
  }

  function classifySwalPopup(popup) {
    const iconClass = Array.from(popup.classList).find((c) => c.startsWith('swal2-icon-'));
    const icon = iconClass ? iconClass.replace('swal2-icon-', '') : '(без иконки)';

    const titleEl = popup.querySelector('.swal2-title');
    const title = titleEl ? titleEl.textContent.trim() : '';

    const contentEl = popup.querySelector('.swal2-html-container');
    const content = contentEl ? contentEl.textContent.trim() : '';

    const confirmBtn = popup.querySelector('.swal2-confirm');
    const cancelBtn = popup.querySelector('.swal2-cancel');
    const hasCancel = !!(cancelBtn && window.getComputedStyle(cancelBtn).display !== 'none');
    const confirmText = confirmBtn ? normalizeOk(confirmBtn.textContent.trim()) : '';

    const isKnownSuccessDismiss =
      icon === 'success' &&
      !hasCancel &&
      /^ok!?$/i.test(normalizeOk(content)) &&
      /^ok$/i.test(confirmText);

    return { icon, title, content, confirmBtn, cancelBtn, hasCancel, isKnownSuccessDismiss };
  }

  // Известное окно сайта: «Обращение с этим номером транзакции уже создано: N».
  // Иконка question, кнопка подтверждения копирует номер в буфер обмена
  // (подписана Copy / Copy ticket number), рядом кнопка закрытия
  // (Cancel / Close). Нажимать кнопку копирования нельзя: буфер нужен
  // человеку для вставки списков, и затирать его посреди прогона мы не
  // вправе. Безопасное закрытие здесь — именно вторая кнопка.
  //
  // Сайт двуязычный и показывает то русскую, то английскую версию одного и
  // того же окна. Здесь перечислены только те формулировки, которые реально
  // видели на боевой странице: окно, не подошедшее ни под одну, считается
  // незнакомым и останавливает прогон. Добавлять сюда догадки нельзя — цена
  // ложного совпадения в том, что скрипт сам закроет чужой вопрос.
  //
  // На кнопки смотрим по классам SweetAlert2 (.swal2-cancel), а не по
  // подписям, поэтому смена языка кнопок ничего не ломает.
  const DUPLICATE_POPUP_PATTERNS = [
    /номером\s+транзакции\s+уже\s+создано/i,
    /транзакци[яю]\s+уже\s+использует/i,
    /transfer\s+number\s+has\s+already\s+been\s+created/i,
  ];

  function isDuplicateTransactionPopup(info) {
    const text = `${info.title} ${info.content}`;
    return DUPLICATE_POPUP_PATTERNS.some((re) => re.test(text));
  }

  // Номер обращения, которое уже держит эту транзакцию
  function extractOwnerTicketId(info) {
    const match = `${info.title} ${info.content}`.match(/(\d{5,})/);
    return match ? match[1] : null;
  }

  const swalObserver = new MutationObserver(() => {
    const popup = document.querySelector('.swal2-popup');
    if (!popup || popup.dataset.bulkApproveHandled) return;
    popup.dataset.bulkApproveHandled = '1'; // не обрабатываем один и тот же попап дважды

    const info = classifySwalPopup(popup);

    if (info.isKnownSuccessDismiss) {
      info.confirmBtn.click();
      console.log(
        `[BulkApproveBETA] Закрыл попап как безопасный (тикет ${currentTicketId || '—'}): ` +
        `title "${info.title}", содержимое "${info.content}"`
      );
      return;
    }

    // Любое другое окно — логируем для ручной проверки
    capturedPopups.push({
      ticketId: currentTicketId || '(вне обработки тикета)',
      transactionId: currentTransactionId || '(нет данных)',
      icon: info.icon,
      title: info.title,
      content: info.content,
      hadCancel: info.hasCancel,
      timestamp: new Date().toISOString(),
    });
    console.log(
      `[BulkApproveBETA] Поймано окно (тикет ${currentTicketId || '—'}, TXN ${currentTransactionId || '—'}): ` +
      `[${info.icon}] "${info.title}" — "${info.content}"` +
      (info.hasCancel ? ' — есть кнопка отмены, НЕ закрываю автоматически.' : '')
    );

    if (!info.hasCancel && info.confirmBtn && info.icon !== 'error') {
      // Единственный доступный путь — подтвердить/закрыть, это безопасно
      // (сайт не предлагает выбора, значит нет риска подтвердить не то действие).
      // Иконку "error" не трогаем: это не запрос решения, а сообщение об
      // ошибке (например, "Amount on receipt field must be filled in") —
      // его нужно оставить на экране, чтобы пользователь успел прочитать,
      // а не закрывать за него автоматически.
      info.confirmBtn.click();
    }
    // Если есть кнопка отмены — ничего не жмём, оставляем окно для ручного решения
  });

  swalObserver.observe(document.documentElement, { childList: true, subtree: true });

  // ------------------------------------------------------------------
  // Вспомогательные функции
  // ------------------------------------------------------------------
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function waitFor(checkFn, timeout = CONFIG.waitTimeout, interval = 100) {
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const timer = setInterval(() => {
        if (state.stopRequested) {
          clearInterval(timer);
          reject(new StopSignal('Остановлено пользователем'));
          return;
        }
        const result = checkFn();
        if (result) {
          clearInterval(timer);
          resolve(result);
        } else if (Date.now() - start > timeout) {
          clearInterval(timer);
          reject(new Error('waitFor: timeout waiting for condition'));
        }
      }, interval);
    });
  }

  function waitForGone(checkFn, timeout = CONFIG.waitTimeout, interval = 100) {
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const timer = setInterval(() => {
        if (state.stopRequested) {
          clearInterval(timer);
          reject(new StopSignal('Остановлено пользователем'));
          return;
        }
        if (!checkFn()) {
          clearInterval(timer);
          resolve();
        } else if (Date.now() - start > timeout) {
          clearInterval(timer);
          reject(new Error('waitForGone: timeout waiting for element to disappear'));
        }
      }, interval);
    });
  }

  // sleep, который тоже можно прервать по СТОП
  function interruptibleSleep(ms) {
    return new Promise((resolve, reject) => {
      const checkInterval = 100;
      let elapsed = 0;
      const timer = setInterval(() => {
        if (state.stopRequested) {
          clearInterval(timer);
          reject(new StopSignal('Остановлено пользователем'));
          return;
        }
        elapsed += checkInterval;
        if (elapsed >= ms) {
          clearInterval(timer);
          resolve();
        }
      }, checkInterval);
    });
  }

  // Ждёт, пока сайт закончит догружать данные после ввода Transaction ID.
  //
  // mark    — отметка журнала, снятая ДО ввода
  // inputAt — момент ввода (от него считаются все сроки)
  //
  // Возвращает { ok: true, secondWaveMissing } либо { ok: false, reason }.
  // Вся логика ожидания живёт здесь одна: если тайминги сайта изменятся,
  // править надо только эту функцию и константы в CONFIG.
  async function waitForTransactionDataLoaded(mark, inputAt) {
    const firstEndpoint = CONFIG.transactionLoadEndpoints[0];
    const secondEndpoint = CONFIG.transactionLoadSecondWave;

    // Первая волна обязана уйти. Если её нет — сайт не увидел наш ввод, и
    // это самый опасный исход из возможных: пойти дальше означало бы менять
    // статус тикету, которому мы на самом деле ничего не вписали.
    try {
      await waitFor(
        () => trackedRequestsSince(mark).some((e) => matchesEndpoint(e.url, firstEndpoint)),
        CONFIG.transactionLoadFirstRequestTimeout
      );
    } catch (e) {
      if (e instanceof StopSignal) throw e;
      return { ok: false, reason: 'transaction-load-not-started' };
    }

    const hardDeadline = inputAt + CONFIG.transactionLoadTimeout;
    const secondWaveDeadline = inputAt + CONFIG.transactionLoadSecondWaveTimeout;
    let secondWaveSeen = false;
    let secondWaveMissing = false;

    for (;;) {
      checkStop();

      const now = Date.now();
      const tracked = trackedRequestsSince(mark);
      const inFlight = tracked.filter((e) => e.finishedAt === null);
      const finished = tracked.filter((e) => e.finishedAt !== null);
      const lastFinishedAt = finished.reduce((max, e) => Math.max(max, e.finishedAt), 0);

      if (!secondWaveSeen) {
        secondWaveSeen = finished.some((e) => matchesEndpoint(e.url, secondEndpoint));
      }
      // Второй волны может не быть вовсе — например, если транзакция не
      // найдена. Тогда через свой срок идём дальше, но помечаем результат:
      // молчать об этом нельзя.
      if (!secondWaveSeen && !secondWaveMissing && now >= secondWaveDeadline) {
        secondWaveMissing = true;
      }

      const settled =
        (secondWaveSeen || secondWaveMissing) &&
        now - inputAt >= CONFIG.transactionLoadSettleAfterInput &&
        inFlight.length === 0 &&
        lastFinishedAt > 0 &&
        now - lastFinishedAt >= CONFIG.transactionLoadQuietPeriod;

      if (settled) return { ok: true, secondWaveMissing };
      if (now >= hardDeadline) return { ok: false, reason: 'transaction-load-timeout' };

      await interruptibleSleep(CONFIG.transactionLoadPollInterval);
    }
  }

  function fireClick(el) {
    if (!el) return;
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }

  // Записывает значение в поле ввода так, чтобы Vue его заметил. Простое
  // input.value = x реактивность не тронет: нужно звать нативный сеттер
  // (иначе перехватчик Vue не сработает) и разослать input + change.
  //
  // Прототип выбирается по тегу не для красоты: сеттер HTMLInputElement,
  // позванный на <textarea>, падает с "Illegal invocation". Поле фильтра
  // «Ticket ID» на странице — именно textarea.
  function setInputValue(input, value) {
    const proto =
      input.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const nativeValueSetter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    nativeValueSetter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Виден ли элемент. Намеренно НЕ через offsetParent: блок быстрых
  // фильтров прячется через style="display: none" на родителе, и проверять
  // надо именно цепочку родителей.
  function isElementVisible(el) {
    if (!el) return false;
    let node = el;
    while (node && node.nodeType === 1) {
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      node = node.parentElement;
    }
    return true;
  }

  function getOpenModal() {
    // Второй modal_wrap (с role="dialog") — это тот, что реально показывается при Edit.
    const modals = document.querySelectorAll('.modal_wrap[role="dialog"]');
    for (const m of modals) {
      const style = window.getComputedStyle(m);
      if (style.display !== 'none') return m;
    }
    return null;
  }

  function getTicketRows() {
    return Array.from(document.querySelectorAll('.table-wrapper tbody tr[data-table-row]'));
  }

  // Видимое окно SweetAlert2 (в том числе то, которое мы намеренно НЕ закрыли —
  // например, сообщение об ошибке). getOpenModal() про swal2 ничего не знает:
  // это разные сущности, поэтому нужна отдельная проверка.
  function getOpenSwalPopup() {
    const popup = document.querySelector('.swal2-popup');
    if (!popup) return null;
    const style = window.getComputedStyle(popup);
    if (style.display === 'none' || style.visibility === 'hidden') return null;
    return popup;
  }

  // Достаёт номер тикета из произвольного текста ("Change ticket no.19983972",
  // содержимое ячейки Ticket ID и т.п.)
  function extractTicketNumber(text) {
    const match = String(text == null ? '' : text).match(/\d{4,}/);
    return match ? match[0] : null;
  }

  // Номер тикета из заголовка открытой модалки ("Change ticket no.19983972").
  // Берём именно div.title: у полей формы заголовки — это span.title.
  function getModalTicketId(modal) {
    const titleEls = modal.querySelectorAll('div.title');
    for (const el of titleEls) {
      const match = el.textContent.match(/(?:no\.?|№)\s*(\d{4,})/i);
      if (match) return match[1];
    }
    return null;
  }

  // ------------------------------------------------------------------
  // Поиск колонок по названию из шапки таблицы (на случай, если у
  // другого пользователя колонки перетащены в другом порядке)
  // ------------------------------------------------------------------
  let columnIndexMap = null; // { 'external status': 8, 'ticket id': 9, ... } (1-based, как в nth-child)

  function refreshColumnIndexMap() {
    const headerCells = document.querySelectorAll('.table-wrapper thead th');
    if (headerCells.length === 0) {
      console.warn('[BulkApproveBETA] Не найдены заголовки таблицы — использую резервные номера колонок.');
      columnIndexMap = null;
      return;
    }

    const map = {};
    headerCells.forEach((th, idx) => {
      const label = th.textContent.trim().toLowerCase();
      if (label) map[label] = idx + 1; // nth-child считается с 1
    });
    columnIndexMap = map;

    const required = ['external status', 'ticket id', 'transaction id', 'actions'];
    const missing = required.filter((name) => !map[name]);
    if (missing.length > 0) {
      console.warn(
        `[BulkApproveBETA] Не найдены колонки по названию: ${missing.join(', ')} — для них будут использованы резервные номера.`
      );
    }
  }

  // Возвращает номер колонки по названию, либо резервный номер, если название не нашлось
  function getColumnIndex(name, fallbackIndex) {
    if (!columnIndexMap) return fallbackIndex;
    return columnIndexMap[name.toLowerCase()] || fallbackIndex;
  }

  function getTicketIdFromRow(row) {
    const idx = getColumnIndex('ticket id', 9);
    const cell = row.querySelector(`td:nth-child(${idx})`);
    return cell ? cell.textContent.trim() : '(unknown)';
  }

  function getExternalStatusFromRow(row) {
    const idx = getColumnIndex('external status', 8);
    const cell = row.querySelector(`td:nth-child(${idx})`);
    return cell ? cell.textContent.trim() : '';
  }

  // Приводит External Status к сравнимому виду: нижний регистр, схлопнутые
  // пробелы (включая неразрывные) и БЕЗ числового кода в начале. Код
  // отбрасывается намеренно: в фильтре статусы подписаны с номером
  // («203 Sent (M)»), а в колонке таблицы тот же статус может выводиться и
  // без него — сравнение «как есть» тогда молча не находило бы ни одного
  // тикета. Потери точности тут нет: два статуса с одинаковым текстом и
  // разными кодами по этой колонке всё равно не различить.
  function normalizeExternalStatus(value) {
    return unifyApostrophes(value)
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\d+\s+/, '');
  }

  function matchesRequiredExternalStatus(workflow, externalStatus) {
    const actual = normalizeExternalStatus(externalStatus);
    if (actual === '') return false;
    return workflow.requiredExternalStatuses.some(
      (required) => normalizeExternalStatus(required) === actual
    );
  }

  // Номер колонки Transaction Status: точное название, затем поиск по
  // подстроке (на случай «Transaction status (payout)» и подобного) —
  // требуются ОБА слова, чтобы не подхватить External Status. Резервного
  // номера нет намеренно: не прочитать статус безопаснее, чем прочитать не ту
  // ячейку и решить, что транзакция отклонена.
  function getTransactionStatusColumnIndex() {
    const exact = getColumnIndex('transaction status');
    if (exact) return exact;
    if (!columnIndexMap) return null;
    const key = Object.keys(columnIndexMap).find(
      (name) => name.includes('transaction') && name.includes('status')
    );
    return key ? columnIndexMap[key] : null;
  }

  // Текст колонки Transaction Status, либо null, если колонки нет. null и
  // пустая строка — разные вещи: первое значит «сверять не с чем», второе —
  // «в ячейке ничего не написано»; и то и другое не даёт права обрабатывать
  // тикет, но в отчёте это разные строки.
  function getTransactionStatusFromRow(row) {
    const idx = getTransactionStatusColumnIndex();
    if (!idx) return null;
    const cell = row.querySelector(`td:nth-child(${idx})`);
    if (!cell) return null;
    return cell.textContent.trim();
  }

  // Колонка Ticket type («BT M») — для режима Sent for processing (с 0.29).
  // Только по названию: колонка Type рядом — про пользователя, не про тикет.
  // null — колонки нет, сверять не с чем.
  function getTicketTypeFromRow(row) {
    const idx = getColumnIndex('ticket type');
    if (!idx) return null;
    const cell = row.querySelector(`td:nth-child(${idx})`);
    if (!cell) return null;
    return cell.textContent.trim();
  }

  function sameTicketType(actual, required) {
    const norm = (v) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').toLowerCase();
    return norm(actual) === norm(required);
  }

  // Inside comment после дописывания текста: старый комментарий остаётся,
  // новый текст идёт после « // ». Если текст уже стоит в конце (прошлый
  // прогон дописал его, но статус не сменился) — второй раз не дописываем.
  function appendToComment(existing, text) {
    const base = String(existing == null ? '' : existing).replace(/\s+$/, '');
    if (base === '') return text;
    if (base.endsWith(text)) return base;
    return `${base} // ${text}`;
  }

  // Совпадает ли статус транзакции с требуемым. Сверяем по словам, а не
  // строкой целиком: в колонке попадаются варианты с кодом и пометкой
  // («Rejected», «3 Rejected», «Rejected (M)»).
  function matchesTransactionStatus(actual, required) {
    if (actual == null) return false;
    const words = (v) => ` ${String(v).toLowerCase().replace(/[^a-z]+/g, ' ').trim()} `;
    const want = words(required);
    return want !== '  ' && words(actual).includes(want);
  }

  // Номер колонки Processing Date: точное название, затем поиск по подстроке
  // («Processing date (UTC)» и подобное). Резервного номера нет: это
  // статистика, и лучше честно её не показать, чем посчитать по чужой
  // колонке.
  function getProcessingDateColumnIndex() {
    const exact = getColumnIndex('processing date');
    if (exact) return exact;
    if (!columnIndexMap) return null;
    const key = Object.keys(columnIndexMap).find(
      (name) => name.includes('processing') && name.includes('date')
    );
    return key ? columnIndexMap[key] : null;
  }

  // Разбирает содержимое ячейки Processing Date в Date, либо возвращает null.
  //
  // Дата и время в ячейке стоят на разных строках, и в textContent между ними
  // может не оказаться вообще ничего («2026-09-2214:45:59»), поэтому ищем
  // регуляркой по цифрам, а не режем по пробелу. Время необязательно: если в
  // ячейке только дата, считаем её началом суток.
  //
  // ВАЖНО: время считается по часам браузера. Если сайт однажды начнёт
  // показывать эту колонку в другом часовом поясе, граница «24 часа» уедет
  // на величину смещения — статистика останется осмысленной, но у тикетов
  // возле самой границы отнесение может измениться.
  function parseProcessingDate(raw) {
    const m = String(raw == null ? '' : raw).match(
      /(\d{4})-(\d{1,2})-(\d{1,2})(?:\D*(\d{1,2}):(\d{2})(?::(\d{2}))?)?/
    );
    if (!m) return null;

    const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const [hours, minutes, seconds] = [Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)];

    const date = new Date(year, month - 1, day, hours, minutes, seconds);
    // Отсекаем несуществующие даты (13-й месяц, 31 февраля): конструктор Date
    // молча их переносит, и «31.02» превратилось бы в 3 марта.
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day ||
      date.getHours() !== hours
    ) {
      return null;
    }

    return date;
  }

  // Возраст тикета в часах на момент вызова, либо null, если колонки нет или
  // дату не удалось разобрать. Возвращает и сырой текст — он попадает в
  // результат прогона, чтобы в консоли было видно, из чего считали.
  function getProcessingAgeFromRow(row) {
    const idx = getProcessingDateColumnIndex();
    if (!idx) return null;
    const cell = row.querySelector(`td:nth-child(${idx})`);
    if (!cell) return null;

    const raw = cell.textContent.trim();
    const date = parseProcessingDate(raw);
    if (!date) return { raw, ageHours: null };

    return { raw, ageHours: (Date.now() - date.getTime()) / 3600000 };
  }

  function getTransactionIdFromRow(row) {
    const idx = getColumnIndex('transaction id', 11);
    const cell = row.querySelector(`td:nth-child(${idx})`);
    return cell ? cell.textContent.trim() : '';
  }

  // Номер колонки Transaction ID строго по названию, БЕЗ резервного номера.
  // Отличается от getTransactionIdFromRow намеренно: там резервный индекс 11
  // уместен (привязка пойманных окон к тикету — не критичное решение), а
  // здесь по значению решается, перезаписывать ли номер транзакции. Прочитать
  // не ту колонку и на этом основании что-то решить — недопустимо.
  function getTransactionIdColumnIndex() {
    const exact = getColumnIndex('transaction id');
    if (exact) return exact;
    if (!columnIndexMap) return null;
    const key = Object.keys(columnIndexMap).find(
      (name) => name.includes('transaction') && name.includes('id')
    );
    return key ? columnIndexMap[key] : null;
  }

  // Текст колонки Transaction ID, либо null, если колонку не нашли по имени.
  function getTransactionIdByName(row) {
    const idx = getTransactionIdColumnIndex();
    if (!idx) return null;
    const cell = row.querySelector(`td:nth-child(${idx})`);
    return cell ? cell.textContent.trim() : null;
  }

  // Превращает текст денежной ячейки в число: убирает валютные символы,
  // пробелы и разделители тысяч. Возвращает null, если разобрать не вышло
  // (ячейка пустая или там не число).
  // Приводит денежную строку к виду «-1234.56»: убирает валюту и пробелы всех
  // видов (включая неразрывные) и разбирается с разделителями.
  // Возвращает null, если разобрать не вышло.
  //
  // Разделители неоднозначны: «1,234» — это тысяча двести тридцать четыре или
  // одна целая двести тридцать четыре тысячных? Правила:
  //   • есть и точка, и запятая — десятичный тот, что ПОСЛЕДНИЙ, второй убираем
  //     как разделитель тысяч (1.234,56 → 1234.56 и 1,234.56 → 1234.56);
  //   • только запятая — десятичная, если после неё 1-2 цифры (1,50 → 1.50),
  //     иначе разделитель тысяч (1,234 → 1234);
  //   • только точка — трогать не надо, она уже десятичная.
  function normalizeAmountString(raw) {
    let s = String(raw == null ? '' : raw).replace(/[\s\u00A0\u202F\u2009]/g, '');
    const negative = s.includes('-');
    s = s.replace(/[^\d.,]/g, '');
    if (s === '') return null;

    const lastDot = s.lastIndexOf('.');
    const lastComma = s.lastIndexOf(',');

    if (lastDot !== -1 && lastComma !== -1) {
      const decimalSep = lastDot > lastComma ? '.' : ',';
      const thousandsSep = decimalSep === '.' ? ',' : '.';
      s = s.split(thousandsSep).join('');
      s = s.replace(decimalSep, '.');
    } else if (lastComma !== -1) {
      const afterComma = s.length - lastComma - 1;
      s = afterComma > 0 && afterComma <= 2 ? s.replace(',', '.') : s.split(',').join('');
    }

    // На этом месте допустима ровно одна точка
    if ((s.match(/\./g) || []).length > 1) return null;
    if (s === '' || s === '.') return null;
    if (Number.isNaN(Number(s))) return null;

    return (negative ? '-' : '') + s;
  }

  // Число из денежной строки (0, если сумма 0), либо null, если распарсить
  // не удалось (ячейка пустая или там не число).
  function parseAmountText(raw) {
    const normalized = normalizeAmountString(raw);
    return normalized === null ? null : Number(normalized);
  }

  // Совпадают ли две денежные строки ЧИСЛЕННО. Сравнивать строками нельзя:
  // сайт вправе показать «1 500.00» там, где мы записали «1500.00», — это то
  // же самое число, а не расхождение.
  function sameAmount(a, b) {
    const na = parseAmountText(a);
    const nb = parseAmountText(b);
    if (na === null || nb === null) return false;
    return Math.abs(na - nb) < 0.005;
  }

  // Возвращает { raw, value } из колонки Amount, либо null, если колонка не
  // нашлась по названию (резервного номера для неё нет — колонка нужна не
  // всем workflow, поэтому лучше честно не знать сумму, чем читать не ту
  // ячейку). value — число (0, если сумма 0), либо null, если распарсить
  // не удалось (например, ячейка пустая или содержит не число).
  function getAmountFromRow(row) {
    const idx = getColumnIndex('amount');
    if (!idx) return null;
    const cell = row.querySelector(`td:nth-child(${idx})`);
    if (!cell) return null;
    const raw = cell.textContent.trim();
    return { raw, value: parseAmountText(raw) };
  }

  // Номер колонки Transaction Amount. Сначала точное совпадение названия,
  // затем запасной поиск по подстроке — на случай, если колонка называется
  // «Transaction amount, USD» и подобное. Подстрока требует ОБА слова, чтобы
  // не перепутать её с простой колонкой Amount. Резервного номера нет
  // намеренно: прочитать не ту денежную ячейку хуже, чем не прочитать ничего.
  function getTransactionAmountColumnIndex() {
    const exact = getColumnIndex('transaction amount');
    if (exact) return exact;
    if (!columnIndexMap) return null;
    const key = Object.keys(columnIndexMap).find(
      (name) => name.includes('transaction') && name.includes('amount')
    );
    return key ? columnIndexMap[key] : null;
  }

  // Возвращает { raw, value } из колонки Transaction Amount, либо null, если
  // колонки нет. raw — текст ячейки как есть (именно он попадёт в поле
  // Amount by receipt), value нужен только чтобы отличить «сумма есть» от
  // «там пусто/ноль/не число».
  function getTransactionAmountFromRow(row) {
    const idx = getTransactionAmountColumnIndex();
    if (!idx) return null;
    const cell = row.querySelector(`td:nth-child(${idx})`);
    if (!cell) return null;
    const raw = cell.textContent.trim();
    return { raw, value: parseAmountText(raw) };
  }

  // Единственное место, где решается, в каком виде сумма попадёт в поле
  // Amount by receipt. Вписываем чистое число: в 2.6 значение вставлялось
  // текстом ячейки как есть (вместе с валютой и пробелом-разделителем), и
  // часть тикетов закрывалась со статусом, но без суммы — сайт такую строку
  // не сохранял, а на непустое поле не ругался.
  //
  // Возвращает строку для вставки либо null, если формат ячейки понять
  // не удалось. Через Number намеренно НЕ гоняем: «1500.00» превратилось бы
  // в «1500», а копейки лучше сохранить как есть.
  function formatAmountForReceipt(raw) {
    return normalizeAmountString(raw);
  }

  function getEditLinkFromRow(row) {
    const idx = getColumnIndex('actions', 3);
    const cell = row.querySelector(`td:nth-child(${idx})`);
    return cell ? cell.querySelector('a') : null;
  }

  // Ищем строку по номеру тикета, а НЕ по позиции в таблице: таблица
  // перерисовывается прямо во время прогона (частое применение фильтров,
  // ответы сервера), строки сдвигаются — и обращение по индексу молча
  // подсунуло бы другой тикет или навсегда пропустило один из них.
  function findRowByTicketId(ticketId) {
    const wanted = extractTicketNumber(ticketId);
    if (!wanted) return null;
    return getTicketRows().find((r) => extractTicketNumber(getTicketIdFromRow(r)) === wanted) || null;
  }

  // Находит .input-group внутри модалки, где <span class="title"> точно равен label
  // ------------------------------------------------------------------
  // АВТОПИЛОТ: скрипт сам подставляет тикеты в фильтр сайта пачками.
  //
  // Раньше режим «по списку» работал только с тем, что оператор уже вывел
  // на экран: вставил сотню номеров в поиск, нажал Apply, запустил прогон,
  // дождался, вставил следующую сотню. На списке в пятьсот тикетов это пять
  // ручных заходов, между которыми прогон стоит и ждёт человека.
  //
  // Здесь тот же цикл делает скрипт. Пачка — ровно autopilotChunkSize: это
  // предел одной страницы выдачи, а пагинацией пользоваться нельзя
  // (страницы нестабильны, прогон по ним терял бы тикеты молча).
  // ------------------------------------------------------------------

  // Поле фильтра «Ticket ID» — textarea, номера в нём разделяются переводом
  // строки. Сначала ищем внутри формы фильтров, потом по всей странице:
  // форма может называться иначе, а плейсхолдер у поля уникален.
  function getTicketIdFilterInput() {
    return (
      document.querySelector('#filter_form textarea[placeholder="Ticket ID"]') ||
      document.querySelector('textarea[placeholder="Ticket ID"]')
    );
  }

  function getFilterApplyButton() {
    return (
      document.querySelector('#filter_form .btn-block button[type="submit"]') ||
      document.querySelector('#filter_form button[type="submit"]')
    );
  }

  // Кнопка, раскрывающая блок быстрых фильтров. Ищем по подписи, а не по
  // порядковому номеру: рядом стоят ещё «Filters» и «Column settings».
  function getQuickFiltersToggle() {
    return Array.from(document.querySelectorAll('button.btn-settings-columns')).find((b) =>
      /quick\s*filters/i.test(b.textContent || '')
    );
  }

  // Чего не хватает для автопилота. Пустой массив — всё на месте.
  function autopilotMissingControls() {
    const missing = [];
    if (!getTicketIdFilterInput()) missing.push('поле фильтра «Ticket ID»');
    if (!getFilterApplyButton()) missing.push('кнопка Apply у фильтров');
    return missing;
  }

  function chunkArray(items, size) {
    const out = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
  }

  // Состав таблицы одной строкой — по нему видно, перестроилась она или нет.
  // Берём текст ячеек, а не номера тикетов: номер читается через карту
  // колонок, которая на момент перестройки может быть ещё старой.
  function tableSignature() {
    return getTicketRows()
      .map((row) => row.textContent.replace(/\s+/g, ' ').trim())
      .join('§');
  }

  // Ждёт, пока сайт перестроит таблицу после Apply.
  //
  // Ориентируемся на состав таблицы, а не на запросы: запрос за выдачей
  // уходит с пустым URL (проверено на боевой странице), и отличить его от
  // любого другого нечем.
  //
  // Возвращает { ok: true, empty } либо { ok: false, reason }.
  async function waitForTableAfterApply(mark, clickedAt) {
    const hardDeadline = clickedAt + CONFIG.autopilotTableTimeout;
    let lastSignature = null;
    let stableSince = 0;

    for (;;) {
      checkStop();

      const now = Date.now();
      const signature = tableSignature();
      const rowCount = getTicketRows().length;

      if (signature !== lastSignature) {
        lastSignature = signature;
        stableSince = now;
      }

      const settledLongEnough = now - clickedAt >= CONFIG.autopilotTableSettleMin;
      // Пустая таблица и «таблица ещё грузится» выглядят на экране одинаково,
      // поэтому пустой выдаче нужен свой, более длинный срок И отсутствие
      // незакрытых запросов. Ошибиться здесь не страшно — тикеты такой пачки
      // остаются в памяти списка и попадут в следующий прогон, — но обидно,
      // и лишняя проверка стоит дёшево.
      const quietLongEnough =
        now - stableSince >=
        (rowCount === 0 ? CONFIG.autopilotEmptyConfirm : CONFIG.autopilotTableQuietPeriod);
      const nothingPending = rowCount > 0 || requestsInFlightSince(mark) === 0;

      if (settledLongEnough && quietLongEnough && nothingPending) {
        return { ok: true, empty: rowCount === 0 };
      }
      if (now >= hardDeadline) return { ok: false, reason: 'table-timeout' };

      await interruptibleSleep(200);
    }
  }

  // Подставляет пачку номеров в фильтр и дожидается новой выдачи.
  //
  // Возвращает { ok: true, ticketIds } либо { ok: false, reason, detail },
  // где reason — код для сообщения об остановке прогона.
  async function applyTicketIdFilter(ticketIds, workflow) {
    const log = `[BulkApproveBETA/${workflow.id}]`;

    const area = getTicketIdFilterInput();
    if (!area) return { ok: false, reason: 'no-filter-input' };

    const applyBtn = getFilterApplyButton();
    if (!applyBtn) return { ok: false, reason: 'no-apply-button' };

    // Блок быстрых фильтров может быть свёрнут. Поле при этом в DOM есть, но
    // скрыто — писать в скрытое поле сайт, скорее всего, примет, однако
    // проверить это нечем, а разворачивать блок дёшево.
    if (!isElementVisible(area)) {
      const toggle = getQuickFiltersToggle();
      if (!toggle) return { ok: false, reason: 'quick-filters-collapsed' };
      console.log(`${log} Блок быстрых фильтров свёрнут — раскрываю.`);
      fireClick(toggle);
      try {
        await waitFor(() => isElementVisible(getTicketIdFilterInput()), 5000);
      } catch (e) {
        if (e instanceof StopSignal) throw e;
        return { ok: false, reason: 'quick-filters-collapsed' };
      }
    }

    const text = ticketIds.join('\n');
    setInputValue(area, text);

    // Читаем обратно. Это не тавтология из 2.7: там мы проверяли собственную
    // запись в поле, значение которого потом всё равно уходило из Vue-модели.
    // Здесь поле — вход фильтра, и если сайт его подрезал (маска, лимит
    // длины), то в выдачу уедет не тот набор тикетов, а узнать об этом после
    // Apply будет уже неоткуда.
    const readBack = String(area.value == null ? '' : area.value);
    const missing = ticketIds.filter((id) => !readBack.includes(id));
    if (missing.length > 0) {
      return {
        ok: false,
        reason: 'filter-value-rejected',
        detail: `в поле не оказалось ${missing.length} из ${ticketIds.length} номеров`,
      };
    }

    console.log(`${log} Подставил в фильтр ${ticketIds.length} тикетов, жму Apply.`);
    const mark = requestLogMark();
    const clickedAt = Date.now();
    fireClick(applyBtn);

    const waited = await waitForTableAfterApply(mark, clickedAt);
    if (!waited.ok) return { ok: false, reason: waited.reason };

    // Набор колонок после перестройки теоретически тот же, но карта колонок
    // снималась до Apply и с тех пор пережила полное пересоздание таблицы.
    // Перечитать её дешевле, чем однажды прочитать номер тикета из чужой
    // колонки.
    refreshColumnIndexMap();

    if (waited.empty) {
      console.warn(`${log} По этой пачке сайт не показал ни одного тикета.`);
      return { ok: true, ticketIds: [] };
    }

    const shown = getTicketRows().map((row) => getTicketIdFromRow(row));
    const asked = new Set(ticketIds);
    const strangers = shown.filter((id) => !asked.has(id));

    // Главная страховка автопилота. Если в выдаче есть хоть один тикет, о
    // котором мы не спрашивали, значит фильтр не применился — и мы сейчас
    // собираемся обрабатывать чужую выборку. Такое должно останавливать
    // прогон, а не пролезать в отчёт строкой статистики.
    if (strangers.length > 0) {
      return {
        ok: false,
        reason: 'filter-not-applied',
        detail:
          `в выдаче ${strangers.length} тикетов, которых не было в пачке ` +
          `(например ${strangers.slice(0, 3).join(', ')})`,
      };
    }

    console.log(`${log} Сайт показал ${shown.length} тикетов из ${ticketIds.length} запрошенных.`);
    return { ok: true, ticketIds: shown };
  }

  // Формулировки для остановок автопилота. Держим рядом с кодами, которые
  // возвращает applyTicketIdFilter.
  function describeAutopilotFailure(reason, detail) {
    const tail = detail ? ` (${detail})` : '';
    switch (reason) {
      case 'no-filter-input':
        return 'на странице не нашлось поле фильтра «Ticket ID» — подставить пачку некуда';
      case 'no-apply-button':
        return 'на странице не нашлась кнопка Apply у фильтров — применить пачку нечем';
      case 'quick-filters-collapsed':
        return 'блок быстрых фильтров свёрнут, и раскрыть его не удалось';
      case 'filter-value-rejected':
        return `сайт не принял список номеров в поле фильтра${tail}`;
      case 'table-timeout':
        return `таблица не перестроилась за ${CONFIG.autopilotTableTimeout / 1000} с после Apply`;
      case 'filter-not-applied':
        return `фильтр не применился${tail} — обрабатывать эту выдачу нельзя`;
      default:
        return `не удалось подставить пачку (${reason})`;
    }
  }

  // label — название поля или несколько вариантов названия (с 0.35)
  function findFieldGroup(modal, label) {
    const labels = [].concat(label).map((l) => l.toLowerCase());
    const groups = modal.querySelectorAll('.form-add .input-group');
    for (const g of groups) {
      const titleEl = g.querySelector(':scope > span.title, :scope > [class*="title"]');
      const title = titleEl ? titleEl.textContent.trim().toLowerCase() : '';
      if (title && labels.some((l) => title.startsWith(l))) {
        return g;
      }
    }
    return null;
  }

  // Поле суммы по чеку в окне Edit. У BT M оно подписано «Amount by
  // receipt»; сайт в тексте ошибки называет его «Amount on receipt» — на
  // случай такой подписи (например, у тикетов SMP, с 0.35) понимаем обе.
  const AMOUNT_RECEIPT_LABELS = ['Amount by receipt', 'Amount on receipt'];

  // Пытается аккуратно закрыть открытую модалку кнопкой Cancel (используется при остановке)
  function tryCancelModal() {
    const modal = getOpenModal();
    if (!modal) return;
    const cancelBtn = modal.querySelector('.filter.btn-block .btn-default');
    if (cancelBtn) {
      fireClick(cancelBtn);
    }
  }

  // Вызывается при ЛЮБОЙ ошибке уже ПОСЛЕ того, как модалка Edit открылась.
  // Критично закрыть её здесь: если оставить открытой, при клике Edit на
  // следующей строке сайт может не открыть новую модалку, а переиспользовать
  // старую — и скрипт применит статус/Apply к чужому, предыдущему тикету
  // (именно так один раз к тикету оказалась привязана транзакция от другого
  // тикета). Ждём подтверждения закрытия, а не просто кликаем и надеемся.
  async function failTicket(ticketId, workflow, result) {
    tryCancelModal();
    try {
      await waitForGone(() => getOpenModal(), 3000);
    } catch (e) {
      if (e instanceof StopSignal) throw e;
      console.warn(
        `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: не удалось закрыть модалку после ошибки (${result.reason}) — ` +
        `перед следующим тикетом попробую закрыть её ещё раз; если снова не выйдет, прогон остановится автоматически.`
      );
    }
    return result;
  }

  // ------------------------------------------------------------------
  // ПРОВЕРКА, ЧТО СУММА ДЕЙСТВИТЕЛЬНО СОХРАНИЛАСЬ.
  //
  // Зачем отдельная проверка. До 2.7 скрипт считал доказательством чтение
  // input.value сразу после записи — но это тавтология: читается то же
  // значение, которое сами и записали. На Apply уходит внутренняя модель Vue,
  // и если она значение не подхватила (или бэкенд его не разобрал), тикет
  // закрывался с новым статусом, но без суммы. Окно «Amount on receipt field
  // must be filled in» при этом не появлялось: оно про ПУСТОЕ поле, а здесь
  // поле было непустым — просто негодным.
  //
  // Сначала смотрим колонку Amount в строке: после сохранения там должна
  // появиться сумма, и это не стоит ни одного лишнего окна. Если там всё ещё
  // ноль (или таблица не перечиталась с сервера) — переоткрываем Edit и
  // читаем поле напрямую.
  //
  // Возвращает { verdict, storedAmount, note }:
  //   'saved'      — число совпало;
  //   'not-saved'  — сумма не сохранилась или сохранилась другой;
  //   'unverified' — проверить не удалось (строки нет, окно не открылось и т.п.).
  // ------------------------------------------------------------------
  // Общая проверка «значение действительно сохранилось», одна на все поля.
  //
  // Родилась из verifyAmountSaved (2.7) — там же описана причина её
  // существования: чтение того же input.value, который мы сами и записали,
  // не доказывает ничего, потому что на Apply уходит модель Vue. Настоящая
  // проверка возможна только ПОСЛЕ Apply.
  //
  // Параметры различий между полями всего три: чем читать из строки таблицы,
  // как сравнивать и как называется поле в окне.
  async function verifyFieldSaved(opts) {
    const { ticketId, workflow, fieldLabel, expected, readFromRow, isSame, rowSourceName } = opts;

    // Быстрый путь: значение уже видно в списке — значит, сервер его принял.
    // Таблица после Apply перечитывается не мгновенно, а на перегруженном
    // сайте строка какое-то время показывает старое значение, поэтому
    // смотрим её несколько раз, а не один (с 3.3.1 / 0.32). Колонки нет
    // (readFromRow вернул null) — ждать в таблице нечего, сразу в окно.
    let row = null;
    const rowDeadline = Date.now() + CONFIG.verifyRowWait;
    for (;;) {
      row = findRowByTicketId(ticketId) || row;
      const rowValue = row ? readFromRow(row) : undefined;
      if (rowValue !== null && rowValue !== undefined && rowValue !== '' && isSame(rowValue, expected)) {
        return { verdict: 'saved', stored: rowValue, note: `подтверждено по ${rowSourceName}` };
      }
      if ((row && rowValue === null) || Date.now() >= rowDeadline) break;
      await interruptibleSleep(250);
    }
    if (!row) return { verdict: 'unverified', note: 'строка пропала из таблицы после сохранения' };

    // Путь сомнения: в списке по-прежнему не то — открываем тикет и смотрим
    // само поле. Окно заполняет поля не сразу, а когда догрузит данные
    // тикета; ложное «поле пустое» на медленном сайте (529) уже
    // останавливало прогон, хотя номер сохранялся. Поэтому пустое поле —
    // ещё не приговор: ждём, пока оно заполнится, а если нет — закрываем
    // окно, выжидаем и смотрим ещё раз.
    let attempt = 0;
    for (;;) {
      attempt++;
      const check = await readFieldFromEditWindow(row, opts);
      if (check.verdict !== 'empty') return check;
      if (attempt >= CONFIG.verifyFieldAttempts) {
        return {
          verdict: 'not-saved',
          stored: '',
          note: attempt > 1 ? `поле пустое (проверено ${attempt} раза)` : 'поле пустое',
        };
      }
      await interruptibleSleep(CONFIG.verifyRetryDelay);
      row = findRowByTicketId(ticketId) || row;
    }
  }

  // Одна перепроверка через окно Edit: открыть, убедиться, что это тот
  // тикет, дождаться, пока поле заполнится, прочитать и закрыть окно.
  // verdict 'empty' — поле так и осталось пустым за отведённое время.
  async function readFieldFromEditWindow(row, opts) {
    const { ticketId, workflow, fieldLabel, expected, isSame } = opts;
    const editLink = getEditLinkFromRow(row);
    if (!editLink) {
      return { verdict: 'unverified', note: 'в строке нет кнопки Edit для перепроверки' };
    }

    fireClick(editLink);

    try {
      let modal;
      try {
        modal = await waitFor(() => getOpenModal());
      } catch (e) {
        if (e instanceof StopSignal) throw e;
        return { verdict: 'unverified', note: 'окно не открылось для перепроверки' };
      }

      // Та же паранойя, что и в основном проходе: читать чужое окно нельзя,
      // иначе можно объявить значение сохранённым по данным другого тикета.
      let modalTicketId;
      try {
        modalTicketId = await waitFor(() => getModalTicketId(modal));
      } catch (e) {
        if (e instanceof StopSignal) throw e;
        return { verdict: 'unverified', note: 'не удалось прочитать номер тикета в окне проверки' };
      }
      if (modalTicketId !== extractTicketNumber(ticketId)) {
        return {
          verdict: 'unverified',
          note: `при перепроверке открылся другой тикет (${modalTicketId})`,
        };
      }

      let group;
      try {
        group = await waitFor(() => findFieldGroup(modal, fieldLabel));
      } catch (e) {
        if (e instanceof StopSignal) throw e;
        return { verdict: 'unverified', note: `в окне проверки нет поля ${[].concat(fieldLabel).join(' / ')}` };
      }

      const readStored = () => {
        const input = group.querySelector(
          'input.mx-input, input[type="text"]:not(.multiselect__input)'
        );
        return input ? input.value.trim() : '';
      };
      // Ждём, пока поле заполнится: пустое сразу после открытия — это
      // обычно ещё не загруженные данные, а не несохранённое значение
      const loadDeadline = Date.now() + CONFIG.verifyFieldLoadTimeout;
      let stored = readStored();
      while (stored === '' && Date.now() < loadDeadline) {
        await interruptibleSleep(200);
        stored = readStored();
      }

      if (stored === '') return { verdict: 'empty', stored };
      if (isSame(stored, expected)) {
        return { verdict: 'saved', stored, note: 'подтверждено по полю в окне' };
      }
      return { verdict: 'not-saved', stored, note: `в поле "${stored}"` };
    } finally {
      // Окно проверки обязано закрыться при ЛЮБОМ исходе: незакрытая модалка
      // роняет следующий тикет каскадом (stale-modal-before-edit), из-за
      // которого транзакция уже уезжала в чужой тикет.
      tryCancelModal();
      try {
        await waitForGone(() => getOpenModal(), 3000);
      } catch (e) {
        if (!(e instanceof StopSignal)) {
          console.warn(
            `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: окно проверки не закрылось — ` +
            `перед следующим тикетом скрипт попробует закрыть его ещё раз.`
          );
        }
      }
    }
  }

  function verifyAmountSaved(ticketId, expectedAmount, workflow) {
    return verifyFieldSaved({
      ticketId,
      workflow,
      fieldLabel: AMOUNT_RECEIPT_LABELS,
      expected: expectedAmount,
      readFromRow: (row) => {
        const amount = getAmountFromRow(row);
        return amount ? amount.raw : null;
      },
      isSame: sameAmount,
      rowSourceName: 'колонке Amount',
    });
  }

  function verifyTransactionIdSaved(ticketId, expected, workflow) {
    return verifyFieldSaved({
      ticketId,
      workflow,
      fieldLabel: 'Transaction ID',
      expected,
      // Только по названию колонки: прочитать чужую и объявить сохранение
      // хуже, чем лишний раз переоткрыть окно.
      readFromRow: getTransactionIdByName,
      // Строгое сравнение: номер транзакции не число, нормализовать нельзя
      isSame: (a, b) => String(a).trim() === String(b).trim(),
      rowSourceName: 'колонке Transaction ID',
    });
  }

  // ------------------------------------------------------------------
  // Основная логика: обработка одного тикета
  // ------------------------------------------------------------------
  async function processTicket(row, index, total, workflow) {
    const ticketId = getTicketIdFromRow(row);
    const transactionId = getTransactionIdFromRow(row);
    currentTicketId = ticketId; // чтобы пойманные попапы привязывались к этому тикету
    currentTransactionId = transactionId;
    currentReplacedTransactionId = null;
    try {
      // Transaction ID и возраст тикета навешиваем здесь, в одной точке, а не
      // в каждом из полутора десятков return'ов внутри processTicketInner.
      // Первый нужен для окна «скопировать в таблицу», второй — для сводки
      // «свежих / зависших» в конце прогона. Возраст берём до обработки: это
      // сколько тикет реально прождал, а не сколько прошло к концу прогона.
      const processing = getProcessingAgeFromRow(row);
      const result = await processTicketInner(row, ticketId, index, total, workflow);
      if (result && !result.transactionId) result.transactionId = transactionId;
      // Замену старого номера помечаем у ЛЮБОГО исхода, а не только у
      // успеха: если после замены что-то сорвалось, окно закрылось без Apply
      // и в тикете остался старый номер — человеку это надо видеть.
      if (result && currentReplacedTransactionId) {
        result.replacedTransactionId = currentReplacedTransactionId;
      }
      if (result && processing) {
        result.processingDate = processing.raw;
        result.ageHours = processing.ageHours;
      }
      return result;
    } finally {
      currentTicketId = null;
      currentTransactionId = null;
      currentReplacedTransactionId = null;
    }
  }

  async function processTicketInner(row, ticketId, index, total, workflow) {
    const externalStatus = getExternalStatusFromRow(row);

    if (!matchesRequiredExternalStatus(workflow, externalStatus)) {
      console.log(
        `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: External Status = "${externalStatus}" ` +
        `(нужен один из: ${workflow.requiredExternalStatuses.join(' / ')}) — пропускаю.`
      );
      return { ticketId, status: 'skipped', reason: 'wrong-external-status', externalStatus };
    }

    // Тип тикета (режим Sent for processing). Не прочитали — не трогаем:
    // «не знаю» здесь работает как «нет».
    if (workflow.requiredTicketType) {
      const ticketType = getTicketTypeFromRow(row);
      if (ticketType === null) {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: не нашёл колонку ` +
          `Ticket type — сверить тип тикета нечем, пропускаю.`
        );
        return { ticketId, status: 'skipped', reason: 'no-ticket-type-column', externalStatus };
      }
      if (!sameTicketType(ticketType, workflow.requiredTicketType)) {
        console.log(
          `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: Ticket type = ` +
          `"${ticketType}" (нужен "${workflow.requiredTicketType}") — пропускаю.`
        );
        return { ticketId, status: 'skipped', reason: 'wrong-ticket-type', externalStatus, ticketType };
      }
    }

    // Статус транзакции — второе обязательное условие, и проверяется оно до
    // открытия Edit: тикет с подходящим External Status, но не отклонённой
    // транзакцией закрывать ответом пользователю нельзя, и трогать его вообще
    // не надо. Не смогли прочитать — тоже не трогаем: «не знаю» здесь должно
    // работать как «нет», иначе широкий пул статусов становится опасным.
    if (workflow.requiredTransactionStatus) {
      const txStatus = getTransactionStatusFromRow(row);

      if (txStatus === null) {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: не нашёл колонку ` +
          `Transaction Status — сверить статус транзакции нечем, пропускаю.`
        );
        return {
          ticketId,
          status: 'skipped',
          reason: 'no-transaction-status-column',
          externalStatus,
        };
      }

      if (!matchesTransactionStatus(txStatus, workflow.requiredTransactionStatus)) {
        console.log(
          `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: Transaction Status = ` +
          `"${txStatus}" (нужен "${workflow.requiredTransactionStatus}") — пропускаю.`
        );
        return {
          ticketId,
          status: 'skipped',
          reason: 'transaction-not-rejected',
          externalStatus,
          transactionStatus: txStatus,
        };
      }
    }

    // Отбор по списку. Он работает в обоих режимах со списком — и там, где
    // в списке пары «тикет → транзакция», и там, где одни номера тикетов.
    // Проверка стоит отдельно от подстановки номера специально: список сам
    // по себе решает, БРАТЬ ли тикет, а что в него вписать — вопрос второй.
    //
    // С автопилотом на экране и так только тикеты из пачки, но список — это
    // ещё и защита: если фильтр однажды вернёт не то, тикет не будет тронут
    // даже при подходящем статусе.
    if (currentListPairs && !currentListPairs.has(ticketId)) {
      console.log(
        `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: в списке его нет — пропускаю.`
      );
      return { ticketId, status: 'skipped', reason: 'not-in-list', externalStatus };
    }

    // Дубль из прошлых прогонов. Автопилот таких и не запрашивает, но без
    // автопилота тикет может оказаться на экране, если оператор вывел его
    // сам, — и тогда его тоже не трогаем.
    if (currentListDuplicates && currentListDuplicates.has(ticketId)) {
      const known = currentListDuplicates.get(ticketId);
      console.log(
        `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: в прошлом прогоне сайт ` +
        `сказал, что транзакция занята` + (known.ownerTicketId ? ` обращением ${known.ownerTicketId}` : '') +
        ` — не открываю.`
      );
      return {
        ticketId,
        status: 'skipped',
        reason: 'transaction-duplicate-known',
        attemptedTransactionId: known.transactionId,
        ownerTicketId: known.ownerTicketId,
        popupText: known.popupText,
        externalStatus,
      };
    }

    // Номер транзакции приходит не со страницы, а из списка. Решаем здесь,
    // что впишем, но саму запись делаем позже — внутри окна и только после
    // проверки личности тикета.
    let transactionIdToFill = null;
    if (workflow.fillTransactionIdFromList) {
      const wanted = currentListPairs ? currentListPairs.get(ticketId) : null;
      if (!wanted) {
        // Сюда можно попасть только если список есть, тикет в нём есть, а
        // номера у него нет — для этого режима список разбирается парами,
        // так что это означало бы сломанный разбор, а не обычный пропуск.
        console.warn(
          `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: ` +
          `в списке нет номера транзакции — пропускаю.`
        );
        return { ticketId, status: 'skipped', reason: 'not-in-list', externalStatus };
      }
      transactionIdToFill = wanted;

      // Дешёвая отсечка по таблице, если колонка нашлась ПО НАЗВАНИЮ. Тикет
      // с чужим номером транзакции даже не открываем: перезаписывать чужую
      // транзакцию нельзя, а разбираться с этим должен человек.
      const rowTx = getTransactionIdByName(row);
      if (rowTx !== null && rowTx !== '' && rowTx !== wanted && currentOverwriteTx) {
        // С галочкой не пропускаем, но и не переписываем здесь: замена
        // случится только в окне Edit, после проверки личности тикета.
        console.log(
          `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: в тикете ` +
          `"${rowTx}", в списке "${wanted}" — галочка «Переписывать» включена, открываю.`
        );
      } else if (rowTx !== null && rowTx !== '' && rowTx !== wanted) {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: в списке стоит ` +
          `"${wanted}", а в тикете уже "${rowTx}" — ничего не меняю, нужна ручная проверка.`
        );
        return {
          ticketId,
          status: 'skipped',
          reason: 'transaction-id-mismatch',
          existingTransactionId: rowTx,
          wantedTransactionId: wanted,
          detectedIn: 'таблица',
          externalStatus,
        };
      }
    }

    // Тикеты с Amount = 0 раньше просто пропускались. Теперь решаем здесь,
    // ЧТО именно впишем в поле Amount by receipt — но саму запись делаем
    // позже, уже внутри открытого окна и только после проверки личности
    // тикета. Если подставить нечего — ведём себя как раньше: не открываем
    // тикет вообще и выносим его в список для ручной проверки.
    let amountToFill = null;
    if (workflow.fillAmountFromTransaction) {
      const amount = getAmountFromRow(row);
      if (amount && amount.value === 0) {
        const txAmount = getTransactionAmountFromRow(row);

        // Брать нечего: колонки нет, ячейка пустая или там ноль.
        if (!txAmount || txAmount.raw === '' || txAmount.value === 0) {
          console.log(
            `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: Amount = 0, ` +
            `и в Transaction Amount нечего взять (${txAmount ? `"${txAmount.raw}"` : 'колонка не найдена'}) — ` +
            `пропускаю, нужна ручная проверка.`
          );
          return { ticketId, status: 'skipped', reason: 'zero-amount', externalStatus };
        }

        amountToFill = formatAmountForReceipt(txAmount.raw);

        // В ячейке что-то есть, но это не разбирается как сумма («12.34.56»,
        // «USD», «—»). Отделяем от «нечего взять» специально: пустая ячейка и
        // нечитаемая — разные поводы, и вторая может означать, что на сайте
        // поменялся формат колонки и скрипт пора чинить.
        //
        // Второе условие — страховка для денег: вписываем не то, что
        // прочитали, а нормализованную строку, и обязаны убедиться, что она
        // осталась тем же числом. Сейчас обе функции считают одинаково, так
        // что сработать оно не должно; но formatAmountForReceipt — это
        // задокументированная точка смены формата, и если её однажды изменят
        // (округление, отбрасывание копеек), лучше не вписать ничего, чем
        // записать не ту сумму.
        if (amountToFill === null || txAmount.value === null || !sameAmount(amountToFill, txAmount.raw)) {
          console.warn(
            `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: не понял формат суммы ` +
            `"${txAmount.raw}" в Transaction Amount — не рискую вписывать, нужна ручная проверка.`
          );
          return {
            ticketId,
            status: 'skipped',
            reason: 'amount-format-unclear',
            transactionAmountRaw: txAmount.raw,
            externalStatus,
          };
        }

        console.log(
          `[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: Amount = 0 — ` +
          `впишу в Amount by receipt сумму из Transaction Amount "${txAmount.raw}" как "${amountToFill}".`
        );
      }
    }

    console.log(`[BulkApproveBETA/${workflow.id}] (${index + 1}/${total}) Тикет ${ticketId}: открываю Edit...`);

    checkStop();

    // ЗАЩИТА ОТ ЧУЖОГО ОКНА: окна с ошибкой мы намеренно не закрываем, чтобы
    // оператор успел прочитать текст. Но работать «сквозь» них нельзя: у
    // SweetAlert2 модальная подложка, живой человек кликнуть бы не смог, а
    // fireClick рассылает события напрямую и подложку обходит — то есть скрипт
    // действовал бы в заблокированном интерфейсе. Даём время закрыть окно
    // вручную, иначе останавливаем прогон.
    if (getOpenSwalPopup()) {
      console.warn(
        `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: на экране открыто окно сайта — жду, пока оно закроется...`
      );
      try {
        await waitForGone(() => getOpenSwalPopup(), CONFIG.blockingPopupTimeout);
      } catch (e) {
        if (e instanceof StopSignal) throw e;
        const popup = getOpenSwalPopup();
        const info = popup ? classifySwalPopup(popup) : null;
        const popupText = info ? (info.content || info.title || info.icon) : '';
        runAbortReason =
          `Тикет ${ticketId}: на экране висит незакрытое окно сайта` +
          (popupText ? ` («${popupText}»)` : '') +
          `. Прогон остановлен — прочитай и закрой это окно, затем запусти заново.`;
        state.stopRequested = true;
        console.error(`[BulkApproveBETA/${workflow.id}] ${runAbortReason}`);
        return { ticketId, status: 'failed', reason: 'blocking-popup' };
      }
    }

    // ЗАЩИТА ОТ ЗАЛИПШЕЙ МОДАЛКИ: если перед кликом Edit на экране всё ещё
    // висит модалка от предыдущего тикета, клик Edit НЕ даст чистую форму —
    // сайт переиспользует/смешивает состояние старой, и статус с Apply могут
    // примениться не к тому тикету (реальный инцидент: транзакция одного
    // тикета сохранилась в другой). Поэтому сначала пробуем закрыть остаток,
    // а если не вышло — останавливаем ВЕСЬ прогон: продолжать небезопасно.
    if (getOpenModal()) {
      console.warn(
        `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: перед открытием Edit висит модалка от предыдущего тикета — пробую закрыть...`
      );
      tryCancelModal();
      try {
        await waitForGone(() => getOpenModal(), 3000);
        console.log(`[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: залипшая модалка закрыта, продолжаю.`);
      } catch (e) {
        if (e instanceof StopSignal) throw e;
        runAbortReason =
          `Тикет ${ticketId}: на экране висит незакрытая модалка от предыдущего тикета, и закрыть её не удалось. ` +
          `Прогон остановлен, чтобы статус не применился не к тому тикету. ` +
          `Закрой модалку вручную, проверь последние failed-тикеты и запусти прогон заново.`;
        state.stopRequested = true;
        console.error(`[BulkApproveBETA/${workflow.id}] ${runAbortReason}`);
        return { ticketId, status: 'failed', reason: 'stale-modal-before-edit' };
      }
    }

    const editLink = getEditLinkFromRow(row);
    if (!editLink) {
      console.warn(`[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: не найдена кнопка Edit, пропускаю.`);
      return { ticketId, status: 'failed', reason: 'no-edit-link' };
    }

    fireClick(editLink);

    // Ждём появления модалки
    let modal;
    try {
      modal = await waitFor(() => getOpenModal());
    } catch (e) {
      if (e instanceof StopSignal) throw e;
      console.warn(`[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: модалка не появилась.`);
      return { ticketId, status: 'failed', reason: 'modal-not-shown' };
    }

    // ПРОВЕРКА ЛИЧНОСТИ ТИКЕТА — последний и главный рубеж.
    // Заголовок модалки выглядит как "Change ticket no.19983972". Сверяем его
    // с тикетом, который мы собирались открыть, ДО того как что-либо изменим.
    // Между чтением строки и кликом Edit таблица могла перерисоваться (Vue
    // переиспользует DOM-узлы), либо сайт мог показать старую модалку — тогда
    // статус и Apply ушли бы в чужой тикет. Именно так чужая транзакция
    // дважды попадала не в тот тикет.
    let modalTicketId;
    try {
      modalTicketId = await waitFor(() => getModalTicketId(modal));
    } catch (e) {
      if (e instanceof StopSignal) throw e;
      console.error(
        `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: не удалось прочитать номер тикета в заголовке модалки.`
      );
      const failResult = await failTicket(ticketId, workflow, {
        ticketId,
        status: 'failed',
        reason: 'modal-title-unreadable',
      });
      runAbortReason =
        `Тикет ${ticketId}: не удалось прочитать номер тикета в заголовке модалки, поэтому нельзя убедиться, ` +
        `что открыт нужный тикет. Прогон остановлен. Скорее всего, изменилась вёрстка модалки — нужно поправить скрипт.`;
      state.stopRequested = true;
      return failResult;
    }

    if (modalTicketId !== extractTicketNumber(ticketId)) {
      console.error(
        `[BulkApproveBETA/${workflow.id}] ОТКРЫЛСЯ НЕ ТОТ ТИКЕТ: ожидали ${ticketId}, в модалке ${modalTicketId}.`
      );
      const failResult = await failTicket(ticketId, workflow, {
        ticketId,
        status: 'failed',
        reason: 'modal-ticket-mismatch',
        modalTicketId,
      });
      runAbortReason =
        `ОТКРЫЛСЯ НЕ ТОТ ТИКЕТ: кликали Edit у тикета ${ticketId}, а в модалке оказался ${modalTicketId}. ` +
        `Ничего не меняли. Прогон остановлен — обнови страницу и запусти заново.`;
      state.stopRequested = true;
      return failResult;
    }

    await interruptibleSleep(CONFIG.stepDelay);

    // ------------------------------------------------------------------
    // ПОДСТАНОВКА TRANSACTION ID (только режим «по списку»).
    // Как и с суммой: делаем это ДО работы со Status и до Apply — личность
    // тикета уже подтверждена, а если подстановка сорвётся, статус останется
    // нетронутым и тикет не окажется обработан наполовину.
    // ------------------------------------------------------------------
    let transactionIdFilled = null;
    let transactionLoadNote = null;
    if (transactionIdToFill) {
      setProgress({ action: 'вписываю Transaction ID' });

      let txGroup;
      try {
        txGroup = await waitFor(() => findFieldGroup(modal, 'Transaction ID'));
      } catch (e) {
        if (e instanceof StopSignal) throw e;
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: в окне нет поля Transaction ID.`
        );
        return failTicket(ticketId, workflow, {
          ticketId,
          status: 'failed',
          reason: 'no-transaction-id-field',
        });
      }

      // Пока вписываем номер, окна сайта относятся именно к нему. Без этого
      // в отчёте у пойманного окна стояло «(нет данных)»: currentTransactionId
      // читается из колонки таблицы, а она у таких тикетов пустая — номер как
      // раз и вписываем.
      if (transactionIdToFill) currentTransactionId = transactionIdToFill;

      const txInput = txGroup.querySelector(
        'input.mx-input, input[type="text"]:not(.multiselect__input)'
      );
      if (!txInput) {
        // В Team Helper у чтения Transaction ID есть откат на нередактируемое
        // значение — значит, у части тикетов поля для ввода может не быть.
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: поле Transaction ID найдено, но внутри нет текстового input.`
        );
        return failTicket(ticketId, workflow, {
          ticketId,
          status: 'failed',
          reason: 'no-transaction-id-field',
        });
      }

      const existingTx = txInput.value.trim();
      const replacingTx =
        existingTx !== '' && existingTx !== transactionIdToFill && currentOverwriteTx;
      if (existingTx !== '' && existingTx !== transactionIdToFill && !replacingTx) {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: в окне уже стоит "${existingTx}", ` +
          `а в списке "${transactionIdToFill}" — ничего не меняю, статус не трогаю.`
        );
        return failTicket(ticketId, workflow, {
          ticketId,
          status: 'skipped',
          reason: 'transaction-id-mismatch',
          existingTransactionId: existingTx,
          wantedTransactionId: transactionIdToFill,
          detectedIn: 'окно',
        });
      }

      if (existingTx === transactionIdToFill) {
        // Номер уже на месте — скорее всего прошлый прогон вписал его, но
        // упал на статусе. Не переписываем, идём сразу к статусу.
        console.log(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: Transaction ID уже стоит правильный — ` +
          `не переписываю, меняю только статус.`
        );
      } else {
        // Отметку журнала снимаем ДО ввода: всё, что уйдёт после неё,
        // относится к нашей вставке, а не к тому, что висело раньше.
        if (replacingTx) {
          console.warn(
            `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: переписываю Transaction ID — ` +
            `было "${existingTx}", вписываю "${transactionIdToFill}" (галочка «Переписывать»).`
          );
          currentReplacedTransactionId = existingTx;
        }
        const mark = requestLogMark();
        const inputAt = Date.now();
        setInputValue(txInput, transactionIdToFill);
        txInput.blur();
        txInput.dispatchEvent(new FocusEvent('blur', { bubbles: true }));

        setProgress({ action: 'жду загрузку данных транзакции' });
        const loaded = await waitForTransactionDataLoaded(mark, inputAt);
        if (!loaded.ok) {
          console.warn(
            `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: ${describeReason(loaded.reason)} — статус не меняю.`
          );
          return failTicket(ticketId, workflow, {
            ticketId,
            status: 'failed',
            reason: loaded.reason,
            attemptedTransactionId: transactionIdToFill,
          });
        }
        if (loaded.secondWaveMissing) {
          transactionLoadNote = 'вторая волна запросов не пришла';
          console.warn(
            `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: ${transactionLoadNote} — ` +
            `данные транзакции могли не подтянуться, стоит глянуть глазами.`
          );
        }

        // Читаем обратно только ПОСЛЕ загрузки: сайт мог поправить значение.
        // Сравниваем строго — Transaction ID не число, нормализовать нельзя.
        const written = txInput.value.trim();
        if (written !== transactionIdToFill) {
          console.warn(
            `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: сайт не принял Transaction ID — ` +
            `вписывали "${transactionIdToFill}", в поле оказалось "${written}". Статус не меняю.`
          );
          return failTicket(ticketId, workflow, {
            ticketId,
            status: 'failed',
            reason: 'transaction-id-not-accepted',
            attemptedTransactionId: transactionIdToFill,
            actualTransactionId: written,
          });
        }
        console.log(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: в Transaction ID вписано "${transactionIdToFill}".`
        );

        // ПРОВЕРКА НА ДУБЛЬ ТРАНЗАКЦИИ.
        //
        // Первая волна запросов — это и есть проверка сайта «занята ли
        // транзакция другим обращением». Если занята, сайт показывает окно,
        // и дальше идти нельзя: у SweetAlert2 модальная подложка, живой
        // человек сквозь неё не кликнул бы, а fireClick рассылает события
        // напрямую и подложку обходит. Именно так на боевом прогоне тикет
        // закрылся с чужой транзакцией, пока вопрос сайта висел без ответа.
        //
        // Известное окно о дубле закрываем кнопкой Cancel и едем дальше:
        // тикет пропускается, разбирать его будет человек. Любое ДРУГОЕ окно
        // по-прежнему останавливает прогон — что делают его кнопки, мы не
        // знаем, а гадать там, где на другом конце чей-то вывод, нельзя.
        const blocking = getOpenSwalPopup();
        if (blocking) {
          const info = classifySwalPopup(blocking);
          const popupText = info.title || info.content || info.icon;
          const known = isDuplicateTransactionPopup(info);

          if (known) {
            const owner = extractOwnerTicketId(info);
            console.warn(
              `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: сайт говорит, что транзакция ` +
              `"${transactionIdToFill}" уже занята` + (owner ? ` обращением ${owner}` : '') +
              `. Статус НЕ меняю, Apply НЕ жму, окно закрываю кнопкой Cancel.`
            );
            if (info.cancelBtn) fireClick(info.cancelBtn);
            try {
              await waitForGone(() => getOpenSwalPopup(), CONFIG.blockingPopupTimeout);
            } catch (e) {
              if (e instanceof StopSignal) throw e;
              // Закрыть не вышло — работать сквозь окно нельзя, встаём
              runAbortReason =
                `Тикет ${ticketId}: окно «${popupText}» не закрылось по Cancel. Прогон остановлен — ` +
                `закрой его вручную и запусти заново.`;
              console.error(`[BulkApproveBETA/${workflow.id}] ${runAbortReason}`);
              const stuck = await failTicket(ticketId, workflow, {
                ticketId,
                status: 'skipped',
                reason: 'transaction-duplicate',
                attemptedTransactionId: transactionIdToFill,
                popupText,
                ownerTicketId: owner,
              });
              state.stopRequested = true;
              return stuck;
            }

            return failTicket(ticketId, workflow, {
              ticketId,
              status: 'skipped',
              reason: 'transaction-duplicate',
              attemptedTransactionId: transactionIdToFill,
              popupText,
              ownerTicketId: owner,
            });
          }

          runAbortReason =
            `Тикет ${ticketId}: после ввода Transaction ID "${transactionIdToFill}" сайт показал ` +
            `незнакомое окно «${popupText}». Статус НЕ менялся, Apply НЕ нажимался — тикет остался ` +
            `нетронутым. Прогон остановлен: прочитай окно, реши по этому тикету вручную и запусти заново.`;
          console.error(`[BulkApproveBETA/${workflow.id}] ${runAbortReason}`);
          // Сначала закрываем окно Edit, и только потом просим остановку:
          // waitForGone внутри failTicket бросает StopSignal, если флаг уже
          // поднят, и результат этого тикета не дошёл бы до отчёта.
          const result = await failTicket(ticketId, workflow, {
            ticketId,
            status: 'skipped',
            reason: 'unknown-popup',
            attemptedTransactionId: transactionIdToFill,
            popupText,
          });
          state.stopRequested = true;
          return result;
        }
      }

      transactionIdFilled = transactionIdToFill;
    }

    // ------------------------------------------------------------------
    // ПОДСТАНОВКА СУММЫ (только режим 239, только если Amount = 0).
    // Делаем это ДО работы со Status и до Apply: личность тикета уже
    // подтверждена, а если подстановка сорвётся — статус останется
    // нетронутым, и тикет не окажется обработан наполовину.
    // ------------------------------------------------------------------
    let amountFilled = null;
    if (amountToFill) {
      let amountGroup;
      try {
        amountGroup = await waitFor(() => findFieldGroup(modal, AMOUNT_RECEIPT_LABELS));
      } catch (e) {
        if (e instanceof StopSignal) throw e;
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: в окне нет поля Amount by receipt — вписать сумму некуда.`
        );
        return failTicket(ticketId, workflow, {
          ticketId,
          status: 'failed',
          reason: 'no-amount-receipt-field',
        });
      }

      // .multiselect__input исключаем: это поле поиска выпадающего списка,
      // а не текстовый ввод (та же логика, что и в Team Helper).
      const amountInput = amountGroup.querySelector(
        'input.mx-input, input[type="text"]:not(.multiselect__input)'
      );
      if (!amountInput) {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: поле Amount by receipt найдено, но внутри нет текстового input.`
        );
        return failTicket(ticketId, workflow, {
          ticketId,
          status: 'failed',
          reason: 'no-amount-receipt-field',
        });
      }

      // Если сумма там уже стоит — НЕ перезаписываем. Amount = 0 в списке при
      // заполненном Amount by receipt — это расхождение, которое должен
      // посмотреть человек, а не молча затереть скрипт.
      const existingAmount = amountInput.value.trim();
      if (existingAmount !== '') {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: Amount by receipt уже заполнен ("${existingAmount}"), ` +
          `хотя в списке Amount = 0. Ничего не меняю, статус не трогаю — нужна ручная проверка.`
        );
        return failTicket(ticketId, workflow, {
          ticketId,
          status: 'skipped',
          reason: 'amount-already-filled',
          existingAmount,
          transactionAmount: amountToFill,
        });
      }

      setInputValue(amountInput, amountToFill);
      // Маски и валидаторы у полей ввода часто срабатывают именно по blur, а не
      // по input: без него поле может выглядеть заполненным, а нормализоваться
      // (или сброситься) только в момент Apply.
      amountInput.blur();
      amountInput.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await interruptibleSleep(CONFIG.stepDelay);

      // Читаем значение обратно: поле могло опустеть или в нём могло оказаться
      // другое число. Сравниваем ЧИСЛЕННО — сайт вправе показать «1 500.00»
      // там, где мы записали «1500.00», это то же самое, а не отказ.
      //
      // ВАЖНО: это НЕ доказательство того, что сумма сохранится. Мы читаем тот
      // же input.value, который сами и записали, а на Apply уходит внутренняя
      // модель Vue. Настоящая проверка — verifyAmountSaved, уже после Apply.
      const written = amountInput.value.trim();
      if (!sameAmount(written, amountToFill)) {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: сайт не принял сумму — вписывали "${amountToFill}", ` +
          `в поле оказалось "${written}". Статус не меняю.`
        );
        return failTicket(ticketId, workflow, {
          ticketId,
          status: 'failed',
          reason: 'amount-not-accepted',
          attemptedAmount: amountToFill,
          actualAmount: written,
        });
      }

      amountFilled = amountToFill;
      console.log(`[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: в Amount by receipt вписано "${amountFilled}".`);
    }

    // ------------------------------------------------------------------
    // ДОПИСЫВАНИЕ INSIDE COMMENT (режим Sent for processing, с 0.29).
    // Как и остальные подстановки — до Status и Apply: сорвётся — тикет
    // останется нетронутым. Старый текст поля не стирается.
    // ------------------------------------------------------------------
    let commentWritten = null;
    if (workflow.appendComment) {
      if (!currentCommentText) {
        // Окно списка не даёт запустить режим без текста — сюда не попасть
        runAbortReason = 'Не задан текст для Inside comment. Прогон остановлен.';
        const result = await failTicket(ticketId, workflow, { ticketId, status: 'failed', reason: 'no-comment-field' });
        state.stopRequested = true;
        return result;
      }
      setProgress({ action: 'дописываю Inside comment' });
      let commentGroup;
      try {
        commentGroup = await waitFor(() => {
          const g = findFieldGroup(modal, 'Comment (internal)');
          return g && g.querySelector('textarea') ? g : null;
        });
      } catch (e) {
        if (e instanceof StopSignal) throw e;
        console.warn(`[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: в окне нет поля Comment (internal).`);
        return failTicket(ticketId, workflow, { ticketId, status: 'failed', reason: 'no-comment-field' });
      }
      const commentArea = commentGroup.querySelector('textarea');
      const before = commentArea.value;
      const wanted = appendToComment(before, currentCommentText);
      if (wanted !== before) {
        setInputValue(commentArea, wanted);
        commentArea.blur();
        commentArea.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
        await interruptibleSleep(CONFIG.stepDelay);
      }
      if (commentArea.value !== wanted) {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: сайт не принял комментарий — в поле ` +
          `"${commentArea.value}", а должно быть "${wanted}". Статус не меняю.`
        );
        return failTicket(ticketId, workflow, { ticketId, status: 'failed', reason: 'comment-not-accepted' });
      }
      commentWritten = { before, after: wanted, appended: wanted !== before.replace(/\s+$/, '') };
      console.log(
        `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: ` +
        (commentWritten.appended ? `Inside comment теперь "${wanted}".` : 'текст уже стоит в конце Inside comment — не дописываю.')
      );
    }

    checkStop();

    // Находим поле Status. Форма внутри модалки может рендериться с задержкой
    // (особенно когда сайт тормозит), поэтому ЖДЁМ её появления, а не
    // проверяем один раз: одиночная проверка давала ложный "no-status-field"
    // на ещё пустой модалке — при этом кнопки Cancel в ней тоже ещё не было,
    // закрыть её failTicket не мог, и с этой залипшей модалки начинался
    // каскад, приводивший к записи транзакции в чужой тикет.
    let statusGroup;
    try {
      statusGroup = await waitFor(() => findFieldGroup(modal, 'Status'));
    } catch (e) {
      if (e instanceof StopSignal) throw e;
      console.warn(`[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: не найдено поле Status (форма не отрендерилась за ${CONFIG.waitTimeout} мс).`);
      return failTicket(ticketId, workflow, { ticketId, status: 'failed', reason: 'no-status-field' });
    }

    const multiselectTags = statusGroup.querySelector('.multiselect__tags');
    const multiselectInput = statusGroup.querySelector('.multiselect__input');
    if (!multiselectTags) {
      console.warn(`[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: не найден .multiselect__tags внутри Status.`);
      return failTicket(ticketId, workflow, { ticketId, status: 'failed', reason: 'no-multiselect-tags' });
    }

    checkStop();

    // ВАЖНО: у vue-multiselect выпадающий список открывается по ФОКУСУ на
    // внутреннем <input>, а не по клику на обёртку .multiselect__tags.
    // Поэтому сначала кликаем (на всякий случай — для попадания в нужную область),
    // а затем явно переводим фокус на сам инпут.
    fireClick(multiselectTags);
    if (multiselectInput) {
      multiselectInput.focus();
      multiselectInput.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    }
    await interruptibleSleep(CONFIG.stepDelay);

    setProgress({ action: 'ставлю статус' });

    // Печатаем searchTerm workflow'а в поле поиска — так же, как это делает человек.
    // Это надёжнее, чем искать нужный текст в нераскрытом полном списке.
    if (multiselectInput) {
      setInputValue(multiselectInput, workflow.searchTerm);
    }

    let optionsList;
    try {
      // Сначала пробуем найти вариант в отфильтрованном (после ввода searchTerm) списке
      optionsList = await waitFor(() => {
        const wrapper = statusGroup.querySelector('.multiselect__content-wrapper');
        if (!wrapper) return null;
        let options = wrapper.querySelectorAll('.multiselect__option');
        if (options.length === 0) {
          options = wrapper.querySelectorAll('[id^="null-"]');
        }
        const matches = Array.from(options).filter((opt) => workflow.statusMatch(opt.textContent));
        return matches.length > 0 ? matches : null;
      }, 2500); // короче таймаут — если фильтрация не сработала, быстро уходим в fallback
    } catch (e) {
      if (e instanceof StopSignal) throw e;
      console.log(
        `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: фильтрация по "${workflow.searchTerm}" не дала результата, ищу в полном списке...`
      );
      // Fallback: очищаем поиск и ищем по всему нераскрытому списку опций
      if (multiselectInput) {
        setInputValue(multiselectInput, '');
        await interruptibleSleep(CONFIG.stepDelay);
      }
      try {
        optionsList = await waitFor(() => {
          const wrapper = statusGroup.querySelector('.multiselect__content-wrapper');
          if (!wrapper) return null;
          let options = wrapper.querySelectorAll('.multiselect__option');
          if (options.length === 0) {
            options = wrapper.querySelectorAll('[id^="null-"]');
          }
          const matches = Array.from(options).filter((opt) => workflow.statusMatch(opt.textContent));
          return matches.length > 0 ? matches : null;
        });
      } catch (e2) {
        if (e2 instanceof StopSignal) throw e2;
        // Режим «Статус по списку»: список раскрылся, а нужного статуса в нём
        // нет — у тикета другой тип, и такой статус ему не положен. Это не
        // сбой сайта, а законный пропуск: прогон не должен из-за него вставать.
        if (workflow.skipIfStatusMissing) {
          const wrapper = statusGroup.querySelector('.multiselect__content-wrapper');
          const offered = wrapper
            ? Array.from(wrapper.querySelectorAll('.multiselect__option, [id^="null-"]'))
                .map((o) => o.textContent.trim())
                .filter(Boolean)
            : [];
          if (offered.length > 0) {
            console.warn(
              `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: в окне Edit нет статуса ` +
              `"${workflow.targetStatusLabel}" — пропускаю, ничего не меняя.`
            );
            return failTicket(ticketId, workflow, {
              ticketId,
              status: 'skipped',
              reason: 'status-not-offered',
              externalStatus,
            });
          }
        }
        console.warn(`[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: список опций статуса не раскрылся или вариант не найден.`);
        console.log(`[BulkApproveBETA/${workflow.id}] Debug — HTML поля Status:`, statusGroup.outerHTML);
        return failTicket(ticketId, workflow, { ticketId, status: 'failed', reason: 'dropdown-not-opened-or-no-match' });
      }
    }

    checkStop();

    // Две цели (Bulk Response для BT M и SMP, с 0.34): берём ту, что одного
    // «семейства» с текущим статусом тикета — с «(M)» или без. Нет такой в
    // окне — ничего не трогаем: ставить SMP-тикету статус BT M (или наоборот)
    // нельзя, а защита сохранения такое и не пропустила бы.
    let targetOption = optionsList[0];
    let targetStatusId = null;
    if (workflow.targetStatuses) {
      const familyM = isMStatus(externalStatus);
      targetOption = optionsList.find((o) => isMStatus(o.textContent) === familyM) || null;
      const target = targetOption
        ? workflow.targetStatuses.find((t) => normStatusName(t.name) === normStatusName(targetOption.textContent))
        : null;
      if (!target) {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: в окне нет «Response to user» для ` +
          `${familyM ? 'BT M (с «(M)»)' : 'SMP (без «(M)»)'} — ничего не меняю.`
        );
        return failTicket(ticketId, workflow, {
          ticketId,
          status: 'skipped',
          reason: 'target-family-mismatch',
          externalStatus,
        });
      }
      targetStatusId = target.id;
    }

    fireClick(targetOption);
    await interruptibleSleep(CONFIG.stepDelay);

    checkStop();

    // Нажимаем Apply (первая кнопка в .filter.btn-block, класс btn-success)
    const applyBtn = modal.querySelector('.filter.btn-block .input-group:first-child .btn-success');
    if (!applyBtn) {
      console.warn(`[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: не найдена кнопка Apply.`);
      return failTicket(ticketId, workflow, { ticketId, status: 'failed', reason: 'no-apply-button' });
    }

    // Последняя проверка перед необратимым действием: не висит ли на экране
    // окно сайта. Подложка SweetAlert2 останавливает человека, но не
    // fireClick, поэтому «нажать Apply сквозь вопрос сайта» технически
    // возможно — и однажды уже случилось. Здесь это стоит одного запроса
    // к DOM, а цена пропуска — закрытый тикет с чужой транзакцией.
    const blockingBeforeApply = getOpenSwalPopup();
    if (blockingBeforeApply) {
      const info = classifySwalPopup(blockingBeforeApply);
      const popupText = info.title || info.content || info.icon;
      runAbortReason =
        `Тикет ${ticketId}: перед нажатием Apply на экране висит окно сайта «${popupText}». ` +
        `Apply НЕ нажимался. Прогон остановлен — разберись с этим тикетом вручную и запусти заново.`;
      console.error(`[BulkApproveBETA/${workflow.id}] ${runAbortReason}`);
      // Порядок важен — см. комментарий у проверки на дубль транзакции
      const result = await failTicket(ticketId, workflow, {
        ticketId,
        status: 'skipped',
        reason: 'popup-before-apply',
        popupText,
      });
      state.stopRequested = true;
      return result;
    }

    // Проверка запроса сохранения: в режиме «по списку» в тикет должен уйти
    // номер из списка — при любом пути (вписали, уже стоял, переписали)
    const expectedTx =
      workflow.fillTransactionIdFromList && currentListPairs
        ? currentListPairs.get(String(ticketId))
        : null;
    const guard = armSaveGuard(
      ticketId, workflow, expectedTx, commentWritten ? commentWritten.after : null, targetStatusId
    );
    try {
      setProgress({ action: 'жму Apply' });
      fireClick(applyBtn);

      // Ждём, пока модалка закроется (AJAX). Если по дороге появится swal2-окно —
      // отдельный наблюдатель (swalObserver) сам его залогирует и, если это
      // безопасно (нет кнопки отмены), закроет, не мешая этому ожиданию.
      // Защита сохранения, не пропустившая запрос, тоже прерывает ожидание:
      // окно в этом случае так и останется открытым.
      try {
        await waitFor(() => !getOpenModal() || guard.blocked, CONFIG.waitTimeout);
      } catch (e) {
        if (e instanceof StopSignal) throw e;
        const relatedPopups = capturedPopups.filter((p) => p.ticketId === ticketId);
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: модалка не закрылась после Apply — возможно, ошибка сохранения.` +
          (relatedPopups.length > 0 ? ' См. пойманные окна для этого тикета в отчёте.' : '')
        );
        return failTicket(ticketId, workflow, { ticketId, status: 'failed', reason: 'modal-not-closed' });
      }

      if (guard.blocked) {
        // Порядок как у других остановок: сначала закрыть окно, потом флаг
        runAbortReason = guard.blocked;
        const blockedResult = await failTicket(ticketId, workflow, {
          ticketId,
          status: 'failed',
          reason: 'save-blocked',
        });
        state.stopRequested = true;
        return blockedResult;
      }

      // Окно закрылось — ответ сервера обычно уже есть, но подождём немного
      if (guard.seen.length > 0 && !guard.response) {
        const end = Date.now() + CONFIG.saveResponseWait;
        while (!guard.response && Date.now() < end) await sleep(50);
      }
      if (guard.response && !guard.response.ok) {
        console.error(
          `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: сервер не принял сохранение — ` +
          `${guard.response.message || `код ${guard.response.status}`}.`
        );
        return {
          ticketId,
          status: 'failed',
          reason: 'save-rejected',
          saveMessage: guard.response.message || `код ${guard.response.status}`,
        };
      }
    } finally {
      disarmSaveGuard(guard);
    }

    console.log(
      `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: готово ✅` +
      (amountFilled ? ` (вписана сумма "${amountFilled}")` : '') +
      (transactionIdFilled ? ` (вписан Transaction ID "${transactionIdFilled}")` : '') +
      (currentReplacedTransactionId ? ` (вместо "${currentReplacedTransactionId}")` : '') +
      (commentWritten && commentWritten.appended ? ' (дописан Inside comment)' : '')
    );

    const success = { ticketId, status: 'success' };
    // Что сказал сервер на сохранение: подтвердил / запроса не видели
    success.serverSave = guard.response ? 'confirmed' : guard.seen.length > 0 ? 'no-answer' : 'not-seen';
    if (amountFilled) success.amountFilled = amountFilled;
    if (transactionIdFilled) success.transactionIdFilled = transactionIdFilled;
    if (transactionLoadNote) success.transactionLoadNote = transactionLoadNote;
    if (commentWritten) success.commentAppended = commentWritten.appended;
    return success;
  }

  // ------------------------------------------------------------------
  // Запуск по кнопке
  // ------------------------------------------------------------------
  async function runBulkApprove(workflow) {
    refreshColumnIndexMap();

    // Режимы со списком начинаются с вопроса. Для «по списку (225)» список
    // обязателен — без номеров транзакций делать нечего. Для обычного 225 он
    // необязателен: в окне есть «Запустить по экрану».
    currentListPairs = null;
    currentListState = null;
    currentListDuplicates = null;
    currentListDropped = null;
    currentOverwriteTx = false;
    currentCommentText = null;
    let autopilot = false;
    let askedInWindow = false;
    // Итог проверки списка на сайте из окна ввода (null — проверки не было)
    let listPrecheck = null;
    if (workflow.fillTransactionIdFromList || workflow.allowTicketIdList) {
      const entered = await showTicketListWindow(workflow);
      if (!entered) return; // отмена — молча выходим, ничего не трогая
      askedInWindow = true;
      currentListPairs = entered.pairs;
      currentListState = entered.state;
      currentListDropped = new Map(
        (entered.state ? entered.state.dropped : []).map((d) => [d.ticketId, d])
      );
      currentListDuplicates = new Map(
        (entered.state ? entered.state.duplicates : []).map((d) => [d.ticketId, d])
      );
      autopilot = entered.autopilot;
      currentOverwriteTx = !!entered.overwriteTx;
      // «Статус по списку»: рабочий режим складывается из выбора в окне
      if (workflow.customStatus) {
        if (!entered.custom || !entered.custom.target || statusIdsByName(entered.custom.target).length === 0) {
          alert('Не выбран статус, который выставить, — прогон не начат.');
          return;
        }
        workflow = buildCustomWorkflow(workflow, { ...entered.custom, comment: entered.commentText || '' });
        console.log(
          `[BulkApproveBETA/${workflow.id}] Статус "${workflow.targetStatusLabel}" ` +
          `(id ${workflow.saveStatusIds.join(' / ')}) из: ${workflow.requiredExternalStatuses.join(', ')}` +
          (workflow.appendComment ? `; комментарий «${entered.commentText}»` : '; без комментария')
        );
      }
      currentCommentText = workflow.appendComment ? entered.commentText || null : null;
      listPrecheck = autopilot ? entered.precheck || null : null;
      if (currentOverwriteTx) {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Включена галочка «Переписывать Transaction ID»: ` +
          `номер из списка заменит любой другой номер в тикете.`
        );
      }
    }

    if (workflow.fillAmountFromTransaction) {
      if (!(columnIndexMap && columnIndexMap['amount'])) {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Не найдена колонка Amount по названию — проверка на сумму 0 ` +
          `не будет работать в этом прогоне, тикеты с нулевой суммой обработаются как обычно.`
        );
      } else if (!getTransactionAmountColumnIndex()) {
        console.warn(
          `[BulkApproveBETA/${workflow.id}] Не найдена колонка Transaction Amount по названию — подставлять сумму ` +
          `будет неоткуда, тикеты с Amount = 0 в этом прогоне просто пропустятся, как раньше.`
        );
      }
    }

    // Колонка Transaction Status для такого режима обязательна: без неё
    // каждый тикет всё равно будет пропущен, так что честнее не начинать
    // прогон, а сказать, чего не хватает.
    // То же с типом тикета: без колонки Ticket type каждый тикет пропустится
    if (workflow.requiredTicketType && !getColumnIndex('ticket type')) {
      alert(
        'Не найдена колонка Ticket type — прогон не начат.\n\n' +
        `Режим «${workflow.buttonLabel}» берёт только тикеты типа "${workflow.requiredTicketType}", ` +
        'а сверить это без колонки нечем.\n\n' +
        'Включи колонку Ticket type в настройках таблицы и запусти снова.'
      );
      return;
    }
    if (workflow.appendComment && !currentCommentText) {
      alert('Не задан текст для Inside comment — прогон не начат.');
      return;
    }

    if (workflow.requiredTransactionStatus && !getTransactionStatusColumnIndex()) {
      alert(
        'Не найдена колонка Transaction Status — прогон не начат.\n\n' +
        `Режим «${workflow.buttonLabel}» берёт только тикеты, у которых транзакция в статусе ` +
        `"${workflow.requiredTransactionStatus}", а сверить это без колонки нечем.\n\n` +
        'Включи колонку Transaction Status в настройках таблицы и запусти снова.'
      );
      return;
    }

    // Что именно прогоняем.
    //
    // Автопилот: пачки набираются из списка, и что сейчас на экране —
    // неважно, эту выдачу он всё равно заменит своей.
    // Без автопилота: одна «пачка» — это то, что оператор уже вывел сам;
    // фильтр страницы скрипт не трогает.
    const listDone = new Set(currentListState ? currentListState.done : []);
    let chunks;
    // По итогам проверки списка: тикеты в чужом статусе пропускаются, не
    // открываясь, а те, которых сайт не нашёл, в пачки этого прогона не идут
    // (и остаются в списке на следующий — как «сайт не показал по фильтру»).
    const precheckWrongStatus = [];
    const precheckNotFound = [];
    const precheckDuplicates = [];

    if (autopilot) {
      const missing = autopilotMissingControls();
      if (missing.length > 0) {
        alert(
          'Автопилот включён, но на странице нет того, чем он работает:\n' +
          missing.map((m) => `  • ${m}`).join('\n') +
          '\n\nПрогон не начат. Разверни блок Quick filters и запусти снова, ' +
          'либо сними галочку «Автопилот» и выведи тикеты в поиск сам.'
        );
        return;
      }

      // В пачки не идут отложенные дубли (сайт на них уже ответил) и
      // выбывшие тикеты (их статус сменился, пока шла обработка списка)
      let remaining = [...currentListPairs.keys()].filter(
        (id) => !listDone.has(id) && !currentListDuplicates.has(id) && !currentListDropped.has(id)
      );
      if (remaining.length === 0) {
        const parked = [...currentListDuplicates.values()];
        if (parked.length === 0) {
          alert(
            `Из списка (${currentListPairs.size}) уже обработано всё` +
            (currentListDropped.size > 0
              ? ` (из них ${currentListDropped.size} выбыли — у них сменился External Status)`
              : '') +
            '. Если список нужно прогнать заново — нажми «Начать заново» в окне ввода.'
          );
          return;
        }
        // Прогонять нечего, но человеку всё ещё нужен список дублей — отдаём
        // его тем же окном отчёта, а не alert'ом, из которого не скопировать.
        showReportWindow(
          `Прогонять нечего.\n` +
          `Из списка (${currentListPairs.size}) обработано всё, кроме ${parked.length} ` +
          `тикетов, у которых транзакция занята другим обращением. Они отложены и ` +
          `повторно не прогоняются.\n\n` +
          `Если какие-то из них уже поправлены руками и их нужно прогнать снова — ` +
          `нажми «Начать заново» в окне ввода списка.`,
          [duplicateCopyBlock(parked)],
          { duplicates: parked }
        );
        window.__bulkApproveDuplicates = parked;
        return;
      }
      if (listPrecheck) {
        const wrong = new Map(listPrecheck.wrongStatus.map((w) => [w.ticketId, w]));
        const missing = new Set(listPrecheck.notFound);
        const taken = new Map((listPrecheck.duplicates || []).map((d) => [d.ticketId, d]));
        remaining = remaining.filter((id) => {
          if (wrong.has(id)) {
            precheckWrongStatus.push(wrong.get(id));
            return false;
          }
          if (taken.has(id)) {
            precheckDuplicates.push(taken.get(id));
            return false;
          }
          if (missing.has(id)) {
            precheckNotFound.push(id);
            return false;
          }
          return true;
        });
      }
      chunks = chunkArray(remaining, CONFIG.autopilotChunkSize);
    } else {
      const rows = getTicketRows();
      if (rows.length === 0) {
        alert('Не найдено ни одного тикета на странице.');
        return;
      }
      chunks = [null]; // null — «бери то, что уже на экране»
    }

    const queuedTotal = autopilot
      ? chunks.reduce((sum, c) => sum + c.length, 0)
      : getTicketRows().length;

    // Окно ввода списка уже показало всё то же самое и имеет свои кнопки
    // запуска — второй диалог подряд был бы лишним кликом на каждом прогоне.
    // У режимов без окна (239) confirm остаётся единственной проверкой.
    if (!askedInWindow) {
      const confirmed = confirm(
        `Найдено тикетов на экране: ${queuedTotal}.\n` +
        `Будут обработаны только те, у кого External Status — один из:\n` +
        workflow.requiredExternalStatuses.map((name) => `  • ${name}`).join('\n') + `\n` +
        (workflow.requiredTransactionStatus
          ? `и при этом Transaction Status = "${workflow.requiredTransactionStatus}".\n`
          : '') +
        `Остальные — пропущены.\n` +
        `У подходящих будет выставлен статус "${workflow.targetStatusLabel}" и нажат Apply.` +
        (workflow.fillAmountFromTransaction
          ? `\n\nВ тикетах с Amount = 0 сумма будет подставлена из колонки Transaction Amount\n` +
            `в поле "Amount by receipt". Если брать нечего или поле уже заполнено —\n` +
            `тикет пропускается и попадает в список для ручной проверки.`
          : '') +
        `\n\nПродолжить?`
      );
      if (!confirmed) return;
    }

    capturedPopups.length = 0; // отчёт по попапам — только за этот прогон
    runAbortReason = null;

    state.isRunning = true;
    state.stopRequested = false;
    updateButtonsUI();
    startKeepalive(workflow);

    // Все тикеты, которые прогон собирался посмотреть — накапливаются по
    // пачкам. По ним в конце считается, до кого прогон не дошёл.
    const plannedTicketIds = [];

    // Тикеты, которые мы РЕАЛЬНО запросили у сайта — то есть из пачек,
    // которые успели примениться. Считать «сайт не показал» по всему списку
    // нельзя: туда попали бы и закрытые в прошлые прогоны, и те, до чьей
    // пачки прогон не дошёл, — и цифра говорила бы о сайте то, чего он не
    // делал. Ровно так один отчёт и заявил «не показал 710» после одной
    // применённой пачки на сотню.
    const requestedTicketIds = [];

    // Сквозной счётчик по списку: сколько из него закрыто за все прогоны,
    // включая текущий. Обновляется по ходу, чтобы панель показывала живое
    // число, а не то, что было на старте.
    const listClosedIds = new Set(listDone);

    const listLineNow = () =>
      currentListPairs ? `из списка: ${listClosedIds.size} из ${currentListPairs.size}` : '';

    setProgress({
      visible: true,
      title: workflow.buttonLabel,
      index: 0,
      total: 0,
      ticketId: '',
      ok: 0,
      skipped: 0,
      failed: 0,
      action: 'начинаю',
      listLine: listLineNow(),
      chunkLine: autopilot ? `Пачка 0 из ${chunks.length}` : '',
    });

    const results = [];
    let stoppedEarly = false;

    // ------------------------------------------------------------------
    // ПАМЯТЬ СПИСКА ПО ХОДУ ПРОГОНА.
    //
    // Раньше память писалась один раз, в конце. Если вкладка зависала или
    // перезагружалась, отчёта не было — и сделанное за этот прогон терялось.
    // Теперь снимок пишется после каждого тикета, а итоговый отчёт строится
    // по последнему результату КАЖДОГО тикета списка за все прогоны: человеку
    // нужен итог по списку, который он принёс, а не по последнему запуску.
    // ------------------------------------------------------------------
    const listRunNo = currentListState ? (currentListState.runs || 0) + 1 : 0;
    const listResultsAtStart = new Map();
    if (currentListPairs && currentListState) {
      Object.entries(currentListState.results || {}).forEach(([id, r]) => {
        if (r && currentListPairs.has(id)) listResultsAtStart.set(id, { ...r, ticketId: id });
      });
      // Память из версий до 0.13 результатов не хранила — восстанавливаем
      // их из того, что она хранила, иначе итог занизил бы закрытые.
      listDone.forEach((id) => {
        if (currentListPairs.has(id) && !listResultsAtStart.has(id)) {
          listResultsAtStart.set(id, { ticketId: id, status: 'success', restored: true });
        }
      });
      (currentListDuplicates || new Map()).forEach((dup, id) => {
        if (currentListPairs.has(id) && !listResultsAtStart.has(id)) {
          listResultsAtStart.set(id, {
            ticketId: id,
            status: 'skipped',
            reason: 'transaction-duplicate',
            attemptedTransactionId: dup.transactionId,
            ownerTicketId: dup.ownerTicketId || null,
            restored: true,
          });
        }
      });
      (currentListDropped || new Map()).forEach((drop, id) => {
        if (currentListPairs.has(id) && !listResultsAtStart.has(id)) {
          listResultsAtStart.set(id, {
            ticketId: id,
            status: 'skipped',
            reason: 'wrong-external-status',
            externalStatus: drop.externalStatus || '',
            restored: true,
          });
        }
      });
    }

    // Собирает всё, что известно о списке сейчас (прошлые прогоны + этот),
    // и сразу сохраняет. null — прогон не по списку.
    const listSnapshot = () => {
      if (!(currentListPairs && currentListState)) return null;

      // Последний результат по тикету. Два исключения: закрытый тикет не
      // откатывается ничем (без автопилота он может снова попасть на экран и
      // получить «не тот статус» — он ведь уже закрыт нами), а дубль, которого
      // этот прогон просто не стал открывать, остаётся дублем с текстом окна.
      const merged = new Map(listResultsAtStart);
      results.forEach((r) => {
        if (!r || !currentListPairs.has(r.ticketId)) return;
        const prev = merged.get(r.ticketId);
        if (prev && isListTicketClosed(prev)) return;
        if (prev && prev.reason === 'transaction-duplicate' && r.reason === 'transaction-duplicate-known') return;
        merged.set(r.ticketId, r);
      });

      const done = listClosedIds;
      const attention = new Map(
        currentListState.needsAttention.map((a) => [String(a.ticketId), a])
      );
      results.forEach((r) => {
        // Строки со страницы, которых нет в списке, нас не касаются
        if (!r || !currentListPairs.has(r.ticketId)) return;
        if (isListTicketClosed(r)) {
          attention.delete(r.ticketId);
          return;
        }
        attention.set(r.ticketId, {
          ticketId: r.ticketId,
          reason:
            r.txVerified === 'not-saved'
              ? `Transaction ID не сохранился (${r.txVerifyNote || 'в тикете его нет'})`
              : describeReason(r.reason),
        });
      });

      // Дубли копятся: старые из памяти плюс новые этого прогона. Новый
      // перекрывает старый — у него свежий текст окна.
      const allDuplicates = new Map(
        [...(currentListDuplicates || new Map()).values()].map((d) => [
          d.ticketId,
          { ...d, fromThisRun: false },
        ])
      );
      results
        .filter((r) => r && r.status === 'skipped' && r.reason === 'transaction-duplicate')
        .forEach((r) => allDuplicates.set(r.ticketId, duplicateRecord(r, true)));

      // Выбывшие: старые из памяти плюс те, у кого статус оказался чужим в
      // этом прогоне. Закрытый из выбывших уходит — это возможно без
      // автопилота, когда тикет вернулся в нужный статус и оператор сам
      // вывел его на экран.
      const allDropped = new Map(
        [...(currentListDropped || new Map()).values()].map((d) => [d.ticketId, d])
      );
      let droppedNew = 0;
      results.forEach((r) => {
        // Чужой тип тикета (режим Sent for processing) сам не поменяется —
        // такой тикет выбывает так же, как тикет в чужом статусе
        if (!r || r.status !== 'skipped') return;
        if (r.reason !== 'wrong-external-status' && r.reason !== 'wrong-ticket-type') return;
        if (!currentListPairs.has(r.ticketId) || done.has(r.ticketId)) return;
        if (!allDropped.has(r.ticketId)) droppedNew++;
        allDropped.set(r.ticketId, {
          ticketId: r.ticketId,
          externalStatus:
            r.reason === 'wrong-ticket-type' ? `тип тикета ${r.ticketType || '(пусто)'}` : r.externalStatus || '',
          at: Date.now(),
        });
      });
      done.forEach((id) => allDropped.delete(id));
      // Выбывший тикет больше не интересен — и как дубль тоже
      allDropped.forEach((_, id) => allDuplicates.delete(id));

      // У дублей свой блок и свой раздел — в «прогнать заново» им не место:
      // прогонять их заново как раз не надо. Выбывшим тоже: они больше не наши.
      allDuplicates.forEach((_, id) => attention.delete(id));
      allDropped.forEach((_, id) => attention.delete(id));

      // Сайт не показал по фильтру — за все прогоны: запрашивали, а тикет так
      // и не появился. Как только у тикета есть хоть какой-то результат или
      // он показался на экране, он отсюда уходит.
      const notShown = new Set(currentListState.notShown || []);
      const shownNow = new Set(plannedTicketIds);
      if (autopilot) {
        requestedTicketIds.forEach((id) => {
          if (!shownNow.has(id)) notShown.add(id);
        });
      }
      shownNow.forEach((id) => notShown.delete(id));
      merged.forEach((_, id) => notShown.delete(id));

      const remaining = [...currentListPairs.keys()].filter(
        (id) => !done.has(id) && !allDuplicates.has(id) && !allDropped.has(id)
      );
      const duplicates = [...allDuplicates.values()];
      const dropped = [...allDropped.values()];
      const needsAttention = [...attention.values()];

      writeListStorage(listStorageKey(workflow), {
        savedAt: Date.now(),
        text: currentListState.text,
        done: [...done],
        needsAttention,
        duplicates: duplicates.map(({ fromThisRun, ...d }) => d),
        dropped,
        results: Object.fromEntries(merged),
        notShown: [...notShown],
        runs: listRunNo,
        customKey: currentListState.customKey || '',
      });

      return { merged, done, needsAttention, duplicates, dropped, droppedNew, remaining, notShown };
    };

    // Итог проверки списка — в результаты, как если бы прогон дошёл до этих
    // тикетов сам: те же причины, те же разделы отчёта и та же память.
    if (precheckWrongStatus.length > 0 || precheckNotFound.length > 0 || precheckDuplicates.length > 0) {
      // Дубль из проверки — та же запись, что дало бы окно сайта в окне Edit,
      // только без открытого окна: в блок дублей, в Excel и в память списка
      precheckDuplicates.forEach((d) =>
        results.push({
          ticketId: d.ticketId,
          status: 'skipped',
          reason: 'transaction-duplicate',
          attemptedTransactionId: d.transactionId,
          ownerTicketId: d.ownerTicketId,
          popupText: `проверка до прогона: транзакция уже у обращения ${d.ownerTicketId}`,
          fromPrecheck: true,
        })
      );
      precheckWrongStatus.forEach((w) =>
        results.push({
          ticketId: w.ticketId,
          status: 'skipped',
          reason: 'wrong-external-status',
          externalStatus: w.externalStatus,
          fromPrecheck: true,
        })
      );
      requestedTicketIds.push(...precheckNotFound);
      listSnapshot();
      console.log(
        `[BulkApproveBETA/${workflow.id}] По проверке списка: пропущено без открытия ` +
        `${precheckWrongStatus.length} (другой статус) и ${precheckDuplicates.length} (дубли), ` +
        `сайт не нашёл ${precheckNotFound.length}.`
      );
    }

    let consecutiveFailures = 0;
    // Отдельный счётчик: тикет обработался успешно, но сумма не сохранилась.
    // Это не «ошибка тикета», поэтому в consecutiveFailures не попадает.
    let consecutiveUnsavedAmounts = 0;

    // Серия ошибок подряд означает, что сайт лёг (например, отвечает 529) или
    // изменилась вёрстка. Гнать в таком состоянии оставшуюся сотню тикетов
    // бессмысленно и вредно для сервера. Возвращает true, если надо остановиться.
    const registerFailure = (reason) => {
      consecutiveFailures++;
      if (consecutiveFailures < CONFIG.maxConsecutiveFailures) return false;
      runAbortReason =
        `Подряд ${consecutiveFailures} тикетов завершились ошибкой (последняя причина: ${describeReason(reason)}). ` +
        `Похоже, сайт недоступен или изменилась вёрстка. Прогон остановлен, чтобы не гонять впустую ` +
        `оставшиеся тикеты. Проверь страницу и запусти заново.`;
      console.error(`[BulkApproveBETA/${workflow.id}] ${runAbortReason}`);
      return true;
    };

    // Пустая выдача сама по себе законна: в пачке может не оказаться ни
    // одного живого тикета. Но три пустых пачки подряд — это триста тикетов,
    // которых сайт не показал, и это уже не совпадение.
    let consecutiveEmptyChunks = 0;
    let emptyChunks = 0;
    let chunksDone = 0;

    for (let chunkNo = 0; chunkNo < chunks.length; chunkNo++) {
      if (state.stopRequested) {
        stoppedEarly = true;
        break;
      }
      if (sessionExpiredReason) {
        runAbortReason = sessionExpiredReason;
        stoppedEarly = true;
        break;
      }

      if (autopilot) {
        const chunk = chunks[chunkNo];
        setProgress({
          chunkLine: `Пачка ${chunkNo + 1} из ${chunks.length}`,
          index: 0,
          total: chunk.length,
          ticketId: '',
          action: `подставляю ${chunk.length} тикетов в фильтр`,
        });

        let applied;
        try {
          applied = await applyTicketIdFilter(chunk, workflow);
        } catch (e) {
          if (e instanceof StopSignal) {
            stoppedEarly = true;
            break;
          }
          throw e;
        }

        if (!applied.ok) {
          runAbortReason =
            `Пачка ${chunkNo + 1} из ${chunks.length}: ` +
            `${describeAutopilotFailure(applied.reason, applied.detail)}. ` +
            `Прогон остановлен — обработанное до этого момента сохранено, ` +
            `оставшиеся тикеты можно забрать из блока для копирования ниже.`;
          console.error(`[BulkApproveBETA/${workflow.id}] ${runAbortReason}`);
          stoppedEarly = true;
          break;
        }

        chunksDone++;
        requestedTicketIds.push(...chunk);

        if (applied.ticketIds.length === 0) {
          emptyChunks++;
          consecutiveEmptyChunks++;
          if (consecutiveEmptyChunks >= CONFIG.autopilotMaxEmptyChunks) {
            runAbortReason =
              `Подряд ${consecutiveEmptyChunks} пачек по ${CONFIG.autopilotChunkSize} тикетов ` +
              `сайт вернул пустыми. Похоже, фильтр не отбирает тикеты так, как мы рассчитываем ` +
              `(например, на странице стоит ещё один фильтр, под который они не подходят). ` +
              `Прогон остановлен, чтобы не листать остаток списка впустую.`;
            console.error(`[BulkApproveBETA/${workflow.id}] ${runAbortReason}`);
            stoppedEarly = true;
            break;
          }
          continue;
        }
        consecutiveEmptyChunks = 0;
      } else {
        chunksDone++;
      }

      // Состав страницы фиксируем по номерам, а не по позициям строк: таблица
      // перерисовывается прямо во время прогона, и обращение по индексу молча
      // подсовывало бы не тот тикет либо навсегда пропускало один из них.
      const pageTicketIds = getTicketRows().map((r) => getTicketIdFromRow(r));
      plannedTicketIds.push(...pageTicketIds);
      listSnapshot();
      const total = pageTicketIds.length;
      setProgress({ total, action: '' });

      for (let i = 0; i < total; i++) {
        if (state.stopRequested) {
          stoppedEarly = true;
          break;
        }
        if (sessionExpiredReason) {
          runAbortReason = sessionExpiredReason;
          stoppedEarly = true;
          break;
        }

        const ticketId = pageTicketIds[i];
        setProgress({ index: i + 1, ticketId, action: 'открываю Edit' });

        // Пустая таблица — это НЕ «тикеты кончились», а её перезагрузка. Раньше
        // скрипт в этот момент молча пролистывал весь остаток списка и рапортовал
        // «Готово», хотя не посмотрел почти ни одного тикета.
        if (getTicketRows().length === 0) {
          console.warn(
            `[BulkApproveBETA/${workflow.id}] Таблица пуста (идёт перезагрузка?) — жду, пока она вернётся...`
          );
          try {
            await waitFor(() => getTicketRows().length > 0, CONFIG.tableReloadTimeout);
          } catch (e) {
            if (e instanceof StopSignal) {
              stoppedEarly = true;
              break;
            }
            runAbortReason =
              `Таблица тикетов пропала со страницы и не вернулась за ${CONFIG.tableReloadTimeout / 1000} с. ` +
              `Прогон остановлен: продолжать вслепую нельзя. Обнови страницу и запусти заново.`;
            console.error(`[BulkApproveBETA/${workflow.id}] ${runAbortReason}`);
            stoppedEarly = true;
            break;
          }
        }

        const row = findRowByTicketId(ticketId);
        if (!row) {
          console.warn(
            `[BulkApproveBETA/${workflow.id}] (${i + 1}/${total}) Тикет ${ticketId}: строки больше нет в таблице — НЕ обработан.`
          );
          results.push({ ticketId, status: 'failed', reason: 'row-disappeared' });
          listSnapshot();
          if (registerFailure('row-disappeared')) {
            stoppedEarly = true;
            break;
          }
          continue;
        }

        let result;
        try {
          result = await processTicket(row, i, total, workflow);
          results.push(result);
        } catch (e) {
          if (e instanceof StopSignal) {
            console.log(`[BulkApproveBETA/${workflow.id}] Получен сигнал СТОП — прерываю выполнение.`);
            tryCancelModal();
            stoppedEarly = true;
            break;
          }
          console.error(`[BulkApproveBETA/${workflow.id}] Необработанная ошибка на тикете ${ticketId}:`, e);
          result = { ticketId, status: 'failed', reason: 'exception' };
          results.push(result);
        }

        if (result) {
          setProgress({
            ok: results.filter((r) => r.status === 'success').length,
            skipped: results.filter((r) => r.status === 'skipped').length,
            failed: results.filter((r) => r.status === 'failed').length,
            action: '',
          });
        }

        // Сумму вписали — убеждаемся, что она сохранилась. Делаем это здесь, а
        // не внутри processTicket: цикл уже умеет ждать перезагрузку таблицы и
        // заново находить строку по номеру тикета.
        if (CONFIG.verifyAmountSaved && result.status === 'success' && result.amountFilled) {
          try {
            const check = await verifyAmountSaved(ticketId, result.amountFilled, workflow);
            // result лежит в results по ссылке — отчёт увидит эти поля
            result.amountVerified = check.verdict;
            result.storedAmount = check.stored;
            result.verifyNote = check.note;

            if (check.verdict === 'saved') {
              consecutiveUnsavedAmounts = 0;
              console.log(
                `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: сумма "${result.amountFilled}" сохранилась ` +
                `(${check.note}).`
              );
            } else if (check.verdict === 'not-saved') {
              console.error(
                `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: СУММА НЕ СОХРАНИЛАСЬ — вписывали ` +
                `"${result.amountFilled}", ${check.note}. Статус при этом уже изменён.`
              );
              consecutiveUnsavedAmounts++;
              // Если виноват формат или вёрстка, не сохранится у всех подряд —
              // гнать дальше и трогать деньги впустую вредно.
              if (consecutiveUnsavedAmounts >= CONFIG.maxConsecutiveFailures) {
                runAbortReason =
                  `Подряд у ${consecutiveUnsavedAmounts} тикетов сумма не сохранилась, хотя статус менялся. ` +
                  `Похоже, сайт перестал принимать сумму в том виде, в каком её вписывает скрипт. ` +
                  `Прогон остановлен. Перечисленные ниже тикеты нужно поправить вручную.`;
                console.error(`[BulkApproveBETA/${workflow.id}] ${runAbortReason}`);
                stoppedEarly = true;
                break;
              }
            } else {
              console.warn(
                `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: не удалось проверить сумму — ${check.note}.`
              );
            }
          } catch (e) {
            if (e instanceof StopSignal) {
              stoppedEarly = true;
              break;
            }
            console.error(`[BulkApproveBETA/${workflow.id}] Ошибка при проверке суммы у тикета ${ticketId}:`, e);
            result.amountVerified = 'unverified';
            result.verifyNote = 'проверка завершилась ошибкой скрипта';
          }
        }

        // То же самое для номера транзакции. Причина ровно та же, что была у
        // сумм в 2.7: статус может сохраниться, а значение — нет, и без
        // проверки после Apply этого никто не заметит.
        if (CONFIG.verifyAmountSaved && result.status === 'success' && result.transactionIdFilled) {
          setProgress({ action: 'проверяю, сохранился ли Transaction ID' });
          try {
            const check = await verifyTransactionIdSaved(ticketId, result.transactionIdFilled, workflow);
            result.txVerified = check.verdict;
            result.storedTransactionId = check.stored;
            result.txVerifyNote = check.note;

            if (check.verdict === 'saved') {
              consecutiveUnsavedAmounts = 0;
              console.log(
                `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: Transaction ID ` +
                `"${result.transactionIdFilled}" сохранился (${check.note}).`
              );
            } else if (check.verdict === 'not-saved') {
              console.error(
                `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: TRANSACTION ID НЕ СОХРАНИЛСЯ — ` +
                `вписывали "${result.transactionIdFilled}", ${check.note}. Статус при этом уже изменён.`
              );
              consecutiveUnsavedAmounts++;
              if (consecutiveUnsavedAmounts >= CONFIG.maxConsecutiveFailures) {
                runAbortReason =
                  `Подряд у ${consecutiveUnsavedAmounts} тикетов не сохранился Transaction ID, хотя статус менялся. ` +
                  `Похоже, сайт перестал принимать номер в том виде, в каком его вписывает скрипт. ` +
                  `Прогон остановлен. Перечисленные ниже тикеты нужно поправить вручную.`;
                console.error(`[BulkApproveBETA/${workflow.id}] ${runAbortReason}`);
                stoppedEarly = true;
                break;
              }
            } else {
              console.warn(
                `[BulkApproveBETA/${workflow.id}] Тикет ${ticketId}: не удалось проверить Transaction ID — ${check.note}.`
              );
            }
          } catch (e) {
            if (e instanceof StopSignal) {
              stoppedEarly = true;
              break;
            }
            console.error(
              `[BulkApproveBETA/${workflow.id}] Ошибка при проверке Transaction ID у тикета ${ticketId}:`, e
            );
            result.txVerified = 'unverified';
            result.txVerifyNote = 'проверка завершилась ошибкой скрипта';
          }
        }

        if (result.status === 'failed') {
          if (registerFailure(result.reason)) {
            stoppedEarly = true;
            break;
          }
        } else if (result.status === 'success') {
          consecutiveFailures = 0;
        }

        // Прогон мог остановить сам себя изнутри (не тот тикет в модалке,
        // залипшая модалка, чужое окно на экране)
        if (state.stopRequested) {
          stoppedEarly = true;
          break;
        }

        // Живой счётчик по списку. Предикат один на счётчик и на отчёт —
        // иначе панель и итог однажды разойдутся, и верить будет нечему.
        if (currentListPairs && currentListPairs.has(result.ticketId)) {
          if (isListTicketClosed(result)) listClosedIds.add(result.ticketId);
          setProgress({ listLine: listLineNow() });
        }
        listSnapshot();

        const wasSkipped = result.status === 'skipped';

        if (i < total - 1 && !wasSkipped) {
          try {
            await interruptibleSleep(CONFIG.betweenTicketsDelay);
          } catch (e) {
            if (e instanceof StopSignal) {
              stoppedEarly = true;
              break;
            }
          }
        }
      }

      // Прогон мог остановиться внутри пачки — тогда остальные пачки не трогаем
      if (stoppedEarly) break;

      if (autopilot && chunkNo < chunks.length - 1) {
        setProgress({ action: 'перехожу к следующей пачке' });
        try {
          await interruptibleSleep(CONFIG.autopilotBetweenChunksDelay);
        } catch (e) {
          if (e instanceof StopSignal) {
            stoppedEarly = true;
            break;
          }
        }
      }
    }

    // Сессия кончилась на последнем тикете — прогон дошёл до конца, но
    // человеку всё равно надо войти заново, и отчёт должен об этом сказать
    if (sessionExpiredReason && !stoppedEarly) {
      runAbortReason = sessionExpiredReason;
      stoppedEarly = true;
    }

    state.isRunning = false;
    state.stopRequested = false;
    stopKeepalive();
    updateButtonsUI();
    hideProgress();

    // Последний снимок памяти. В режиме по списку отчёт считается по нему —
    // по каждому тикету списка за все прогоны. Строки со страницы, которых в
    // списке нет (без автопилота), относятся только к этому прогону.
    const listSnap = listSnapshot();
    const reportResults = listSnap
      ? [...listSnap.merged.values(), ...results.filter((r) => !currentListPairs.has(r.ticketId))]
      : results;

    const successResults = reportResults.filter((r) => r.status === 'success');
    const successCount = successResults.length;
    // Сколько из обработанных тикетов пролежали больше суток. Считаем по
    // успешным: «обработано» — это то, что прогон реально закрыл. Возраст у
    // каждого тикета зафиксирован в момент его обработки (см. processTicket).
    const hasProcessingDateColumn = !!getProcessingDateColumnIndex();
    const agedResults = successResults.filter((r) => typeof r.ageHours === 'number');
    const staleResults = agedResults.filter((r) => r.ageHours >= CONFIG.staleAfterHours);
    const freshCount = agedResults.length - staleResults.length;
    // Дата в ячейке есть, но прочитать её не вышло — таких видно отдельно,
    // иначе смена формата колонки тихо испортила бы статистику.
    // Закрытые до 0.13 восстановлены из старой памяти — возраста у них нет
    // не потому, что дата не читается, а потому, что его тогда не хранили.
    const restoredSuccessCount = successResults.filter((r) => r.restored).length;
    const noAgeCount = successResults.length - agedResults.length - restoredSuccessCount;
    const wrongStatusSkips = reportResults.filter((r) => r.status === 'skipped' && r.reason === 'wrong-external-status');
    // Транзакция не отклонена — законная и самая частая причина пропуска в
    // широком пуле статусов. Показываем не список тикетов (он был бы во всю
    // страницу), а сводку по значениям колонки: по ней сразу видно, читается
    // ли Transaction Status вообще, или скрипт просто не нашёл ни одного
    // «rejected» и молча ничего не сделал.
    const notRejectedSkips = reportResults.filter(
      (r) => r.status === 'skipped' && r.reason === 'transaction-not-rejected'
    );
    const noTxStatusSkips = reportResults.filter(
      (r) => r.status === 'skipped' && r.reason === 'no-transaction-status-column'
    );
    // Режим «по списку»
    const notInListSkips = reportResults.filter((r) => r.status === 'skipped' && r.reason === 'not-in-list');
    // Сайт сказал, что транзакция уже занята. Самый дорогой исход прогона:
    // именно здесь чужая транзакция однажды уехала не в тот тикет.
    const knownDuplicateSkips = reportResults.filter(
      (r) => r.status === 'skipped' && r.reason === 'transaction-duplicate-known'
    );
    const duplicateSkips = reportResults.filter(
      (r) => r.status === 'skipped' && r.reason === 'transaction-duplicate'
    );
    const txMismatchSkips = reportResults.filter(
      (r) => r.status === 'skipped' && r.reason === 'transaction-id-mismatch'
    );
    const txFilledResults = reportResults.filter((r) => r.status === 'success' && r.transactionIdFilled);
    // Галочка «Переписывать Transaction ID»: где старый номер заменили и
    // тикет закрыли, и где замена началась, но тикет скрипт так и не закрыл.
    // Дубли сюда не входят: у них свой блок, и там же сказано, какой номер
    // остался в тикете — дважды одно и то же читать незачем.
    const txReplaced = reportResults.filter((r) => r.status === 'success' && r.replacedTransactionId);
    const txReplaceUnfinished = reportResults.filter(
      (r) => r.status !== 'success' && r.replacedTransactionId && r.reason !== 'transaction-duplicate'
    );
    const txNotSaved = txFilledResults.filter((r) => r.txVerified === 'not-saved');
    const txUnverified = txFilledResults.filter((r) => r.txVerified === 'unverified');
    const txConfirmed = txFilledResults.filter(
      (r) => r.txVerified !== 'not-saved' && r.txVerified !== 'unverified'
    );

    const zeroAmountSkips = reportResults.filter((r) => r.status === 'skipped' && r.reason === 'zero-amount');
    const alreadyFilledSkips = reportResults.filter((r) => r.status === 'skipped' && r.reason === 'amount-already-filled');
    // Тикеты, где скрипт ИЗМЕНИЛ денежное поле. Такое обязано быть в отчёте
    // явно, а не только в консоли: по этому списку сверяют, что сайт принял
    // сумму именно в том виде, в каком её вписали.
    const amountFilledResults = reportResults.filter((r) => r.status === 'success' && r.amountFilled);
    // Статус изменился, а сумма не сохранилась — самое опасное, что может
    // случиться в этом прогоне: тикет выглядит обработанным, но денег в нём нет.
    const amountNotSaved = amountFilledResults.filter((r) => r.amountVerified === 'not-saved');
    const amountUnverified = amountFilledResults.filter((r) => r.amountVerified === 'unverified');
    const amountConfirmed = amountFilledResults.filter((r) => r.amountVerified !== 'not-saved' && r.amountVerified !== 'unverified');
    const formatUnclearSkips = reportResults.filter((r) => r.status === 'skipped' && r.reason === 'amount-format-unclear');
    const failed = reportResults.filter((r) => r.status === 'failed');
    const popupCount = capturedPopups.length;

    // Тикеты, до которых прогон вообще не дошёл (остановился раньше).
    // Без этого отчёт мог показать бодрое «Готово», умолчав, что почти весь
    // список остался нетронутым.
    const seenIds = new Set(results.map((r) => r.ticketId));
    const notReachedIds = plannedTicketIds.filter((id) => !seenIds.has(id));

    // Память по списку: что закрыто и что требует рук. Копится между
    // прогонами — список гоняют пачками по сотне тикетов, и человеку нужен
    // сквозной счёт, а не «за этот прогон».
    let listRemaining = [];
    let listNeedsAttention = [];
    let listNotOnPage = 0;
    let listDoneTotal = 0;
    // Все дубли списка — из прошлых прогонов и из этого. Без списка (режимы
    // без памяти) — только этого прогона.
    let listDuplicatesAll = results
      .filter((r) => r.status === 'skipped' && r.reason === 'transaction-duplicate')
      .map((r) => duplicateRecord(r, true));
    let listDroppedAll = [];
    let listDroppedNew = 0;
    if (listSnap) {
      listRemaining = listSnap.remaining;
      listNeedsAttention = listSnap.needsAttention;
      listDoneTotal = listSnap.done.size;
      listDuplicatesAll = listSnap.duplicates;
      listDroppedAll = listSnap.dropped;
      listDroppedNew = listSnap.droppedNew;
      // С автопилотом — за все прогоны (запрошено, но так и не показано).
      // Без автопилота запроса не было: сравниваем список с экраном этого прогона.
      if (autopilot) {
        listNotOnPage = listSnap.notShown.size;
      } else {
        const seen = new Set(plannedTicketIds);
        listNotOnPage = [...currentListPairs.keys()].filter((id) => !seen.has(id)).length;
      }
    }

    console.log(`[BulkApproveBETA/${workflow.id}] ИТОГ:`, results);
    // Быстрый доступ из консоли, например:
    // window.__bulkApproveLastResults.find(r => r.ticketId === '19406922')
    window.__bulkApproveLastResults = results;
    // Итог по всему списку — то, из чего собран отчёт в режиме по списку
    window.__bulkApproveListResults = reportResults;

    if (popupCount > 0) {
      console.log(`[BulkApproveBETA/${workflow.id}] Пойманные всплывающие окна (не "OK!"), требуют ручной проверки:`);
      console.table(
        capturedPopups.map((p) => ({
          Тикет: p.ticketId,
          'Transaction ID': p.transactionId,
          Иконка: p.icon,
          Заголовок: p.title,
          Текст: p.content,
          'Была кнопка отмены': p.hadCancel ? 'да' : 'нет',
        }))
      );
      // Тот же список доступен в любой момент через консоль:
      // window.__bulkApproveCapturedPopups
      window.__bulkApproveCapturedPopups = capturedPopups;
    }

    // Сколько тикетов показываем списком в окне, прежде чем отправить
    // за остальными в консоль
    const MAX_LISTED = 40;

    // Обрезанный список ОБЯЗАН сказать, что он обрезан. Иначе заголовок
    // говорит «(60)», под ним лежит сорок строк, и человек уходит работать с
    // неполными данными, ничего не заподозрив. Ровно это и случилось с
    // разделом про дубли, когда хвост забыли приписать руками.
    const listWithTail = (items, render, where) => {
      const shown = items.slice(0, MAX_LISTED).map(render).join('\n');
      if (items.length <= MAX_LISTED) return shown;
      return (
        shown +
        `\n… и ещё ${items.length - MAX_LISTED}` +
        (where ? ` — полный список ${where}` : '')
      );
    };

    // Тикеты, которые скрипт уже разобрал как дубли, в общий список
    // «требуют ручной проверки» не попадают: у них есть свой раздел с
    // номером чужого обращения и свой блок для копирования, и повторять их
    // здесь значило бы показывать одно и то же двумя разными способами.
    // Фильтруем ПО ТИКЕТУ, а не по тексту окна: если прогон остановили
    // раньше, чем скрипт успел вынести вердикт, окно так и останется
    // единственным следом, и прятать его нельзя.
    const duplicateTicketIds = new Set(duplicateSkips.map((r) => r.ticketId));
    const popupsForReview = capturedPopups.filter((p) => !duplicateTicketIds.has(p.ticketId));

    const popupsListText =
      popupsForReview.length > 0
        ? `\n\nТребуют ручной проверки на дубликаты` +
          (listSnap ? ' — окна этого прогона' : '') +
          ` (${popupsForReview.length}` +
          (popupsForReview.length !== popupCount
            ? `; ещё ${popupCount - popupsForReview.length} окон относятся к тикетам из раздела про занятые транзакции`
            : '') +
          `):\n` +
          listWithTail(
            popupsForReview,
            (p) => `${p.ticketId} - ${p.transactionId}`,
            'в консоли: window.__bulkApproveCapturedPopups'
          )
        : '';

    const notRejectedText =
      notRejectedSkips.length > 0
        ? `\n\nПропущены: транзакция не в статусе rejected (${notRejectedSkips.length}) — что стояло в колонке:\n` +
          [
            ...notRejectedSkips.reduce((acc, r) => {
              const key = r.transactionStatus === '' ? '(пусто)' : r.transactionStatus;
              return acc.set(key, (acc.get(key) || 0) + 1);
            }, new Map()),
          ]
            .sort((a, b) => b[1] - a[1])
            .map(([name, count]) => `  • ${name}: ${count}`)
            .join('\n')
        : '';

    const noTxStatusText =
      noTxStatusSkips.length > 0
        ? `\n\n⚠ У ${noTxStatusSkips.length} тикетов не удалось прочитать колонку Transaction Status — ` +
          `они пропущены. Похоже, набор колонок в таблице менялся во время прогона: ` +
          `перезагрузи страницу и запусти заново.`
        : '';

    // Отдельный блок «было → стало» — для ручной сверки: это единственные
    // тикеты, где скрипт стёр то, что в них уже стояло.
    const txReplacedText =
      txReplaced.length > 0
        ? `\n\nПЕРЕПИСАН Transaction ID (${txReplaced.length}) — было → стало:\n` +
          listWithTail(
            txReplaced,
            (r) =>
              `${r.ticketId} — было "${r.replacedTransactionId}" → стало "${r.transactionIdFilled}"` +
              (r.txVerified === 'not-saved'
                ? ' ⚠ новый номер НЕ сохранился'
                : r.txVerified === 'unverified'
                  ? ' (сохранение не проверено)'
                  : ''),
            'в консоли: window.__bulkApproveLastResults'
          )
        : '';

    const txReplaceUnfinishedText =
      txReplaceUnfinished.length > 0
        ? `\n\n⚠ ЗАМЕНА TRANSACTION ID НЕ ЗАВЕРШИЛАСЬ (${txReplaceUnfinished.length}) — ` +
          `скрипт тикет не закрыл, проверь, какой номер в нём стоит сейчас:\n` +
          listWithTail(
            txReplaceUnfinished,
            (r) =>
              `${r.ticketId} — было "${r.replacedTransactionId}", вписывали ` +
              `"${r.attemptedTransactionId || r.transactionIdFilled || '?'}": ${describeReason(r.reason)}`,
            'в консоли: window.__bulkApproveLastResults'
          )
        : '';

    const txNotSavedText =
      txNotSaved.length > 0
        ? `\n\n⚠ TRANSACTION ID НЕ СОХРАНИЛСЯ (${txNotSaved.length}) — статус УЖЕ изменён, поправь вручную:\n` +
          listWithTail(
            txNotSaved,
            (r) => `${r.ticketId} — вписывали "${r.transactionIdFilled}", ${r.txVerifyNote || 'в тикете его нет'}`,
            'в консоли: window.__bulkApproveLastResults'
          )
        : '';

    const txUnverifiedText =
      txUnverified.length > 0
        ? `\n\nTransaction ID вписан, но проверить не удалось (${txUnverified.length}):\n` +
          listWithTail(
            txUnverified,
            (r) => `${r.ticketId} — вписывали "${r.transactionIdFilled}" (${r.txVerifyNote || 'причина неизвестна'})`,
            'в консоли: window.__bulkApproveLastResults'
          )
        : '';

    // Раздел показывает ВСЕ дубли списка, накопленные за прогоны: по нему
    // проходят руками, и собирать его по кускам из старых отчётов нельзя.
    const newDuplicatesCount = listDuplicatesAll.filter((d) => d.fromThisRun).length;
    const duplicateText =
      listDuplicatesAll.length > 0
        ? `\n\n⚠ ТРАНЗАКЦИЯ ЗАНЯТА ДРУГИМ ОБРАЩЕНИЕМ (${listDuplicatesAll.length}` +
          (listDuplicatesAll.length !== newDuplicatesCount
            ? `; новых в этом прогоне ${newDuplicatesCount}, остальные из прошлых`
            : '') +
          `) — статус НЕ меняли, Apply НЕ нажимали, повторно не прогоняются, разберись вручную:\n` +
          listWithTail(
            listDuplicatesAll,
            (d) =>
              `${d.ticketId} — ${d.fromPrecheck ? 'по списку' : 'вписывали'} "${d.transactionId}"` +
              (d.ownerTicketId ? `, транзакция уже у обращения ${d.ownerTicketId}` : '') +
              (d.replacedTransactionId
                ? ` (переписывали по галочке — в тикете должен остаться "${d.replacedTransactionId}")`
                : '') +
              (d.fromThisRun ? '' : ' (из прошлого прогона)'),
            'в блоке для копирования ниже (там все) и в консоли: window.__bulkApproveDuplicates'
          )
        : '';

    const txMismatchText =
      txMismatchSkips.length > 0
        ? `\n\nПропущены: в тикете уже стоит ДРУГОЙ Transaction ID (${txMismatchSkips.length}) — статус НЕ меняли:\n` +
          listWithTail(
            txMismatchSkips,
            (r) => `${r.ticketId} — в тикете "${r.existingTransactionId}", в списке "${r.wantedTransactionId}" (видно по: ${r.detectedIn})`,
            'в консоли: window.__bulkApproveLastResults'
          ) +
          `\nЕсли номера в тикетах неверные — запусти этот же список ещё раз с галочкой ` +
          `«Переписывать Transaction ID»: эти тикеты остались в «осталось» и будут взяты снова.`
        : '';

    const zeroAmountListText =
      zeroAmountSkips.length > 0
        ? `\n\nПропущены: Amount = 0, а в Transaction Amount нечего взять (${zeroAmountSkips.length}):\n` +
          zeroAmountSkips.map((r) => r.ticketId).join('\n')
        : '';

    const alreadyFilledListText =
      alreadyFilledSkips.length > 0
        ? `\n\nПропущены: Amount = 0, но поле Amount by receipt уже заполнено — статус НЕ меняли (${alreadyFilledSkips.length}):\n` +
          alreadyFilledSkips
            .map((r) => `${r.ticketId} — в окне "${r.existingAmount}", в списке "${r.transactionAmount}"`)
            .join('\n')
        : '';

    window.__bulkApproveAmountFilled = amountFilledResults;
    window.__bulkApproveAmountNotSaved = amountNotSaved;

    const amountFilledListText =
      amountConfirmed.length > 0
        ? `\n\nВписана сумма из Transaction Amount (${amountConfirmed.length}):\n` +
          amountConfirmed
            .slice(0, MAX_LISTED)
            .map((r) => `${r.ticketId} — ${r.amountFilled}`)
            .join('\n') +
          (amountConfirmed.length > MAX_LISTED
            ? `\n… и ещё ${amountConfirmed.length - MAX_LISTED} — полный список в консоли: window.__bulkApproveAmountFilled`
            : '')
        : '';

    const amountNotSavedText =
      amountNotSaved.length > 0
        ? `\n\n⚠ СУММА НЕ СОХРАНИЛАСЬ (${amountNotSaved.length}) — статус УЖЕ изменён, поправь вручную:\n` +
          amountNotSaved
            .slice(0, MAX_LISTED)
            .map((r) => `${r.ticketId} — вписывали "${r.amountFilled}", ${r.verifyNote || 'в тикете её нет'}`)
            .join('\n') +
          (amountNotSaved.length > MAX_LISTED
            ? `\n… и ещё ${amountNotSaved.length - MAX_LISTED} — полный список в консоли: window.__bulkApproveAmountNotSaved`
            : '') +
          `\nЭти тикеты можно починить повторным прогоном: Amount в списке остался 0, External Status не менялся.`
        : '';

    const amountUnverifiedText =
      amountUnverified.length > 0
        ? `\n\nСумма вписана, но проверить не удалось (${amountUnverified.length}) — статус изменён, сумму стоит глянуть:\n` +
          listWithTail(
            amountUnverified,
            (r) => `${r.ticketId} — вписывали "${r.amountFilled}" (${r.verifyNote || 'причина неизвестна'})`,
            'в консоли: window.__bulkApproveLastResults'
          )
        : '';

    const formatUnclearText =
      formatUnclearSkips.length > 0
        ? `\n\nПропущены: не понял формат суммы в Transaction Amount (${formatUnclearSkips.length}):\n` +
          formatUnclearSkips
            .map((r) => `${r.ticketId} — в колонке "${r.transactionAmountRaw}"`)
            .join('\n')
        : '';

    // Разбивка ошибок по причинам, от частых к редким: одна цифра «Ошибок: 7»
    // не говорит, сломался ли сайт целиком или это семь разных мелочей.
    const failureCounts = new Map();
    failed.forEach((r) => {
      failureCounts.set(r.reason, (failureCounts.get(r.reason) || 0) + 1);
    });
    const failureBreakdown = [...failureCounts.entries()].sort((a, b) => b[1] - a[1]);

    const summaryLines = [
      listSnap
        ? `ИТОГ ПО ВСЕМУ СПИСКУ (${currentListPairs.size} тикетов, прогонов: ${listRunNo})`
        : autopilot
        ? `Всего тикетов из списка показал сайт: ${plannedTicketIds.length} ` +
          `(запрошено в применённых пачках: ${requestedTicketIds.length}, ` +
          `всего в очереди на этот прогон: ${queuedTotal})`
        : `Всего тикетов в списке: ${plannedTicketIds.length}`,
      `Успешно: ${successCount}`,
    ];
    // Строка-уточнение к «Успешно» — должна идти сразу за ним, иначе читается
    // как уточнение к пропущенным.
    if (amountConfirmed.length > 0) {
      summaryLines.push(`  • из них с подставленной суммой: ${amountConfirmed.length}`);
    }
    if (amountNotSaved.length > 0) {
      summaryLines.push(`  • ⚠ статус изменён, но сумма НЕ сохранилась: ${amountNotSaved.length}`);
    }
    if (amountUnverified.length > 0) {
      summaryLines.push(`  • сумма вписана, но не проверена: ${amountUnverified.length}`);
    }
    if (txConfirmed.length > 0) {
      summaryLines.push(`  • из них с вписанным Transaction ID: ${txConfirmed.length}`);
    }
    if (txReplaced.length > 0) {
      summaryLines.push(`  • из них Transaction ID ПЕРЕПИСАН (было → стало ниже): ${txReplaced.length}`);
    }
    if (txNotSaved.length > 0) {
      summaryLines.push(`  • ⚠ статус изменён, но Transaction ID НЕ сохранился: ${txNotSaved.length}`);
    }
    if (txUnverified.length > 0) {
      summaryLines.push(`  • Transaction ID вписан, но не проверен: ${txUnverified.length}`);
    }
    // Режим Sent for processing (с 0.29): что стало с Inside comment
    if (workflow.appendComment && successCount > 0) {
      const appended = successResults.filter((r) => r.commentAppended === true).length;
      const already = successResults.filter((r) => r.commentAppended === false).length;
      summaryLines.push(`  • из них с дописанным Inside comment: ${appended}`);
      if (already > 0) {
        summaryLines.push(`  • текст уже стоял в конце Inside comment, второй раз не дописывали: ${already}`);
      }
      if (currentCommentText) summaryLines.push(`  • дописанный текст: «${currentCommentText}»`);
    }
    if (!hasProcessingDateColumn) {
      if (successCount > 0) {
        summaryLines.push(`  • возраст не считали: на экране нет колонки Processing Date`);
      }
    } else {
      if (agedResults.length > 0) {
        summaryLines.push(`  • из них свежих (меньше ${CONFIG.staleAfterHours} ч): ${freshCount}`);
        summaryLines.push(
          `  • из них зависших (${CONFIG.staleAfterHours} ч и больше): ${staleResults.length}`
        );
      }
      if (noAgeCount > 0) {
        summaryLines.push(`  • из них с нечитаемой Processing Date: ${noAgeCount}`);
      }
      if (restoredSuccessCount > 0) {
        summaryLines.push(`  • из них закрыты до версии 0.13 — возраст не сохранился: ${restoredSuccessCount}`);
      }
    }
    summaryLines.push(`Пропущено (не тот External Status): ${wrongStatusSkips.length}`);
    // Что именно там стояло. «Не тот статус» без самого статуса не отвечает
    // на единственный вопрос, который после этого возникает: тикет уже
    // кто-то закрыл или он ушёл куда-то ещё.
    if (wrongStatusSkips.length > 0) {
      const byStatus = [
        ...wrongStatusSkips.reduce((acc, r) => {
          const key = r.externalStatus === '' || r.externalStatus == null ? '(пусто)' : r.externalStatus;
          return acc.set(key, (acc.get(key) || 0) + 1);
        }, new Map()),
      ].sort((a, b) => b[1] - a[1]);
      const TOP = 6;
      byStatus.slice(0, TOP).forEach(([name, count]) => summaryLines.push(`  • ${name}: ${count}`));
      if (byStatus.length > TOP) {
        const rest = byStatus.slice(TOP).reduce((sum, [, count]) => sum + count, 0);
        summaryLines.push(`  • прочие (${byStatus.length - TOP} статусов): ${rest}`);
      }
    }
    if (notRejectedSkips.length > 0) {
      summaryLines.push(`Пропущено (транзакция не rejected): ${notRejectedSkips.length}`);
    }
    if (noTxStatusSkips.length > 0) {
      summaryLines.push(`Пропущено (не прочитал Transaction Status): ${noTxStatusSkips.length}`);
    }
    if (notInListSkips.length > 0) {
      summaryLines.push(`Пропущено (нет в списке): ${notInListSkips.length}`);
    }
    if (txMismatchSkips.length > 0) {
      summaryLines.push(
        `Пропущено (Transaction ID уже заполнен и отличается): ${txMismatchSkips.length}`
      );
    }
    if (txReplaceUnfinished.length > 0) {
      summaryLines.push(
        `⚠ Замена Transaction ID не завершилась, тикет не закрыт: ${txReplaceUnfinished.length} ` +
        `(они же посчитаны по своим причинам)`
      );
    }
    if (duplicateSkips.length > 0) {
      summaryLines.push(
        `Пропущено (транзакция занята другим обращением): ${duplicateSkips.length}`
      );
    }
    if (knownDuplicateSkips.length > 0) {
      summaryLines.push(
        `Пропущено (дубль из прошлых прогонов, не открывали): ${knownDuplicateSkips.length}`
      );
    }
    const unknownPopupSkips = reportResults.filter(
      (r) => r.status === 'skipped' && r.reason === 'unknown-popup'
    );
    if (unknownPopupSkips.length > 0) {
      summaryLines.push(`Пропущено (незнакомое окно сайта): ${unknownPopupSkips.length}`);
    }
    if (zeroAmountSkips.length > 0) {
      summaryLines.push(`Пропущено (Amount = 0, подставить нечего): ${zeroAmountSkips.length}`);
    }
    if (alreadyFilledSkips.length > 0) {
      summaryLines.push(`Пропущено (Amount by receipt уже заполнен): ${alreadyFilledSkips.length}`);
    }
    if (formatUnclearSkips.length > 0) {
      summaryLines.push(`Пропущено (непонятный формат суммы): ${formatUnclearSkips.length}`);
    }
    if (autopilot && !listSnap) {
      summaryLines.push(
        `Пачек по ${CONFIG.autopilotChunkSize}: обработано ${chunksDone} из ${chunks.length}` +
        (emptyChunks > 0 ? `, из них пустых ${emptyChunks}` : '')
      );
    }
    if (currentListPairs) {
      // Формулировка намеренно нейтральная: при работе пачками это норма,
      // а не ошибка, и пугать этой строкой нельзя.
      summaryLines.push(
        autopilot
          ? `Сайт не показал по фильтру (за все прогоны): ${listNotOnPage} — ` +
            `обычно это уже закрытые или удалённые тикеты`
          : `Из вашего списка не было на этой странице: ${listNotOnPage} — ` +
            `это нормально, если гоните список по частям`
      );
      summaryLines.push(
        `Обработано из списка всего: ${listDoneTotal} из ${currentListPairs.size}, ` +
        (listDuplicatesAll.length > 0
          ? `отложено дублей ${listDuplicatesAll.length}, `
          : '') +
        (listDroppedAll.length > 0
          ? `выбыло (сменился статус) ${listDroppedAll.length}, `
          : '') +
        `осталось ${listRemaining.length}`
      );
      if (listDroppedNew > 0) {
        summaryLines.push(
          `  • выбыли в этом прогоне: ${listDroppedNew} — следующие прогоны этого списка их не запрашивают`
        );
      }
    }
    // Все причины пропуска, у которых есть своя строка выше. Новая причина,
    // не попавшая сюда, раньше просто исчезала бы из сводки — теперь она
    // выводится общей строкой ниже. Отчёт не должен молчать о том, что скрипт
    // чего-то не сделал.
    const namedSkipReasons = new Set([
      'wrong-external-status', 'transaction-not-rejected', 'no-transaction-status-column',
      'not-in-list', 'transaction-id-mismatch', 'transaction-duplicate', 'unknown-popup',
      'transaction-duplicate-known',
      'zero-amount', 'amount-already-filled', 'amount-format-unclear',
    ]);
    const otherSkips = reportResults.filter(
      (r) => r.status === 'skipped' && !namedSkipReasons.has(r.reason)
    );
    if (otherSkips.length > 0) {
      const counts = new Map();
      otherSkips.forEach((r) => counts.set(r.reason, (counts.get(r.reason) || 0) + 1));
      summaryLines.push(`Пропущено по другим причинам: ${otherSkips.length}`);
      [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .forEach(([reason, count]) => {
          summaryLines.push(`  • ${describeReason(reason)}: ${count}`);
        });
    }
    summaryLines.push(`Ошибок: ${failed.length}`);
    failureBreakdown.forEach(([reason, count]) => {
      summaryLines.push(`  • ${describeReason(reason)}: ${count}`);
    });
    // Что сервер ответил на сохранения ЭТОГО прогона (с 0.19)
    const runSaved = results.filter((r) => r && r.status === 'success' && r.serverSave);
    if (runSaved.length > 0) {
      const confirmedSaves = runSaved.filter((r) => r.serverSave === 'confirmed').length;
      summaryLines.push(`Сохранение подтвердил сервер (этот прогон): ${confirmedSaves} из ${runSaved.length}`);
      const unseenSaves = runSaved.filter((r) => r.serverSave !== 'confirmed');
      if (unseenSaves.length > 0) {
        summaryLines.push(
          `  • ⚠ без ответа сервера на сохранение (${unseenSaves.length}) — проверь глазами: ` +
          unseenSaves.slice(0, 20).map((r) => r.ticketId).join(', ') +
          (unseenSaves.length > 20 ? ` … и ещё ${unseenSaves.length - 20}` : '')
        );
      }
    }
    // Одна строка про сам этот запуск — всё остальное выше по всему списку
    if (listSnap) {
      const runList = results.filter((r) => currentListPairs.has(r.ticketId));
      summaryLines.push('');
      summaryLines.push(
        `В этом прогоне: закрыто +${runList.filter(isListTicketClosed).length}, ` +
        `пропущено ${runList.filter((r) => r.status === 'skipped').length}, ` +
        `ошибок ${runList.filter((r) => r.status === 'failed').length}` +
        (autopilot
          ? `; пачек по ${CONFIG.autopilotChunkSize}: ${chunksDone} из ${chunks.length}` +
            (emptyChunks > 0 ? `, из них пустых ${emptyChunks}` : '')
          : '')
      );
      if (listPrecheck) {
        summaryLines.push(
          `Проверка списка на сайте до прогона: проверено ${listPrecheck.checked} — ` +
          `к прогону ${listPrecheck.ready.length}, ` +
          `другой статус ${listPrecheck.wrongStatus.length} (пропущены без открытия), ` +
          `сайт не нашёл ${listPrecheck.notFound.length}` +
          (listPrecheck.dupChecked
            ? `, транзакция занята ${(listPrecheck.duplicates || []).length} (не открывались)`
            : '') +
          (listPrecheck.pairsMode && listPrecheck.txOther.length > 0
            ? `; в тикете уже другой Transaction ID: ${listPrecheck.txOther.length}`
            : '')
        );
      }
    }

    // Поимённый список упавших тикетов с причиной. Без него оператор видел
    // только счётчик и не знал, какие именно тикеты перезапускать.
    const failedList = failed.map(
      (r) => `${r.ticketId} — ${describeReason(r.reason)}` + (r.saveMessage ? ` («${r.saveMessage}»)` : '')
    );
    window.__bulkApproveFailed = failed;

    const failedText =
      failedList.length > 0
        ? `\n\n⚠ ТИКЕТЫ С ОШИБКАМИ (${failedList.length}) — не обработаны, прогони заново или проверь вручную:\n` +
          failedList.slice(0, MAX_LISTED).join('\n') +
          (failedList.length > MAX_LISTED
            ? `\n… и ещё ${failedList.length - MAX_LISTED} — полный список в консоли: window.__bulkApproveFailed`
            : '')
        : '';

    const notReachedText =
      notReachedIds.length > 0
        ? `\n\n⚠ ПРОГОН НЕ ДОШЁЛ ДО ТИКЕТОВ (${notReachedIds.length}) — они не тронуты, запусти прогон заново:\n` +
          notReachedIds.slice(0, MAX_LISTED).join('\n') +
          (notReachedIds.length > MAX_LISTED
            ? `\n… и ещё ${notReachedIds.length - MAX_LISTED} — полный список в консоли: window.__bulkApproveUnprocessed`
            : '')
        : '';

    // Всё, что осталось необработанным: и упавшие тикеты, и те, до которых
    // прогон не дошёл. Показываем явно — «Готово» больше не врёт.
    const unprocessed = [
      ...failed.map((r) => `${r.ticketId} (${describeReason(r.reason)})`),
      ...notReachedIds.map((id) => `${id} (прогон до него не дошёл)`),
    ];
    window.__bulkApproveUnprocessed = unprocessed;

    if (unprocessed.length > 0) {
      console.warn(`[BulkApproveBETA/${workflow.id}] НЕ обработаны (${unprocessed.length}):`, unprocessed);
    }

    const header = stoppedEarly
      ? runAbortReason
        ? `ПРОГОН ОСТАНОВЛЕН АВТОМАТИЧЕСКИ.\n${runAbortReason}\n\n`
        : `Остановлено пользователем.\n`
      : unprocessed.length > 0
        ? `Прогон завершён, но НЕ ВСЕ тикеты обработаны.\n`
        : amountNotSaved.length > 0
          ? `Прогон завершён, но У ЧАСТИ ТИКЕТОВ НЕ СОХРАНИЛАСЬ СУММА.\n`
          : txNotSaved.length > 0
            ? `Прогон завершён, но У ЧАСТИ ТИКЕТОВ НЕ СОХРАНИЛСЯ TRANSACTION ID.\n`
            : `Готово.\n`;

    const reportText =
      header +
      summaryLines.join('\n') +
      popupsListText +
      duplicateText +
      txReplaceUnfinishedText +
      txNotSavedText +
      txReplacedText +
      txUnverifiedText +
      txMismatchText +
      amountNotSavedText +
      amountFilledListText +
      amountUnverifiedText +
      noTxStatusText +
      notRejectedText +
      zeroAmountListText +
      alreadyFilledListText +
      formatUnclearText +
      failedText +
      notReachedText +
      (autopilot
        ? `\n\nВ поле фильтра «Ticket ID» осталась последняя пачка — таблица на экране ` +
          `показывает именно её. Очисти поле и нажми Apply, чтобы вернуть обычную выдачу.`
        : '') +
      `\n\nПодробности — в консоли (F12).`;

    // Строки для вставки в таблицу учёта. Берём ТОЛЬКО подтверждённые:
    // в таблицу должно попасть то, что реально лежит в тикетах, а не то,
    // что скрипт пытался вписать. Непроверенные и несохранившиеся суммы
    // остаются в тексте отчёта — их сначала нужно разобрать руками.
    const copyRows = amountConfirmed.map((r) => ({
      ticketId: r.ticketId,
      transactionId: r.transactionId || '(нет данных)',
      amount: r.amountFilled,
    }));

    // Разбор «кто именно завис» — из консоли:
    // window.__bulkApproveStaleTickets.map(r => [r.ticketId, r.processingDate])
    window.__bulkApproveStaleTickets = staleResults;
    window.__bulkApproveCopyRows = copyRows;

    // Блоков для копирования может быть несколько. В режиме по списку первым
    // идёт самый нужный: оставшиеся Ticket ID — их сразу вставляют в поиск
    // сайта, чтобы набрать следующую пачку.
    const copyBlocks = [];

    // Столбик для таблицы отчёта команды: одни числа, по строке на показатель,
    // ровно в порядке строк этой таблицы — вставляется в нужную колонку одним
    // копированием. «Bulk Approve (225)» заполняет блок «Approved by agents из
    // поля Transaction ID», «по списку (225)» — блок «из поля Inside comment».
    // В обоих блоках таблицы после «больше 24 часов» пустая строка — она здесь тоже.
    // В режиме по списку все цифры — по всему списку, как и сводка выше.
    if (workflow.id === '225' || workflow.id === '225-list') {
      const isListMode = workflow.id === '225-list';
      const staleCount = staleResults.length;
      // Дубликаты: в режиме по списку — тикеты, на которых сайт сказал
      // «транзакция уже занята». В обычном 225 номер не вписывается и такого
      // окна нет — там это тикеты, на которых скрипт поймал окно сайта.
      const duplicatesCount = isListMode
        ? listDuplicatesAll.length
        : new Set(capturedPopups.map((p) => p.ticketId)).size;
      const rows = [successCount, freshCount, staleCount, '', failed.length, wrongStatusSkips.length, duplicatesCount];
      copyBlocks.push({
        label:
          `Для таблицы отчёта — «Approved by agents из поля ` +
          `${isListMode ? 'Inside comment' : 'Transaction ID'}»: всего, меньше 24 ч, больше 24 ч, ` +
          `(пустая строка), ошибок, сменили статус в процессе, дубликаты:`,
        text: rows.map(String).join('\n'),
      });
    }

    if (currentListPairs) {
      if (listRemaining.length > 0) {
        copyBlocks.push({
          label: autopilot
            ? `Не закрыты (${listRemaining.length}) — останутся в памяти списка ` +
              `и попадут в следующий прогон:`
            : `Оставшиеся Ticket ID (${listRemaining.length}) — вставить в поиск для следующей пачки:`,
          text: listRemaining.join('\n'),
        });
      }
      // Дубли — отдельным блоком и ровно парой «тикет → транзакция»: по нему
      // проходят руками, поэтому он должен вставляться в таблицу как есть,
      // без причины третьей колонкой. Номер чужого обращения по каждому из
      // них есть в тексте отчёта выше.
      if (listDuplicatesAll.length > 0) {
        copyBlocks.push(duplicateCopyBlock(listDuplicatesAll));
        window.__bulkApproveDuplicates = listDuplicatesAll;
      }
      if (listNeedsAttention.length > 0) {
        copyBlocks.push({
          label: `Прогнать заново или посмотреть глазами (${listNeedsAttention.length}):`,
          text: listNeedsAttention.map((a) => `${a.ticketId}\t${a.reason}`).join('\n'),
        });
      }
      window.__bulkApproveListRemaining = listRemaining;
      window.__bulkApproveListNeedsAttention = listNeedsAttention;
    }

    if (copyRows.length > 0) {
      copyBlocks.push({
        label: `Для таблицы (${copyRows.length}) — Ticket ID, Transaction ID, Amount:`,
        text: copyRows.map((r) => `${r.ticketId}\t${r.transactionId}\t${r.amount}`).join('\n'),
      });
    }

    showReportWindow(reportText, copyBlocks, { duplicates: listDuplicatesAll });
  }

  // ------------------------------------------------------------------
  // ИТОГОВОЕ ОКНО ОТЧЁТА.
  //
  // Раньше отчёт показывался через alert(): текст в нём нельзя выделить и
  // скопировать, а суммы потом нужно фиксировать в своей таблице. Поэтому
  // рисуем своё окно: сверху тот же текст отчёта (выделяемый), снизу —
  // готовая таблица «Ticket ID / Transaction ID / Amount» через табуляцию,
  // которая вставляется в Excel и Google Sheets по колонкам.
  //
  // Классы намеренно свои: окно не должно попадать ни под .modal_wrap
  // (его ищет getOpenModal), ни под .swal2-popup (за ним следит swalObserver).
  // ------------------------------------------------------------------
  // ------------------------------------------------------------------
  // СПИСОК «Ticket ID → Transaction ID»
  //
  // Оператор приносит его из своей таблицы двумя колонками. Для скрипта это
  // единственный источник номеров транзакций в режиме «по списку».
  // ------------------------------------------------------------------
  // У каждого режима своя память: список пар для «по списку (225)» и список
  // одних Ticket ID для обычного 225 — разные вещи, и путать их счётчики
  // обработанного нельзя.
  const LIST_STORAGE_KEYS = {
    pairs: 'th-bulk-approve:tx-list:v1-beta',
    ids: 'th-bulk-approve:ticket-list:v1-beta',
  };

  function listStorageKey(workflow) {
    if (workflow.storageKey) return workflow.storageKey;
    return workflow.fillTransactionIdFromList ? LIST_STORAGE_KEYS.pairs : LIST_STORAGE_KEYS.ids;
  }

  // Список текущего прогона: Map «Ticket ID → Transaction ID». В режиме, где
  // номеров транзакций нет, значением стоит null — сам список при этом
  // продолжает работать отбором, и вся остальная механика (память между
  // прогонами, счётчики, остаток) не знает о разнице.
  let currentListPairs = null;
  let currentListState = null;
  // Тикеты, на которых сайт сказал «транзакция уже занята другим
  // обращением» — за все прогоны этого списка. Map ticketId → запись.
  // Повторно такие тикеты не открываются: ответ сайта от повторной попытки
  // не изменится, а каждая стоит секунд десять и одно лишнее окно.
  let currentListDuplicates = null;
  // Тикеты, выбывшие из списка: их External Status уже не тот, что нужен
  // режиму. Список собирают из выгрузки тикетов в нужном статусе, а
  // обработка идёт часами — за это время тикет может уйти к кому-то другому.
  // Такой тикет больше не интересен: следующие прогоны этого списка его не
  // запрашивают. Вернётся в нужный статус — попадёт в новую выгрузку, а с
  // новым списком память начинается заново.
  let currentListDropped = null;
  // Галочка «Переписывать Transaction ID» на этот прогон. Номер из списка
  // заменяет ЛЮБОЙ другой номер в тикете — какой из номеров неверный, решает
  // человек, собирая список, а не скрипт. Сбрасывается в начале каждого
  // прогона и между запусками не запоминается: включать её надо осознанно.
  let currentOverwriteTx = false;
  // Текст, который режим Sent for processing дописывает в Inside comment
  // (с 0.29). Один на весь прогон, вводится в окне списка.
  let currentCommentText = null;

  // Запись о дубле в том виде, в каком она лежит в памяти списка
  function duplicateRecord(r, fromThisRun) {
    return {
      ticketId: String(r.ticketId),
      transactionId: r.attemptedTransactionId || r.transactionId || '',
      ownerTicketId: r.ownerTicketId || null,
      popupText: r.popupText || '',
      replacedTransactionId: r.replacedTransactionId || null,
      // Найден проверкой до прогона, а не окном сайта в окне Edit
      fromPrecheck: !!r.fromPrecheck,
      at: r.at || Date.now(),
      fromThisRun: !!fromThisRun,
    };
  }

  // Блок для копирования: ровно пара «тикет → транзакция», по ней проходят
  // руками, поэтому она должна вставляться в таблицу как есть.
  function duplicateCopyBlock(records) {
    return {
      label:
        `Транзакция занята другим обращением (${records.length}) — ` +
        `разобрать вручную; Ticket ID, Transaction ID:`,
      text: records.map((d) => `${d.ticketId}\t${d.transactionId}`).join('\n'),
    };
  }

  // Разбирает вставленный текст. Возвращает пары и ВСЕ найденные претензии:
  // окно ввода покажет их человеку и не даст запуститься, пока они есть.
  //
  // Намеренно НЕ «вытаскиваем два числа регуляркой»: номер вида TXN-123 так
  // молча превратился бы в 123, и в тикет уехало бы не то.
  function parseTicketTransactionList(text) {
    const pairs = new Map();
    const badLines = [];
    const duplicateTickets = [];
    const byTransaction = new Map();

    String(text == null ? '' : text)
      .split(/\r?\n/)
      .forEach((raw, idx) => {
        const lineNo = idx + 1;
        const line = raw.trim();
        if (line === '') return;

        // Основной формат — таб между колонками. Заодно принимаем тире,
        // точку с запятой, запятую и просто пробелы.
        const tokens = line
          .replace(/\s+[-—–]\s+/g, '\t')
          .split(/[\t;,\s]+/)
          .map((t) => t.trim())
          .filter((t) => t !== '');

        if (tokens.length < 2) {
          badLines.push({ line: lineNo, text: line, why: 'нужны два значения' });
          return;
        }

        const ticketId = tokens[0];
        const transactionId = tokens[1];

        if (!/^\d+$/.test(ticketId)) {
          badLines.push({ line: lineNo, text: line, why: 'первое значение не похоже на Ticket ID' });
          return;
        }
        if (!/^[A-Za-z0-9._-]+$/.test(transactionId)) {
          badLines.push({
            line: lineNo,
            text: line,
            why: 'второе значение не похоже на Transaction ID',
          });
          return;
        }

        if (pairs.has(ticketId)) {
          // Один и тот же тикет с одним и тем же номером — просто дубль
          // строки, схлопываем молча. С разными номерами — это уже вопрос.
          if (pairs.get(ticketId) !== transactionId) {
            duplicateTickets.push({
              ticketId,
              values: [pairs.get(ticketId), transactionId],
            });
          }
          return;
        }

        pairs.set(ticketId, transactionId);
        if (!byTransaction.has(transactionId)) byTransaction.set(transactionId, []);
        byTransaction.get(transactionId).push(ticketId);
      });

    // Одна транзакция у разных тикетов — ровно тот случай, из-за которого в
    // этом проекте чужая транзакция уже дважды уезжала не в тот тикет.
    const duplicateTransactions = [...byTransaction.entries()]
      .filter(([, tickets]) => tickets.length > 1)
      .map(([transactionId, tickets]) => ({ transactionId, tickets }));

    return { pairs, badLines, duplicateTickets, duplicateTransactions };
  }

  // Разбирает список ОДНИХ Ticket ID — по номеру в строке. Возвращает то же,
  // что и разбор пар, чтобы окно ввода и прогон не различали эти два случая.
  //
  // Строго один столбец: так решено сознательно. Список сюда попадает из
  // выгрузки, и лишняя колонка обычно значит, что скопировали не тот кусок
  // таблицы, — молча взять из неё первое число было бы худшим из исходов.
  function parseTicketIdList(text) {
    const pairs = new Map();
    const badLines = [];
    let duplicates = 0;

    String(text == null ? '' : text)
      .split(/\r?\n/)
      .forEach((raw, idx) => {
        const lineNo = idx + 1;
        const line = raw.trim();
        if (line === '') return;

        if (/[\t;,]/.test(line) || /\s/.test(line)) {
          badLines.push({
            line: lineNo,
            text: line,
            why: 'в строке больше одного значения — нужен только Ticket ID',
          });
          return;
        }
        if (!/^\d+$/.test(line)) {
          badLines.push({ line: lineNo, text: line, why: 'не похоже на Ticket ID' });
          return;
        }

        if (pairs.has(line)) {
          duplicates++;
          return;
        }
        // null вместо номера транзакции: в этом режиме его просто нет
        pairs.set(line, null);
      });

    return { pairs, badLines, duplicateTickets: [], duplicateTransactions: [], duplicates };
  }

  // Разбор списка для конкретного режима — одна точка выбора на весь скрипт.
  function parseListForWorkflow(workflow, text) {
    return workflow.fillTransactionIdFromList
      ? parseTicketTransactionList(text)
      : parseTicketIdList(text);
  }

  // Отпечаток набора пар: по нему понимаем, тот же это список или новый.
  function listFingerprint(pairs) {
    return [...pairs.entries()]
      .map(([ticketId, transactionId]) => `${ticketId}:${transactionId}`)
      .sort()
      .join('|');
  }

  // localStorage может быть недоступен (приватное окно, запрет на сайте) —
  // любое обращение оборачиваем, память между прогонами это удобство, а не
  // условие работы.
  function readListStorage(key) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return null;
      return {
        savedAt: data.savedAt || null,
        text: typeof data.text === 'string' ? data.text : '',
        done: Array.isArray(data.done) ? data.done.map(String) : [],
        needsAttention: Array.isArray(data.needsAttention) ? data.needsAttention : [],
        dropped: Array.isArray(data.dropped)
          ? data.dropped
              .filter((d) => d && d.ticketId)
              .map((d) => ({ ...d, ticketId: String(d.ticketId) }))
          : [],
        duplicates: Array.isArray(data.duplicates)
          ? data.duplicates
              .filter((d) => d && d.ticketId)
              .map((d) => ({ ...d, ticketId: String(d.ticketId) }))
          : [],
        // С 0.13: последний результат по каждому тикету списка за все прогоны —
        // из него собирается итоговый отчёт по всему списку
        results:
          data.results && typeof data.results === 'object' && !Array.isArray(data.results)
            ? data.results
            : {},
        notShown: Array.isArray(data.notShown) ? data.notShown.map(String) : [],
        runs: typeof data.runs === 'number' && data.runs > 0 ? data.runs : 0,
        // Режим «Статус по списку» (с 0.33): какой статус и из каких — счётчики
        // обработанного имеют смысл только для того же выбора
        customKey: typeof data.customKey === 'string' ? data.customKey : '',
      };
    } catch (e) {
      return null;
    }
  }

  function writeListStorage(key, data) {
    try {
      window.localStorage.setItem(key, JSON.stringify(data));
    } catch (e) {
      console.warn(
        '[BulkApproveBETA] Не удалось сохранить список — память между прогонами в этом браузере не работает.',
        e
      );
    }
  }

  function clearListStorage(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (e) {
      /* см. readListStorage */
    }
  }

  // Окно ввода списка. Возвращает { pairs, state } либо null (отмена).
  // Окно ввода списка. Обслуживает два режима сразу:
  //
  //   • «по списку (225)» — список пар «Ticket ID → Transaction ID», без
  //     него режим бессмысленен, поэтому запуск только по списку;
  //   • обычный 225 — список одних Ticket ID, и он НЕ обязателен: рядом
  //     стоит кнопка «Запустить по экрану», которая даёт прежнее поведение.
  //
  // Это же окно заменяет прежний confirm(): в нём и так написано, сколько
  // тикетов на экране и что с ними будет. Два диалога подряд ради одного и
  // того же вопроса — лишний клик на каждом ежедневном прогоне.
  //
  // Возвращает { pairs, state, autopilot } — запуск по списку,
  //            { pairs: null, state: null, autopilot: false } — по экрану,
  //            null — отмена.
  // Последний текст комментария режима Sent for processing — удобство, не
  // данные: пропадёт (приватное окно, запрет хранилища) — впишут заново.
  function commentDraftKey(workflow) {
    return `th-bulk-approve:${workflow.id}-comment:v1-beta`;
  }
  function readCommentDraft(workflow) {
    try {
      return window.localStorage.getItem(commentDraftKey(workflow)) || '';
    } catch (e) {
      return '';
    }
  }
  function writeCommentDraft(workflow, text) {
    try {
      window.localStorage.setItem(commentDraftKey(workflow), text);
    } catch (e) {
      /* хранилище недоступно — текст просто не запомнится */
    }
  }

  // Последний выбор статусов режима «Статус по списку» (с 0.33) — удобство:
  // пропадёт — выберут заново
  function customChoiceKey(workflow) {
    return `th-bulk-approve:${workflow.id}-choice:v1-beta`;
  }
  function readCustomChoice(workflow) {
    try {
      const data = JSON.parse(window.localStorage.getItem(customChoiceKey(workflow)) || 'null');
      if (data && typeof data === 'object') {
        return {
          target: typeof data.target === 'string' ? data.target : '',
          sources: Array.isArray(data.sources) ? data.sources.filter((x) => typeof x === 'string') : [],
        };
      }
    } catch (e) {
      /* см. ниже */
    }
    return { target: '', sources: [] };
  }
  function writeCustomChoice(workflow, choice) {
    try {
      window.localStorage.setItem(customChoiceKey(workflow), JSON.stringify(choice));
    } catch (e) {
      /* хранилище недоступно — выбор просто не запомнится */
    }
  }

  // Подхватить справочник статусов: открыть окно Edit первого тикета на
  // экране, дождаться ответа GetRequestStatusesExternal и закрыть окно
  // кнопкой Cancel. В тикете ничего не меняется. true — справочник есть.
  async function captureStatusDirectory() {
    if (statusDirectory.size > 0) return true;
    if (state.isRunning || getOpenModal()) return false;
    const row = getTicketRows()[0];
    const editLink = row ? getEditLinkFromRow(row) : null;
    if (!editLink) return false;
    fireClick(editLink);
    const end = Date.now() + CONFIG.precheckTemplateTimeout;
    while (statusDirectory.size === 0 && Date.now() < end) await sleep(100);
    tryCancelModal();
    const closeEnd = Date.now() + 3000;
    while (getOpenModal() && Date.now() < closeEnd) await sleep(100);
    return statusDirectory.size > 0;
  }

  function showTicketListWindow(workflow) {
    return new Promise((resolve) => {
      let settled = false;
      let onKey = null;
      let overlay = null;

      const finish = (value) => {
        if (settled) return;
        settled = true;
        if (onKey) document.removeEventListener('keydown', onKey);
        if (overlay) overlay.remove();
        resolve(value);
      };

      try {
        const needsPairs = !!workflow.fillTransactionIdFromList;
        const canRunByScreen = !needsPairs;
        const storageKey = listStorageKey(workflow);
        const saved = readListStorage(storageKey);
        const rowsOnScreen = getTicketRows().length;

        overlay = document.createElement('div');
        // Классы намеренно НЕ .modal_wrap и НЕ .swal2-popup: иначе скрипт
        // принял бы собственное окно за окно сайта и встал бы на нём.
        overlay.className = 'bulk-approve-beta-list-overlay';
        overlay.style.cssText = [
          'position:fixed', 'inset:0', 'z-index:2147483600',
          'background:rgba(0,0,0,.5)', 'display:flex',
          'align-items:center', 'justify-content:center', 'padding:20px',
        ].join(';');

        const panel = document.createElement('div');
        panel.style.cssText = [
          'background:#fff', 'color:#222', 'border-radius:8px',
          'box-shadow:0 10px 40px rgba(0,0,0,.35)', 'max-width:760px',
          'width:100%', 'max-height:90vh', 'display:flex',
          'flex-direction:column', 'font-family:system-ui,Arial,sans-serif',
          'font-size:14px', 'line-height:1.45',
        ].join(';');

        const body = document.createElement('div');
        body.style.cssText = 'padding:18px 20px;overflow:auto;flex:1';

        const title = document.createElement('div');
        title.textContent = workflow.buttonLabel;
        title.style.cssText = 'font-weight:600;font-size:16px;margin-bottom:4px';
        body.appendChild(title);

        // Что вообще произойдёт — раньше это был текст confirm()
        const plan = document.createElement('div');
        plan.style.cssText = 'color:#444;margin-bottom:12px;white-space:pre-wrap';
        // Что будет сделано — по рабочему режиму. У «Статуса по списку» он
        // складывается из выбора в окне, поэтому текст перерисовывается.
        const renderPlan = () => {
          const wf = effectiveWorkflow();
          if (!wf) {
            plan.textContent =
              `На экране сейчас тикетов: ${rowsOnScreen}.\n` +
              'Выбери ниже статус, который выставить, и из каких статусов брать тикеты.';
            return;
          }
          plan.textContent = [
            `На экране сейчас тикетов: ${rowsOnScreen}.`,
            'Будут обработаны только те, у кого External Status — один из:',
            ...wf.requiredExternalStatuses.map((name) => `  • ${name}`),
            ...(wf.requiredTicketType
              ? [`и при этом тип тикета (Ticket type) — ${wf.requiredTicketType}.`]
              : []),
            `Остальные пропускаются. У подходящих ` +
              (wf.appendComment ? 'к Inside comment допишется текст ниже (через « // »), ' : '') +
              `будет выставлен статус "${wf.targetStatusLabel}" и нажат Apply.`,
          ].join('\n');
        };
        body.appendChild(plan);

        // ВЫБОР СТАТУСОВ (режим «Статус по списку», с 0.33): какой выставить —
        // из справочника сайта; из каких брать — справочник плюс статусы,
        // которые проверка списка нашла у тикетов. Последний выбор
        // запоминается в этом браузере.
        const custom = workflow.customStatus ? readCustomChoice(workflow) : null;
        const customBox = document.createElement('div');
        let renderCustom = () => {};
        if (custom) {
          customBox.style.cssText = 'margin-bottom:12px';
          body.appendChild(customBox);
          const listCss = [
            'border:1px solid #ccc', 'border-radius:4px', 'max-height:150px',
            'overflow:auto', 'padding:4px 6px', 'margin-bottom:10px',
          ].join(';');
          const inputCss = [
            'width:100%', 'box-sizing:border-box', 'font-size:13px', 'padding:6px 8px',
            'border:1px solid #ccc', 'border-radius:4px', 'margin-bottom:4px',
          ].join(';');
          const mkLabel = (text) => {
            const el = document.createElement('div');
            el.textContent = text;
            el.style.cssText = 'color:#333;margin-bottom:6px;font-weight:600';
            return el;
          };
          const targetFilter = document.createElement('input');
          targetFilter.type = 'text';
          targetFilter.placeholder = 'Поиск статуса…';
          targetFilter.style.cssText = inputCss;
          const targetSelect = document.createElement('select');
          targetSelect.className = 'bulk-approve-beta-custom-target';
          targetSelect.size = 6;
          targetSelect.style.cssText = 'width:100%;box-sizing:border-box;font-size:13px;margin-bottom:10px';
          const sourceFilter = document.createElement('input');
          sourceFilter.type = 'text';
          sourceFilter.placeholder = 'Поиск статуса…';
          sourceFilter.style.cssText = inputCss;
          const sourceList = document.createElement('div');
          sourceList.style.cssText = listCss;
          const directoryNote = document.createElement('div');
          directoryNote.style.cssText = 'color:#8a5a00;margin-bottom:8px;white-space:pre-wrap';
          const captureBtn = document.createElement('button');
          captureBtn.type = 'button';
          captureBtn.className = 'bulk-approve-beta-custom-capture';
          captureBtn.textContent = 'Подхватить список статусов';
          captureBtn.style.cssText = [
            'padding:6px 14px', 'border:1px solid #C2185B', 'border-radius:4px',
            'background:#fff', 'color:#C2185B', 'font-size:13px', 'cursor:pointer', 'margin-bottom:10px',
          ].join(';');

          customBox.appendChild(mkLabel('Какой статус выставить:'));
          customBox.appendChild(directoryNote);
          customBox.appendChild(captureBtn);
          customBox.appendChild(targetFilter);
          customBox.appendChild(targetSelect);
          customBox.appendChild(mkLabel('Из каких текущих статусов брать тикеты (остальные пропускаются):'));
          customBox.appendChild(sourceFilter);
          customBox.appendChild(sourceList);

          const matchesFilter = (name, filter) =>
            !filter.value.trim() || normStatusName(name).includes(normStatusName(filter.value));

          renderCustom = () => {
            const names = statusDirectoryNames();
            directoryNote.textContent =
              names.length === 0
                ? 'Список статусов сайта ещё не подхвачен. Нажми кнопку — скрипт откроет окно Edit ' +
                  'первого тикета на экране, запомнит список статусов и закроет окно, ничего не меняя.'
                : '';
            directoryNote.style.display = names.length === 0 ? 'block' : 'none';
            captureBtn.style.display = names.length === 0 ? 'inline-block' : 'none';

            targetSelect.innerHTML = '';
            names
              .filter((n) => matchesFilter(n, targetFilter) || n === custom.target)
              .forEach((n) => {
                const opt = document.createElement('option');
                opt.value = n;
                opt.textContent = n;
                opt.selected = n === custom.target;
                targetSelect.appendChild(opt);
              });

            // Исходные статусы: справочник, найденные у тикетов списка и уже
            // отмеченные — без повторов
            const seen = new Map();
            const addName = (n) => {
              if (n && !seen.has(normStatusName(n))) seen.set(normStatusName(n), n);
            };
            custom.sources.forEach(addName);
            precheckStatuses().forEach(addName);
            names.forEach(addName);
            sourceList.innerHTML = '';
            [...seen.values()]
              .sort((a, b) => a.localeCompare(b))
              .filter((n) => matchesFilter(n, sourceFilter) || custom.sources.includes(n))
              .forEach((n) => {
                const row = document.createElement('label');
                row.style.cssText = 'display:flex;gap:6px;align-items:center;cursor:pointer;font-size:13px';
                const box = document.createElement('input');
                box.type = 'checkbox';
                box.className = 'bulk-approve-beta-custom-source';
                box.value = n;
                box.checked = custom.sources.includes(n);
                box.addEventListener('change', () => {
                  custom.sources = box.checked
                    ? [...custom.sources, n]
                    : custom.sources.filter((x) => x !== n);
                  choiceChanged();
                });
                const text = document.createElement('span');
                text.textContent = n;
                row.appendChild(box);
                row.appendChild(text);
                sourceList.appendChild(row);
              });
            if (sourceList.childElementCount === 0) {
              sourceList.textContent = 'Пока нечего выбрать: вставь список или подхвати список статусов.';
            }
          };

          targetFilter.addEventListener('input', () => renderCustom());
          sourceFilter.addEventListener('input', () => renderCustom());
          targetSelect.addEventListener('change', () => {
            custom.target = targetSelect.value;
            choiceChanged();
          });
          captureBtn.addEventListener('click', async () => {
            if (captureBtn.disabled) return;
            captureBtn.disabled = true;
            captureBtn.textContent = 'Подхватываю…';
            const ok = await captureStatusDirectory();
            captureBtn.disabled = false;
            captureBtn.textContent = 'Подхватить список статусов';
            if (!ok) {
              directoryNote.textContent =
                'Не удалось подхватить список статусов. Выведи на экран хотя бы один тикет ' +
                '(или открой любой тикет через Edit и закрой его) и попробуй снова.';
              return;
            }
            renderCustom();
            refresh();
          });
        }

        // Текст для Inside comment (режим Sent for processing, с 0.29): один
        // на все тикеты. Последний введённый запоминается в этом браузере.
        let commentInput = null;
        if (workflow.appendComment || workflow.commentOptional) {
          const commentLabel = document.createElement('div');
          commentLabel.textContent =
            'Текст, который допишется в Inside comment каждого тикета ' +
            '(старый комментарий останется, новый текст пойдёт после « // »)' +
            (workflow.commentOptional ? ' — необязательно, пустое поле = комментарий не трогать:' : ':');
          commentLabel.style.cssText = 'color:#333;margin-bottom:6px;font-weight:600';
          body.appendChild(commentLabel);
          commentInput = document.createElement('input');
          commentInput.type = 'text';
          commentInput.className = 'bulk-approve-beta-comment-text';
          commentInput.value = readCommentDraft(workflow);
          commentInput.placeholder = workflow.commentOptional
            ? 'Можно оставить пустым'
            : 'Например: Sent for processing to the agent';
          commentInput.style.cssText = [
            'width:100%', 'box-sizing:border-box', 'font-size:14px', 'padding:8px',
            'border:1px solid #ccc', 'border-radius:4px', 'margin-bottom:12px',
          ].join(';');
          body.appendChild(commentInput);
        }

        const hint = document.createElement('div');
        hint.textContent = needsPairs
          ? 'Вставь список: Ticket ID и Transaction ID через табуляцию, по паре в строке. ' +
            'Можно вставить весь список целиком — скрипт возьмёт только те тикеты, ' +
            'которые сейчас на странице (или наберёт их сам, если включён автопилот).'
          : 'Вставь список Ticket ID — по одному номеру в строке, без других колонок. ' +
            'Скрипт обработает только эти тикеты. Если список не нужен, нажми ' +
            '«Запустить по экрану» — тогда всё как раньше.';
        hint.style.cssText = 'color:#555;margin-bottom:12px';
        body.appendChild(hint);

        const area = document.createElement('textarea');
        area.value = saved ? saved.text : '';
        area.rows = 12;
        area.placeholder = needsPairs
          ? '22708318\t23658907281\n22707583\t23658797989'
          : '22708318\n22707583';
        area.style.cssText = [
          'width:100%', 'box-sizing:border-box', 'font-family:Consolas,monospace',
          'font-size:13px', 'padding:8px', 'border:1px solid #ccc',
          'border-radius:4px', 'resize:vertical', 'white-space:pre',
        ].join(';');
        body.appendChild(area);

        // Автопилот. Включён по умолчанию: ради него этот режим и делался,
        // а ручная работа пачками остаётся запасным путём — например, если
        // оператору нужно прогнать только то, что он уже отобрал на экране
        // своими фильтрами.
        const missingControls = autopilotMissingControls();

        const autoRow = document.createElement('label');
        autoRow.style.cssText =
          'display:flex;gap:8px;align-items:flex-start;margin-top:12px;cursor:pointer';

        const autoBox = document.createElement('input');
        autoBox.type = 'checkbox';
        autoBox.className = 'bulk-approve-beta-autopilot';
        autoBox.checked = missingControls.length === 0;
        autoBox.disabled = missingControls.length > 0;
        autoBox.style.cssText = 'margin-top:3px;flex-shrink:0';

        const autoText = document.createElement('div');
        autoText.style.cssText = 'color:#333';
        autoText.textContent =
          missingControls.length > 0
            ? `Автопилот недоступен: на странице нет ${missingControls.join(' и ')}. ` +
              'Разверни блок Quick filters и открой это окно заново. Сейчас будут ' +
              'обработаны только тикеты, которые уже на экране.'
            : `Автопилот: подставлять тикеты из списка в фильтр страницы пачками ` +
              `по ${CONFIG.autopilotChunkSize} и нажимать Apply самому. ` +
              `Текущая выдача на экране будет заменена.`;

        autoRow.appendChild(autoBox);
        autoRow.appendChild(autoText);
        body.appendChild(autoRow);

        // Перезапись чужого номера. Только для режима с парами — в обычном
        // 225 скрипт Transaction ID не трогает вовсе. Выключена по умолчанию
        // и не запоминается: это единственное место, где скрипт стирает то,
        // что в тикете уже было, и включать его надо на каждый прогон заново.
        const overwriteBox = document.createElement('input');
        overwriteBox.type = 'checkbox';
        overwriteBox.className = 'bulk-approve-beta-overwrite-tx';
        overwriteBox.checked = false;
        overwriteBox.style.cssText = 'margin-top:3px;flex-shrink:0';

        const overwriteWarn = document.createElement('div');
        overwriteWarn.className = 'bulk-approve-beta-overwrite-warning';
        overwriteWarn.style.cssText =
          'display:none;margin:6px 0 0 24px;color:#B00020;font-weight:600';
        overwriteWarn.textContent =
          'Номер из списка заменит ЛЮБОЙ другой Transaction ID, который уже стоит в тикете. ' +
          'Включай, только если в списке точно правильные номера. Все замены будут в отчёте: ' +
          '«было → стало».';

        if (needsPairs) {
          const overwriteRow = document.createElement('label');
          overwriteRow.style.cssText =
            'display:flex;gap:8px;align-items:flex-start;margin-top:10px;cursor:pointer';
          const overwriteText = document.createElement('div');
          overwriteText.style.cssText = 'color:#333';
          overwriteText.textContent =
            'Переписывать Transaction ID, если в тикете стоит другой номер. ' +
            'Без галочки такие тикеты пропускаются и ничего в них не меняется.';
          overwriteRow.appendChild(overwriteBox);
          overwriteRow.appendChild(overwriteText);
          body.appendChild(overwriteRow);
          body.appendChild(overwriteWarn);
          overwriteBox.addEventListener('change', () => {
            overwriteWarn.style.display = overwriteBox.checked ? 'block' : 'none';
            // В итоге проверки подсказка про чужие номера зависит от галочки.
            // renderPrecheck объявлена ниже, но к первому клику уже есть.
            renderPrecheck();
          });
        }

        const status = document.createElement('div');
        status.style.cssText = 'margin-top:10px;white-space:pre-wrap';
        body.appendChild(status);

        // Проверка списка на сайте (с 0.16): только при автопилоте — без него
        // прогон берёт то, что оператор вывел на экран сам, и статус каждой
        // строки и так виден в таблице.
        const precheckBox = document.createElement('div');
        precheckBox.className = 'bulk-approve-beta-precheck';
        precheckBox.style.cssText =
          'margin-top:10px;white-space:pre-wrap;display:none;padding:8px 10px;' +
          'border-radius:4px;background:#f4f8fb;border:1px solid #d6e4ee';
        body.appendChild(precheckBox);

        const footer = document.createElement('div');
        footer.style.cssText =
          'padding:12px 20px;border-top:1px solid #eee;display:flex;gap:8px;' +
          'justify-content:flex-end;flex-shrink:0;flex-wrap:wrap';

        const resetBtn = document.createElement('button');
        resetBtn.textContent = 'Начать заново';
        resetBtn.title = 'Забыть сохранённый список, счётчики, отложенные дубли и выбывшие тикеты';
        resetBtn.style.cssText = [
          'padding:8px 16px', 'border:1px solid #bbb', 'border-radius:4px',
          'background:#f5f5f5', 'font-size:14px', 'cursor:pointer', 'margin-right:auto',
        ].join(';');

        const cancelBtn = document.createElement('button');
        cancelBtn.textContent = 'Отмена';
        cancelBtn.style.cssText = [
          'padding:8px 20px', 'border:1px solid #bbb', 'border-radius:4px',
          'background:#f5f5f5', 'font-size:14px', 'cursor:pointer',
        ].join(';');

        // Прежнее поведение обычного 225: взять то, что оператор уже вывел
        // на экран сам. Отдельной кнопкой, а не пустым списком, — чтобы
        // «запустить без списка» нельзя было сделать случайно.
        const screenBtn = document.createElement('button');
        screenBtn.className = 'bulk-approve-beta-run-screen';
        screenBtn.textContent = `Запустить по экрану (${rowsOnScreen})`;
        screenBtn.style.cssText = [
          'padding:8px 20px', 'border:1px solid #2ABFCF', 'border-radius:4px',
          'background:#fff', 'color:#1a8d99', 'font-size:14px', 'cursor:pointer',
        ].join(';');

        const runBtn = document.createElement('button');
        runBtn.textContent = 'Запустить по списку';
        runBtn.style.cssText = [
          'padding:8px 20px', 'border:none', 'border-radius:4px',
          'background:#2ABFCF', 'color:#fff', 'font-size:14px', 'cursor:pointer',
        ].join(';');

        footer.appendChild(resetBtn);
        footer.appendChild(cancelBtn);
        if (canRunByScreen) footer.appendChild(screenBtn);
        footer.appendChild(runBtn);

        let parsed = null;
        let lastBlocked = true;
        // Сам список разобран с ошибками — проверять на сайте нечего. Отдельно
        // от lastBlocked: невыбранный статус («Статус по списку») запуск
        // закрывает, а проверку списка — нет, по ней как раз и выбирают.
        let lastListBlocked = true;

        // status: idle | running | done | failed | expired | unavailable
        const precheck = { key: null, gen: 0, status: 'idle', progress: '', result: null, detail: '' };

        // Набор пар, который проверялся: сменится хоть один номер — проверка заново
        const precheckKeyFor = (ids) => ids.map((id) => `${id}:${parsed.pairs.get(id)}`).join(',');

        const updateRunButton = () => {
          const disabled =
            lastBlocked || precheck.status === 'running' || precheck.status === 'expired';
          runBtn.disabled = disabled;
          runBtn.style.opacity = disabled ? '0.5' : '1';
          runBtn.style.cursor = disabled ? 'default' : 'pointer';
          runBtn.title = precheck.status === 'running' ? 'Дождись конца проверки списка на сайте' : '';
        };

        const renderPrecheck = () => {
          if (precheck.status === 'idle') {
            precheckBox.style.display = 'none';
            precheckBox.textContent = '';
            return;
          }
          const lines = [];
          let color = '#1f3a4d';
          if (precheck.status === 'running') {
            lines.push(`Проверяю список на сайте… ${precheck.progress}`);
          } else if (precheck.status === 'unavailable') {
            lines.push('Проверка списка на сайте здесь недоступна — прогон пойдёт как раньше.');
            color = '#555';
          } else if (precheck.status === 'failed') {
            lines.push(`Проверка списка на сайте не удалась: ${precheck.detail}.`);
            lines.push('Прогон пойдёт как раньше — каждый тикет проверится, когда до него дойдёт очередь.');
            color = '#8a5a00';
          } else if (precheck.status === 'expired') {
            lines.push(`СЕССИЯ ИСТЕКЛА: ${precheck.detail}.`);
            lines.push(
              'Обнови страницу, войди заново и открой это окно снова. Запуск заблокирован: ' +
              'с истёкшей сессией сайт не сохранит ни одного тикета.'
            );
            color = '#B00020';
          } else if (precheck.status === 'done' && !precheck.result) {
            // «Статус по списку» без выбора: показываем, в каких статусах
            // тикеты списка, — по этому и выбирают, из каких брать
            const d = precheck.data;
            const found = d.ids.filter((id) => d.rows.has(id));
            lines.push(`Проверено на сайте: ${d.ids.length}, сайт нашёл: ${found.length}`);
            lines.push('Статусы тикетов из списка:');
            countByStatus(found.map((id) => ({ externalStatus: d.rows.get(id).externalStatus }))).forEach(
              ([name, count]) => lines.push(`  • ${name}: ${count}`)
            );
            lines.push('Выбери выше статус и отметь, из каких статусов брать тикеты.');
          } else if (precheck.status === 'done') {
            const r = precheck.result;
            lines.push(`Проверено на сайте: ${r.checked}`);
            lines.push(
              `  • к прогону (статус ${(effectiveWorkflow() || workflow).requiredExternalStatuses.join(' / ')}` +
                (workflow.requiredTicketType ? `, тип ${workflow.requiredTicketType}` : '') +
                `): ${r.ready.length}`
            );
            if (r.wrongStatus.length > 0) {
              lines.push(
                `  • другой ${workflow.requiredTicketType ? 'статус или тип тикета' : 'статус'} — ` +
                  `пропущу, не открывая: ${r.wrongStatus.length}`
              );
              const byStatus = countByStatus(r.wrongStatus);
              byStatus.slice(0, 5).forEach(([name, count]) => lines.push(`      ${name}: ${count}`));
              if (byStatus.length > 5) {
                const rest = byStatus.slice(5).reduce((sum, [, c]) => sum + c, 0);
                lines.push(`      прочие (${byStatus.length - 5} статусов): ${rest}`);
              }
            }
            if (r.notFound.length > 0) {
              lines.push(
                `  • сайт не нашёл по фильтру: ${r.notFound.length} — в этот прогон не пойдут, ` +
                'останутся в списке на следующий'
              );
              lines.push(
                `      ${r.notFound.slice(0, 10).join(', ')}` +
                (r.notFound.length > 10 ? ` … и ещё ${r.notFound.length - 10}` : '')
              );
            }
            if (r.duplicates.length > 0) {
              lines.push(
                `  • транзакция уже занята другим обращением: ${r.duplicates.length} — не открою, ` +
                'уйдут в блок дублей и в файл Excel'
              );
              r.duplicates.slice(0, 10).forEach((d) =>
                lines.push(`      ${d.ticketId} → ${d.transactionId} уже у обращения ${d.ownerTicketId}`)
              );
              if (r.duplicates.length > 10) lines.push(`      … и ещё ${r.duplicates.length - 10}`);
            }
            if (r.dupUnchecked > 0) {
              lines.push(
                `  • дубли проверить не удалось: ${r.dupUnchecked} — проверятся в окне Edit, как раньше`
              );
            }
            if (r.pairsMode && r.ready.length > 0) {
              lines.push(
                `Transaction ID у тикетов к прогону: пусто ${r.txEmpty}, тот же ${r.txSame}, ` +
                `другой ${r.txOther.length}`
              );
              if (r.txOther.length > 0) {
                r.txOther.slice(0, 10).forEach((t) =>
                  lines.push(`  ${t.ticketId}: в тикете ${t.current}, в списке ${t.wanted}`)
                );
                if (r.txOther.length > 10) lines.push(`  … и ещё ${r.txOther.length - 10}`);
                lines.push(
                  overwriteBox.checked
                    ? '  Галочка «Переписывать» включена — номер из списка заменит стоящий в тикете.'
                    : '  Без галочки «Переписывать Transaction ID» такие тикеты пропустятся.'
                );
              }
            }
            if (r.ready.length === 0) {
              lines.push('Прогонять нечего — запуск только запишет итог проверки в отчёт и память списка.');
            }
          }
          precheckBox.textContent = lines.join('\n');
          precheckBox.style.color = color;
          precheckBox.style.display = 'block';
        };

        const runPrecheck = async (gen, ids, pairs) => {
          const cancelled = () => settled || gen !== precheck.gen;
          try {
            if (!listRequestTemplate) {
              precheck.progress = '(нажимаю Apply на странице, чтобы подхватить запрос сайта)';
              renderPrecheck();
            }
            const hasTemplate = await ensureListRequestTemplate(cancelled);
            if (cancelled()) return;
            if (!hasTemplate) {
              precheck.status = 'failed';
              precheck.detail = 'не удалось подхватить запрос, которым страница грузит таблицу';
              return;
            }
            precheck.progress = `0 из ${ids.length}`;
            renderPrecheck();
            const res = await queryTicketsOnSite(ids, {
              isCancelled: cancelled,
              onProgress: (done, total) => {
                if (cancelled()) return;
                precheck.progress = `${done} из ${total}`;
                renderPrecheck();
              },
            });
            if (cancelled()) return;
            if (!res.ok) {
              precheck.status = res.expired ? 'expired' : 'failed';
              precheck.detail = res.expired
                ? `сайт вместо данных отвечает страницей входа (${res.detail})`
                : res.detail || 'неизвестная ошибка';
              return;
            }
            // Дубли — только в режиме пар и только для тикетов, в которые
            // прогон стал бы вписывать номер
            let dupChecks = null;
            const candidates = precheckDuplicateCandidates(workflow, ids, pairs, res.rows);
            if (candidates.length > 0) {
              precheck.progress = `— ищу дубли: 0 из ${candidates.length}`;
              renderPrecheck();
              const dupRes = await checkDuplicatesOnSite(candidates, {
                isCancelled: cancelled,
                onProgress: (done, total) => {
                  if (cancelled()) return;
                  precheck.progress = `— ищу дубли: ${done} из ${total}`;
                  renderPrecheck();
                },
              });
              if (cancelled()) return;
              if (!dupRes.ok && dupRes.expired) {
                precheck.status = 'expired';
                precheck.detail = `сайт вместо данных отвечает страницей входа (${dupRes.detail})`;
                return;
              }
              dupChecks = dupRes.ok ? dupRes.results : new Map();
            } else if (workflow.fillTransactionIdFromList) {
              dupChecks = new Map();
            }
            precheck.data = { ids, pairs, rows: res.rows, dupChecks };
            recomputePrecheck();
            precheck.status = 'done';
            window.__bulkApprovePrecheck = precheck.result;
          } catch (e) {
            console.warn('[BulkApproveBETA] Проверка списка на сайте упала:', e);
            if (!cancelled()) {
              precheck.status = 'failed';
              precheck.detail = String((e && e.message) || e);
            }
          } finally {
            // refresh, а не только блок проверки: строка «Автопилот прогонит»
            // выше считается по итогу проверки
            if (!cancelled()) {
              // Статусы тикетов списка — в выбор «из каких брать»
              renderCustom();
              refresh();
            }
          }
        };

        // Проверка запускается сама, как только список разобран без ошибок,
        // и перезапускается, только если изменился набор пар.
        const updatePrecheck = (remainingIds) => {
          const wanted =
            !lastListBlocked && autoBox.checked && !autoBox.disabled && remainingIds.length > 0;
          if (!wanted) {
            if (precheck.key !== null || precheck.status !== 'idle') {
              precheck.gen++;
              precheck.key = null;
              precheck.status = 'idle';
              precheck.result = null;
              precheck.data = null;
            }
            renderPrecheck();
            return;
          }
          const key = precheckKeyFor(remainingIds);
          if (key === precheck.key) {
            renderPrecheck();
            return;
          }
          precheck.key = key;
          precheck.gen++;
          precheck.result = null;
          precheck.data = null;
          precheck.detail = '';
          if (!siteQueryAvailable()) {
            precheck.status = 'unavailable';
            renderPrecheck();
            return;
          }
          precheck.status = 'running';
          precheck.progress = '';
          renderPrecheck();
          runPrecheck(precheck.gen, remainingIds.slice(), new Map(parsed.pairs));
        };

        // Тот же список, что лежит в памяти? Счётчики обработанного имеют
        // смысл только для него, и от этого же зависит, сколько тикетов
        // реально осталось прогнать.
        const savedFingerprintOf = (p) =>
          saved
            ? listFingerprint(parseListForWorkflow(workflow, saved.text).pairs) ===
                listFingerprint(p) && (saved.customKey || '') === customKey()
            : false;

        const refresh = () => {
          parsed = parseListForWorkflow(workflow, area.value);
          const lines = [];
          const sameAsSaved = savedFingerprintOf(parsed.pairs);
          const doneIds = new Set(sameAsSaved ? saved.done : []);
          // Отложенные дубли повторно не прогоняются — в «осталось» их нет
          const parkedIds = new Set(
            sameAsSaved
              ? [...saved.duplicates, ...saved.dropped].map((d) => d.ticketId)
              : []
          );
          const remainingIds = [...parsed.pairs.keys()].filter(
            (id) => !doneIds.has(id) && !parkedIds.has(id)
          );
          const remainingCount = remainingIds.length;

          lines.push(needsPairs
            ? `Распознано пар: ${parsed.pairs.size}`
            : `Распознано номеров: ${parsed.pairs.size}`);

          if (parsed.duplicates > 0) {
            lines.push(`Повторов в списке: ${parsed.duplicates} — схлопнул.`);
          }

          if (saved && (saved.done.length > 0 || saved.duplicates.length > 0 || saved.dropped.length > 0)) {
            if (sameAsSaved) {
              lines.push(
                `В памяти: обработано ${saved.done.length}, ` +
                `с проблемами ${saved.needsAttention.length}, ` +
                (saved.duplicates.length > 0
                  ? `отложено дублей ${saved.duplicates.length} (повторно не прогоняются), `
                  : '') +
                (saved.dropped.length > 0
                  ? `выбыло (сменился статус) ${saved.dropped.length}, `
                  : '') +
                `осталось ${remainingCount}`
              );
            } else {
              lines.push('Список изменился — счётчики обработанного сброшены.');
            }
          }

          if (autoBox.checked && remainingCount > 0) {
            // После проверки на сайте — сколько реально пойдёт в пачки
            const checked =
              precheck.status === 'done' && precheck.key === precheckKeyFor(remainingIds);
            const toRun = checked && precheck.result ? precheck.result.ready.length : remainingCount;
            const chunkCount = Math.ceil(toRun / CONFIG.autopilotChunkSize);
            lines.push(
              toRun === 0
                ? 'Автопилот: по итогам проверки на сайте прогонять нечего.'
                : `Автопилот прогонит ${toRun} ${pluralRu(toRun, 'тикет', 'тикета', 'тикетов')} ` +
                  (chunkCount === 1
                    ? 'одной пачкой'
                    : `за ${chunkCount} ${pluralRu(chunkCount, 'пачку', 'пачки', 'пачек')}`) +
                  (checked ? ' (по итогам проверки на сайте).' : '.')
            );
          }

          if (parsed.badLines.length > 0) {
            lines.push('');
            lines.push(`Не разобрал строк: ${parsed.badLines.length}`);
            parsed.badLines.slice(0, 10).forEach((b) => {
              lines.push(`  строка ${b.line}: ${b.why} — «${b.text}»`);
            });
            if (parsed.badLines.length > 10) {
              lines.push(`  … и ещё ${parsed.badLines.length - 10}`);
            }
            lines.push('Если первая строка — заголовок таблицы, её нужно убрать.');
          }

          if (parsed.duplicateTickets.length > 0) {
            lines.push('');
            lines.push('Один тикет с РАЗНЫМИ транзакциями — так нельзя:');
            parsed.duplicateTickets.slice(0, 10).forEach((d) => {
              lines.push(`  ${d.ticketId}: ${d.values.join(' и ')}`);
            });
          }

          if (parsed.duplicateTransactions.length > 0) {
            lines.push('');
            lines.push('Одна транзакция у РАЗНЫХ тикетов — так нельзя:');
            parsed.duplicateTransactions.slice(0, 10).forEach((d) => {
              lines.push(`  ${d.transactionId}: тикеты ${d.tickets.join(', ')}`);
            });
          }

          const commentMissing =
            !!commentInput && !workflow.commentOptional && commentText() === '';
          if (commentMissing) {
            lines.push('');
            lines.push('Впиши текст для Inside comment — без него запуск закрыт.');
          }
          const choiceProblem = customChoiceProblem();
          if (choiceProblem) {
            lines.push('');
            lines.push(choiceProblem);
          }

          const blocked =
            commentMissing ||
            !!choiceProblem ||
            parsed.pairs.size === 0 ||
            parsed.badLines.length > 0 ||
            parsed.duplicateTickets.length > 0 ||
            parsed.duplicateTransactions.length > 0;

          status.textContent = lines.join('\n');
          status.style.color =
            blocked && (parsed.pairs.size > 0 || commentMissing || !!choiceProblem) ? '#B00020' : '#555';
          lastBlocked = blocked;
          lastListBlocked =
            parsed.pairs.size === 0 ||
            parsed.badLines.length > 0 ||
            parsed.duplicateTickets.length > 0 ||
            parsed.duplicateTransactions.length > 0;
          updatePrecheck(remainingIds);
          updateRunButton();

          // По экрану запускать нечего, если экран пуст (или не задан текст комментария)
          const screenOff = rowsOnScreen === 0 || commentMissing || !!choiceProblem;
          screenBtn.disabled = screenOff;
          screenBtn.style.opacity = screenOff ? '0.5' : '1';
          screenBtn.style.cursor = screenOff ? 'default' : 'pointer';
        };

        // Текст комментария — одной строкой, без пробелов по краям
        const commentText = () =>
          commentInput ? commentInput.value.replace(/\s+/g, ' ').trim() : '';

        // Рабочий режим с учётом выбора в окне; null — выбор ещё не сделан
        function effectiveWorkflow() {
          if (!custom) return workflow;
          if (customChoiceProblem()) return null;
          return buildCustomWorkflow(workflow, { ...custom, comment: commentText() });
        }
        function customChoiceProblem() {
          if (!custom) return null;
          if (!custom.target) return 'Выбери статус, который выставить.';
          if (statusIdsByName(custom.target).length === 0) {
            return `Статуса "${custom.target}" нет в списке статусов сайта — выбери другой.`;
          }
          if (custom.sources.length === 0) return 'Отметь хотя бы один статус, из которого брать тикеты.';
          if (custom.sources.some((src) => normalizeExternalStatus(src) === normalizeExternalStatus(custom.target))) {
            return 'Статус, который выставить, не может быть среди статусов, из которых брать.';
          }
          return null;
        }
        function customKey() {
          return custom ? `${custom.target}|${custom.sources.slice().sort().join('|')}` : '';
        }
        // Статусы тикетов, которые нашла проверка списка
        function precheckStatuses() {
          const d = precheck.data;
          if (!d) return [];
          return [...new Set(d.ids.filter((id) => d.rows.has(id)).map((id) => d.rows.get(id).externalStatus))];
        }
        function recomputePrecheck() {
          const d = precheck.data;
          const wf = effectiveWorkflow();
          precheck.result = d && wf ? summarizePrecheck(wf, d.ids, d.pairs, d.rows, d.dupChecks) : null;
          window.__bulkApprovePrecheck = precheck.result;
        }
        function choiceChanged() {
          writeCustomChoice(workflow, custom);
          recomputePrecheck();
          renderCustom();
          renderPlan();
          renderPrecheck();
          refresh();
        }

        area.addEventListener('input', refresh);
        autoBox.addEventListener('change', refresh);
        if (commentInput) {
          commentInput.addEventListener('input', () => {
            renderPlan();
            refresh();
          });
        }
        renderCustom();
        renderPlan();
        refresh();

        resetBtn.addEventListener('click', () => {
          clearListStorage(storageKey);
          area.value = '';
          refresh();
        });
        cancelBtn.addEventListener('click', () => finish(null));
        screenBtn.addEventListener('click', () => {
          if (screenBtn.disabled) return;
          if (commentInput) writeCommentDraft(workflow, commentText());
          finish({
            pairs: null, state: null, autopilot: false, overwriteTx: false,
            commentText: commentText(),
            custom: custom ? { target: custom.target, sources: custom.sources.slice() } : null,
          });
        });
        runBtn.addEventListener('click', () => {
          if (runBtn.disabled) return;
          const text = area.value;
          // Счётчики имеют смысл только для того же самого списка
          const keep = savedFingerprintOf(parsed.pairs);
          const state = {
            savedAt: Date.now(),
            text,
            done: keep ? saved.done.slice() : [],
            needsAttention: keep ? saved.needsAttention.slice() : [],
            duplicates: keep ? saved.duplicates.slice() : [],
            dropped: keep ? saved.dropped.slice() : [],
            results: keep ? { ...saved.results } : {},
            notShown: keep ? saved.notShown.slice() : [],
            runs: keep ? saved.runs : 0,
            customKey: customKey(),
          };
          writeListStorage(storageKey, state);
          if (commentInput) writeCommentDraft(workflow, commentText());
          finish({
            commentText: commentText(),
            custom: custom ? { target: custom.target, sources: custom.sources.slice() } : null,
            pairs: parsed.pairs,
            state,
            autopilot: autoBox.checked && !autoBox.disabled,
            overwriteTx: needsPairs && overwriteBox.checked,
            precheck: precheck.status === 'done' ? precheck.result : null,
          });
        });

        onKey = (e) => {
          if (e.key === 'Escape') finish(null);
        };
        document.addEventListener('keydown', onKey);
        overlay.addEventListener('click', (e) => {
          if (e.target === overlay) finish(null);
        });

        panel.appendChild(body);
        panel.appendChild(footer);
        overlay.appendChild(panel);
        document.body.appendChild(overlay);
        area.focus();
      } catch (e) {
        console.error('[BulkApproveBETA] Не удалось показать окно ввода списка:', e);
        alert(
          'Не удалось показать окно ввода списка — подробности в консоли (F12). Прогон не начат.'
        );
        finish(null);
      }
    });
  }

  // ------------------------------------------------------------------
  // СЧЁТЧИК ПРОГРЕССА.
  //
  // Прогон сотни тикетов идёт больше десяти минут, и почти всё это время
  // скрипт просто ждёт сайт. Без панели единственный признак жизни — строки
  // в консоли, и отличить «работает» от «завис» невозможно.
  // ------------------------------------------------------------------
  const progressState = {
    visible: false,
    title: '',
    index: 0,
    total: 0,
    ticketId: '',
    ok: 0,
    skipped: 0,
    failed: 0,
    action: '',
    listLine: '',
    chunkLine: '',
  };
  let progressBox = null;

  function setProgress(patch) {
    Object.assign(progressState, patch);
    renderProgress();
  }

  function renderProgress() {
    try {
      if (!progressState.visible) {
        if (progressBox) progressBox.style.display = 'none';
        return;
      }
      if (!progressBox) {
        progressBox = document.createElement('div');
        progressBox.id = 'bulk-approve-beta-progress';
        progressBox.style.cssText = [
          'position:fixed', 'right:20px', 'bottom:150px', 'z-index:999998',
          'background:rgba(28,28,30,.92)', 'color:#fff', 'padding:10px 14px',
          'border-radius:8px', 'font-family:system-ui,Arial,sans-serif',
          'font-size:13px', 'line-height:1.5', 'max-width:340px',
          'box-shadow:0 4px 12px rgba(0,0,0,.25)', 'pointer-events:none',
          'white-space:pre-wrap',
        ].join(';');
        document.body.appendChild(progressBox);
      }
      progressBox.style.display = 'block';

      const lines = [progressState.title];
      if (progressState.chunkLine) lines.push(progressState.chunkLine);
      lines.push(
        `Тикет ${progressState.index} из ${progressState.total}` +
        (progressState.ticketId ? ` · ${progressState.ticketId}` : '')
      );
      lines.push(
        `успешно ${progressState.ok} · пропущено ${progressState.skipped} · ошибок ${progressState.failed}`
      );
      if (progressState.listLine) lines.push(progressState.listLine);
      if (progressState.action) lines.push(`${progressState.action}…`);
      progressBox.textContent = lines.join('\n');
    } catch (e) {
      /* панель — удобство, ронять из-за неё прогон нельзя */
    }
  }

  function hideProgress() {
    progressState.visible = false;
    renderProgress();
  }

  // Одна колодка «подпись + поле + кнопка Скопировать». Блоков в окне может
  // быть несколько: в режиме по списку копировать надо и оставшиеся Ticket ID
  // для следующей пачки, и проблемные тикеты, и таблицу для учёта.
  function appendCopyBlock(body, block) {
    const label = document.createElement('div');
    label.textContent = block.label;
    label.style.cssText = 'margin:18px 0 6px;font-weight:600';
    body.appendChild(label);

    const area = document.createElement('textarea');
    area.className = 'bulk-approve-beta-report-copy';
    area.readOnly = true;
    area.value = block.text;
    area.rows = Math.min(block.text.split('\n').length + 1, 12);
    area.style.cssText = [
      'width:100%', 'box-sizing:border-box', 'font-family:Consolas,monospace',
      'font-size:13px', 'padding:8px', 'border:1px solid #ccc',
      'border-radius:4px', 'resize:vertical', 'white-space:pre',
    ].join(';');
    area.addEventListener('focus', () => area.select());
    body.appendChild(area);

    const copyBtn = document.createElement('button');
    copyBtn.textContent = 'Скопировать';
    copyBtn.style.cssText = [
      'margin-top:8px', 'padding:8px 16px', 'border:none',
      'border-radius:4px', 'background:#2ABFCF', 'color:#fff',
      'font-size:14px', 'cursor:pointer',
    ].join(';');
    copyBtn.addEventListener('click', async () => {
      // Выделяем в любом случае: даже если запись в буфер не пройдёт,
      // человек сможет нажать Ctrl+C сам.
      area.focus();
      area.select();
      let ok = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(block.text);
          ok = true;
        }
      } catch (e) {
        ok = false;
      }
      if (!ok) {
        try {
          ok = document.execCommand('copy');
        } catch (e) {
          ok = false;
        }
      }
      copyBtn.textContent = ok ? 'Скопировано ✓' : 'Выделено — нажми Ctrl+C';
      copyBtn.style.background = ok ? '#3BA55D' : '#E0A030';
      setTimeout(() => {
        copyBtn.textContent = 'Скопировать';
        copyBtn.style.background = '#2ABFCF';
      }, 2500);
    });
    body.appendChild(copyBtn);
  }

  // ------------------------------------------------------------------
  // ФАЙЛ EXCEL С ДУБЛЯМИ.
  //
  // Дубли разбирают руками, и удобнее всего — в таблице: на каждый дубль два
  // Ticket ID друг под другом (наш тикет, затем обращение, у которого эта
  // транзакция уже есть), а справа — их общий Transaction ID в объединённой
  // ячейке.
  //
  // Файл .xlsx собирается здесь же, без сторонних библиотек: это zip из
  // нескольких XML. Тянуть библиотеку с CDN ради одной таблицы — лишняя
  // зависимость и лишний чужой код на странице с платёжными данными.
  // ------------------------------------------------------------------
  const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // Zip без сжатия (method 0 — «stored»). Excel такие открывает без вопросов,
  // а писать deflate руками ради файла в десятки килобайт незачем.
  function buildZip(files) {
    const enc = new TextEncoder();
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const chunks = [];
    const central = [];
    let offset = 0;

    files.forEach(({ name, text }) => {
      const nameBytes = enc.encode(name);
      const data = enc.encode(text);
      const crc = crc32(data);

      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // имена в UTF-8
      local.setUint16(8, 0, true);
      local.setUint16(10, dosTime, true);
      local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, nameBytes.length, true);
      local.setUint16(28, 0, true);
      chunks.push(new Uint8Array(local.buffer), nameBytes, data);

      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true);
      entry.setUint16(4, 20, true);
      entry.setUint16(6, 20, true);
      entry.setUint16(8, 0x0800, true);
      entry.setUint16(10, 0, true);
      entry.setUint16(12, dosTime, true);
      entry.setUint16(14, dosDate, true);
      entry.setUint32(16, crc, true);
      entry.setUint32(20, data.length, true);
      entry.setUint32(24, data.length, true);
      entry.setUint16(28, nameBytes.length, true);
      entry.setUint32(42, offset, true);
      central.push(new Uint8Array(entry.buffer), nameBytes);

      offset += 30 + nameBytes.length + data.length;
    });

    const centralSize = central.reduce((sum, part) => sum + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);

    return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }

  function xmlEscape(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Номера, состоящие только из цифр, пишем числом с форматом «0»: так Excel
  // не ставит зелёные треугольники «число как текст» и не превращает длинный
  // номер в 2,39E+10. Дольше 15 цифр Excel число не удержит — такое и всё
  // нецифровое пишем текстом. Номер с ведущим нулём (кошельки вида
  // 01080969968) тоже текстом: числом он потерял бы этот ноль.
  function xlsxCell(ref, value, style) {
    // Формула с уже посчитанным значением: { f: 'SUM(B2:B3)', v: 5 } — Excel
    // покажет число сразу и пересчитает, если строки на листе поправят
    if (value && typeof value === 'object' && 'f' in value) {
      return `<c r="${ref}" s="${style.number}"><f>${xmlEscape(value.f)}</f><v>${Number(value.v) || 0}</v></c>`;
    }
    const v = value == null ? '' : String(value);
    if (v === '') return `<c r="${ref}" s="${style.text}"/>`;
    if (/^(0|[1-9]\d{0,14})$/.test(v)) return `<c r="${ref}" s="${style.number}"><v>${v}</v></c>`;
    // Текст из тикета (комментарии) может нести служебные символы, которых
    // XML не допускает: с ними Excel не откроет файл вовсе. Выкидываем их и
    // режем по пределу ячейки Excel (32 767 символов).
    const clean = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').slice(0, 32767);
    // Пробелы по краям и переносы строк Excel сохраняет только с этой пометкой
    const keep = /^\s|\s$|\n/.test(clean) ? ' xml:space="preserve"' : '';
    return `<c r="${ref}" s="${style.text}" t="inlineStr"><is><t${keep}>${xmlEscape(clean)}</t></is></c>`;
  }

  // Один лист: шапка, затем по две строки на дубль. Колонка A — наш тикет и
  // тикет-владелец транзакции, колонка B — Transaction ID, объединённый на
  // обе строки.
  function buildDuplicatesXlsx(records) {
    const style = { header: 1, number: 2, text: 3, merged: 4, mergedText: 5 };
    const rows = [
      `<row r="1">${xlsxCell('A1', 'Ticket ID', { text: style.header })}` +
        `${xlsxCell('B1', 'Transaction ID', { text: style.header })}</row>`,
    ];
    const merges = [];
    records.forEach((d, i) => {
      const top = 2 + i * 2;
      const bottom = top + 1;
      rows.push(
        `<row r="${top}">${xlsxCell(`A${top}`, d.ticketId, style)}` +
          `${xlsxCell(`B${top}`, d.transactionId, { number: style.merged, text: style.mergedText })}</row>`
      );
      rows.push(
        `<row r="${bottom}">${xlsxCell(`A${bottom}`, d.ownerTicketId || '', style)}` +
          `${xlsxCell(`B${bottom}`, '', { text: style.mergedText })}</row>`
      );
      merges.push(`<mergeCell ref="B${top}:B${bottom}"/>`);
    });

    const sheet =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<cols><col min="1" max="1" width="16" customWidth="1"/><col min="2" max="2" width="20" customWidth="1"/></cols>' +
      `<sheetData>${rows.join('')}</sheetData>` +
      (merges.length > 0 ? `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` : '') +
      '</worksheet>';

    // Стили: 0 — по умолчанию, 1 — шапка, 2/3 — число/текст с рамкой,
    // 4/5 — то же, выровненное по центру (объединённая ячейка).
    const styles =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="6">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>' +
      '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>' +
      '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
      '</cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>';

    return buildZip([
      {
        name: '[Content_Types].xml',
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
          '</Types>',
      },
      {
        name: '_rels/.rels',
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>',
      },
      {
        name: 'xl/workbook.xml',
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
          'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<sheets><sheet name="Дубли" sheetId="1" r:id="rId1"/></sheets></workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
          '</Relationships>',
      },
      { name: 'xl/worksheets/sheet1.xml', text: sheet },
      { name: 'xl/styles.xml', text: styles },
    ]);
  }

  // Буква колонки Excel по номеру с нуля: 0 → A, 25 → Z, 26 → AA
  function xlsxColumn(n) {
    let out = '';
    for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) {
      out = String.fromCharCode(65 + ((i - 1) % 26)) + out;
    }
    return out;
  }

  // Имя листа по правилам Excel: до 31 символа, без []:*?/\ и уникальное
  function xlsxSheetNames(names) {
    const used = new Set();
    return names.map((raw) => {
      const base = (String(raw || '').replace(/[\[\]:*?\/\\]/g, ' ').replace(/\s+/g, ' ').trim() || 'Без страны')
        .slice(0, 31)
        .replace(/^'+|'+$/g, '') || 'Лист';
      let name = base;
      for (let k = 2; used.has(name.toLowerCase()); k++) {
        const tail = ` (${k})`;
        name = base.slice(0, 31 - tail.length) + tail;
      }
      used.add(name.toLowerCase());
      return name;
    });
  }

  // Книга из нескольких листов: [{ name, header: [...], widths: [...], rows: [[...], ...],
  // side? }]. Шапка жирная и закреплена, на основной таблице автофильтр. Стили —
  // как у файла дублей.
  //
  // boldRows — номера строк rows (с нуля), которые пишутся жирным (итоги);
  // noFilter — лист без автофильтра (лист «Итоги»).
  //
  // side — таблица справа от основной через один пустой столбец (сводка):
  // { header: [...], widths: [...], rows: [[...]], boldLastRow? }. Её строки идут
  // в те же строки листа, что и основная таблица, начиная с шапки.
  function buildSheetsXlsx(sheets) {
    const style = { header: 1, number: 2, text: 3 };
    const boldStyle = { text: style.header, number: 4 };
    const names = xlsxSheetNames(sheets.map((sh) => sh.name));
    const sheetXml = sheets.map((sh) => {
      const lastCol = xlsxColumn(Math.max(0, sh.header.length - 1));
      const side = sh.side || null;
      const sideStart = sh.header.length + 1; // один пустой столбец между таблицами
      const sideCells = (values, r, isHeader, isBold) =>
        values
          .map((v, c) =>
            xlsxCell(`${xlsxColumn(sideStart + c)}${r}`, v, isHeader || (isBold && typeof v !== 'object')
              ? { text: style.header, number: style.number }
              : style)
          )
          .join('');
      const total = Math.max(sh.rows.length, side ? side.rows.length : 0);
      const rows = [
        `<row r="1">${sh.header.map((h, c) => xlsxCell(`${xlsxColumn(c)}1`, h, { text: style.header })).join('')}` +
          (side ? sideCells(side.header, 1, true) : '') +
          '</row>',
      ];
      for (let i = 0; i < total; i++) {
        const r = i + 2;
        const rowStyle = sh.boldRows && sh.boldRows.includes(i) ? boldStyle : style;
        const main = sh.rows[i] ? sh.rows[i].map((v, c) => xlsxCell(`${xlsxColumn(c)}${r}`, v, rowStyle)).join('') : '';
        const extra =
          side && side.rows[i]
            ? sideCells(side.rows[i], r, false, side.boldLastRow && i === side.rows.length - 1)
            : '';
        rows.push(`<row r="${r}">${main}${extra}</row>`);
      }
      const widths = [...(sh.widths || [])];
      if (side) {
        while (widths.length < sideStart) widths.push(4);
        (side.widths || []).forEach((w) => widths.push(w));
      }
      const cols = widths
        .map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`)
        .join('');
      return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
        (cols ? `<cols>${cols}</cols>` : '') +
        `<sheetData>${rows.join('')}</sheetData>` +
        (sh.noFilter ? '' : `<autoFilter ref="A1:${lastCol}${sh.rows.length + 1}"/>`) +
        '</worksheet>'
      );
    });
    const styles =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="5">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>' +
      '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>' +
      '<xf numFmtId="1" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>' +
      '</cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>';
    const ws = (i) => `xl/worksheets/sheet${i + 1}.xml`;
    return buildZip([
      {
        name: '[Content_Types].xml',
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          sheets
            .map((_, i) => `<Override PartName="/${ws(i)}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
            .join('') +
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
          '</Types>',
      },
      {
        name: '_rels/.rels',
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>',
      },
      {
        name: 'xl/workbook.xml',
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
          'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
          names.map((n, i) => `<sheet name="${xmlEscape(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
          '</sheets>' +
          // Автофильтру Excel нужно скрытое имя на каждом листе
          '<definedNames>' +
          sheets
            .map(
              (sh, i) =>
                sh.noFilter ? '' :
                `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">` +
                `'${xmlEscape(names[i].replace(/'/g, "''"))}'!$A$1:$${xlsxColumn(Math.max(0, sh.header.length - 1))}$${sh.rows.length + 1}` +
                '</definedName>'
            )
            .join('') +
          '</definedNames></workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          sheets
            .map(
              (_, i) =>
                `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
            )
            .join('') +
          `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          '</Relationships>',
      },
      ...sheetXml.map((text, i) => ({ name: ws(i), text })),
      { name: 'xl/styles.xml', text: styles },
    ]);
  }

  function stampedFileName(prefix) {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return (
      `${prefix}_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
      `_${pad(d.getHours())}-${pad(d.getMinutes())}.xlsx`
    );
  }

  function duplicatesFileName() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return (
      `dubli-tranzakcij_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
      `_${pad(d.getHours())}-${pad(d.getMinutes())}.xlsx`
    );
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Сразу отзывать нельзя: часть браузеров ещё не успела начать загрузку
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // ------------------------------------------------------------------
  // ПРОВЕРКА AGENT'S FILES (с 0.20).
  //
  // Отдельная кнопка, которая только ЧИТАЕТ: по списку Ticket ID (или по
  // тикетам на экране) спрашивает сайт тем же запросом списка, что и
  // проверка до прогона, и делит тикеты на «Agent's files пусто» и
  // «заполнено». Окна Edit не открываются, в тикетах ничего не меняется,
  // память списков прогонов не трогается.
  // ------------------------------------------------------------------

  // Что лежит в колонке Agent's files (documentsExternal). Сайт отдаёт её
  // HTML-ссылками на файлы, как соседнюю колонку файлов поддержки; на случай
  // другого вида понимаем и JSON-массив, и просто текст.
  function parseAgentFiles(raw) {
    if (raw === undefined) return { state: 'missing', count: 0, names: [] };
    const text = String(raw).trim();
    if (text === '' || text === '[]' || text.toLowerCase() === 'null') {
      return { state: 'empty', count: 0, names: [] };
    }
    const baseName = (v) => String(v).split('/').pop().trim();
    if (text.startsWith('[')) {
      try {
        const list = JSON.parse(text);
        if (Array.isArray(list)) {
          const names = list.map((x) => baseName(typeof x === 'string' ? x : JSON.stringify(x))).filter(Boolean);
          return names.length > 0
            ? { state: 'filled', count: names.length, names }
            : { state: 'empty', count: 0, names: [] };
        }
      } catch (e) {
        /* не JSON — разбираем как HTML/текст ниже */
      }
    }
    const anchors = text.match(/<a\b[\s\S]*?<\/a>/gi) || [];
    if (anchors.length > 0) {
      const names = anchors.map((a) => baseName(a.replace(/<[^>]*>/g, ''))).filter(Boolean);
      return { state: 'filled', count: anchors.length, names };
    }
    const plain = text.replace(/<[^>]*>/g, '').trim();
    return plain === ''
      ? { state: 'empty', count: 0, names: [] }
      : { state: 'filled', count: 1, names: [baseName(plain)] };
  }

  // Окно проверки: список Ticket ID или «по экрану», ход проверки, ошибки.
  // Закрывается само, когда готов отчёт. Общее у двух кнопок, которые только
  // читают: проверки Agent's files (с 0.20) и состояния тикетов (с 0.30) —
  // у них свои заголовок, подсказка и отчёт.
  function runAgentFilesCheck() {
    runSiteCheck({
      title: "Проверка Agent's files",
      hint:
        "Скрипт только читает: спросит сайт о каждом тикете и разделит их на «Agent's files пусто» " +
        'и «заполнено». Окна Edit не открываются, в тикетах ничего не меняется. Вставь список ' +
        'Ticket ID — по одному в строке — или проверь тикеты, которые сейчас на экране.',
      logName: "Проверка Agent's files",
      onDone: showAgentFilesReport,
    });
  }

  function runTicketStateCheck() {
    runSiteCheck({
      title: 'Состояние тикетов',
      hint:
        'Скрипт только читает: спросит сайт о каждом тикете и покажет его текущее состояние — ' +
        'External Status, Transaction ID, Inside comment, User ID, ГЕО, реферала, ' +
        'агента, субагента, Date of ticket update (последняя запись истории) и последнего pay_mena в колонке Admin истории с его командой, должностью и ФИО из Confluence — с файлом Excel. Окна Edit не открываются, в тикетах ничего не меняется. Вставь список ' +
        'Ticket ID — по одному в строке — или проверь тикеты, которые сейчас на экране.',
      logName: 'Состояние тикетов',
      onDone: showTicketStateReport,
      withHistory: true,
    });
  }

  function runSiteCheck({ title: titleText, hint: hintText, logName, onDone, withHistory = false }) {
    if (state.isRunning) return;
    // Номера тикетов с экрана читаются по карте колонок — она должна быть свежей
    refreshColumnIndexMap();
    const existing = document.querySelector('.bulk-approve-beta-check-overlay');
    if (existing) existing.remove();

    let busy = false;
    let closed = false;
    const overlay = document.createElement('div');
    // Не .modal_wrap и не .swal2-popup — см. окно ввода списка
    overlay.className = 'bulk-approve-beta-check-overlay';
    overlay.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:2147483600',
      'background:rgba(0,0,0,.5)', 'display:flex',
      'align-items:center', 'justify-content:center', 'padding:20px',
    ].join(';');
    const panel = document.createElement('div');
    panel.style.cssText = [
      'background:#fff', 'color:#222', 'border-radius:8px',
      'box-shadow:0 10px 40px rgba(0,0,0,.35)', 'max-width:640px', 'width:100%',
      'max-height:90vh', 'display:flex', 'flex-direction:column',
      'font-family:system-ui,Arial,sans-serif', 'font-size:14px', 'line-height:1.45',
    ].join(';');
    const body = document.createElement('div');
    body.style.cssText = 'padding:18px 20px;overflow:auto;flex:1';
    const title = document.createElement('div');
    title.textContent = titleText;
    title.style.cssText = 'font-weight:600;font-size:16px;margin-bottom:6px';
    const hint = document.createElement('div');
    hint.style.cssText = 'color:#555;margin-bottom:10px';
    hint.textContent = hintText;
    const area = document.createElement('textarea');
    area.rows = 10;
    area.placeholder = '22708318\n22707583';
    area.style.cssText = [
      'width:100%', 'box-sizing:border-box', 'font-family:Consolas,monospace',
      'font-size:13px', 'padding:8px', 'border:1px solid #ccc', 'border-radius:4px',
      'resize:vertical', 'white-space:pre',
    ].join(';');
    const status = document.createElement('div');
    status.className = 'bulk-approve-beta-check-status';
    status.style.cssText = 'margin-top:10px;white-space:pre-wrap;color:#555';
    body.appendChild(title);
    body.appendChild(hint);
    body.appendChild(area);
    body.appendChild(status);

    const footer = document.createElement('div');
    footer.style.cssText =
      'padding:12px 20px;border-top:1px solid #eee;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap';
    const mkBtn = (text, primary) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.style.cssText = [
        'padding:8px 18px', 'border-radius:4px', 'font-size:14px', 'cursor:pointer',
        primary ? 'border:none;background:#6A5ACD;color:#fff' : 'border:1px solid #bbb;background:#f5f5f5',
      ].join(';');
      return b;
    };
    const cancelBtn = mkBtn('Отмена', false);
    const screenIds = () => getTicketRows().map((r) => getTicketIdFromRow(r)).filter(Boolean);
    const screenBtn = mkBtn(`Проверить экран (${screenIds().length})`, false);
    screenBtn.className = 'bulk-approve-beta-check-screen';
    const listBtn = mkBtn('Проверить список', true);
    listBtn.className = 'bulk-approve-beta-check-list';
    footer.appendChild(cancelBtn);
    footer.appendChild(screenBtn);
    footer.appendChild(listBtn);
    panel.appendChild(body);
    panel.appendChild(footer);
    overlay.appendChild(panel);

    const close = () => {
      closed = true;
      document.removeEventListener('keydown', onKey);
      overlay.remove();
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) close();
    };
    document.addEventListener('keydown', onKey);
    cancelBtn.addEventListener('click', close); // во время проверки — прерывает её

    const setBusy = (on) => {
      busy = on;
      [screenBtn, listBtn, area].forEach((el) => {
        el.disabled = on;
        el.style.opacity = on ? '0.5' : '1';
      });
    };
    const say = (text, color) => {
      status.textContent = text;
      status.style.color = color || '#555';
    };

    const check = async (ids, sourceLabel) => {
      if (ids.length === 0) {
        say('Проверять нечего.', '#B00020');
        return;
      }
      if (!siteQueryAvailable()) {
        say('Проверка через сайт в этом браузере недоступна.', '#B00020');
        return;
      }
      setBusy(true);
      const cancelled = () => closed;
      try {
        if (!listRequestTemplate) say('Нажимаю Apply на странице, чтобы подхватить запрос сайта…');
        const hasTemplate = await ensureListRequestTemplate(cancelled);
        if (cancelled()) return;
        if (!hasTemplate) {
          say('Не удалось подхватить запрос, которым страница грузит таблицу. Нажми Apply у фильтров и попробуй снова.', '#B00020');
          return;
        }
        say(`Проверяю на сайте… 0 из ${ids.length}`);
        const res = await queryTicketsOnSite(ids, {
          isCancelled: cancelled,
          onProgress: (done, total) => {
            if (!cancelled()) say(`Проверяю на сайте… ${done} из ${total}`);
          },
        });
        if (cancelled()) return;
        if (!res.ok) {
          say(
            res.expired
              ? `СЕССИЯ ИСТЕКЛА: сайт вместо данных отвечает страницей входа (${res.detail}). Обнови страницу и войди заново.`
              : `Проверка не удалась: ${res.detail}.`,
            '#B00020'
          );
          return;
        }
        // Дата последнего обновления — из истории каждого найденного тикета
        const foundIds = ids.filter((id) => res.rows.has(id));
        if (withHistory && foundIds.length > 0) {
          say(`Читаю историю тикетов… 0 из ${foundIds.length}`);
          const hist = await queryHistoryDates(foundIds, {
            isCancelled: cancelled,
            onProgress: (done, total) => {
              if (!cancelled()) say(`Читаю историю тикетов… ${done} из ${total}`);
            },
          });
          if (cancelled()) return;
          if (!hist.ok) {
            say(
              'СЕССИЯ ИСТЕКЛА: при чтении истории сайт ответил страницей входа. Обнови страницу и войди заново.',
              '#B00020'
            );
            return;
          }
          hist.dates.forEach((date, id) => {
            res.rows.get(id).historyDate = date;
          });
          hist.payMenas.forEach((payMena, id) => {
            res.rows.get(id).payMena = payMena;
          });
          // ФИО и должность — из справочника Confluence, только если есть кого расшифровывать
          staffNote = '';
          if ([...hist.payMenas.values()].some((p) => p && typeof p === 'object')) {
            say('Читаю справочник сотрудников (Confluence)…');
            const dir = await loadStaffDirectory();
            if (cancelled()) return;
            if (dir.error) staffNote = dir.error;
            res.rows.forEach((row) => {
              row.payMenaStaff = row.payMena && typeof row.payMena === 'object'
                ? staffLabel(row.payMena, dir.error ? null : dir)
                : '';
            });
          }
        }
        close();
        onDone(ids, res.rows, sourceLabel);
      } catch (e) {
        console.error(`[BulkApproveBETA] ${logName}: проверка упала:`, e);
        if (!closed) say(`Проверка упала: ${(e && e.message) || e}`, '#B00020');
      } finally {
        if (!closed) setBusy(false);
      }
    };

    screenBtn.addEventListener('click', () => {
      if (!busy) check(screenIds(), 'тикеты на экране');
    });
    listBtn.addEventListener('click', () => {
      if (busy) return;
      const parsed = parseTicketIdList(area.value);
      if (parsed.badLines.length > 0) {
        say(
          `Не разобрал строк: ${parsed.badLines.length}\n` +
            parsed.badLines.slice(0, 10).map((b) => `  строка ${b.line}: ${b.why} — «${b.text}»`).join('\n'),
          '#B00020'
        );
        return;
      }
      check([...parsed.pairs.keys()], 'список');
    });

    document.body.appendChild(overlay);
    area.focus();
  }

  function showAgentFilesReport(ids, rows, sourceLabel) {
    const empty = [];
    const filled = [];
    const missing = [];
    const notFound = [];
    ids.forEach((id) => {
      const row = rows.get(id);
      if (!row) {
        notFound.push(id);
        return;
      }
      const files = parseAgentFiles(row.agentFiles);
      if (files.state === 'empty') empty.push(id);
      else if (files.state === 'filled') filled.push({ ticketId: id, ...files });
      else missing.push(id);
    });
    window.__bulkApproveAgentFiles = { empty, filled, missing, notFound };

    const lines = [
      "ПРОВЕРКА AGENT'S FILES",
      `Проверено: ${ids.length} (${sourceLabel})`,
      `  • Agent's files пусто: ${empty.length}`,
      `  • Agent's files заполнено: ${filled.length}`,
    ];
    if (notFound.length > 0) {
      lines.push(
        `  • сайт не нашёл по фильтру: ${notFound.length} — проверь, не стоит ли на странице ` +
          'ещё какой-то фильтр (даты, статус, отдел)'
      );
    }
    if (missing.length > 0) {
      lines.push(
        `  • ⚠ колонки Agent's files нет в ответе сайта: ${missing.length} — про эти тикеты ` +
          'скрипт ничего не знает; включи колонку в настройках таблицы и проверь снова'
      );
    }
    lines.push('', 'Скрипт только читал — в тикетах ничего не менялось.');

    const blocks = [];
    if (empty.length > 0) {
      blocks.push({ label: `Agent's files ПУСТО (${empty.length}) — Ticket ID:`, text: empty.join('\n') });
    }
    if (filled.length > 0) {
      blocks.push({
        label: `Agent's files заполнено (${filled.length}) — Ticket ID, файлов, файлы:`,
        text: filled.map((f) => `${f.ticketId}\t${f.count}\t${f.names.join(', ')}`).join('\n'),
      });
    }
    if (notFound.length > 0) {
      blocks.push({ label: `Сайт не нашёл (${notFound.length}) — Ticket ID:`, text: notFound.join('\n') });
    }
    if (missing.length > 0) {
      blocks.push({ label: `Нет колонки в ответе (${missing.length}) — Ticket ID:`, text: missing.join('\n') });
    }
    // Файлы Excel (с 0.23 — два): все найденные сайтом тикеты и только те,
    // где Agent's files пусто. Структура одна: по листу на страну, те же колонки.
    const found = ids.filter((id) => rows.has(id));
    const filesNote = (row) => {
      const f = parseAgentFiles(row.agentFiles);
      if (f.state === 'empty') return 'пусто';
      if (f.state === 'missing') return 'нет данных';
      return `${f.count} ${pluralRu(f.count, 'файл', 'файла', 'файлов')}`;
    };
    // VIP — по колонке Type тикета (с 0.25): «VIP» в названии типа пользователя
    // (VIP, VIP-Casino, VIP-Hybrid). Не VIP — пустая ячейка (с 0.27)
    const vipNote = (row) => {
      if (row.userType === undefined) return 'нет данных';
      return /\bvip\b/i.test(row.userType) ? 'VIP' : '';
    };
    const workbookFor = (ticketIds) => {
      const byCountry = new Map();
      ticketIds.forEach((id) => {
        const row = rows.get(id);
        const country = row.country || 'Без страны';
        if (!byCountry.has(country)) byCountry.set(country, []);
        byCountry.get(country).push([
          id,
          row.externalStatus,
          row.userId,
          vipNote(row),
          row.subagent,
          row.insideComment,
          row.transactionId,
          // Статус — только когда транзакция в тикете есть
          row.transactionId ? row.txStatus : '',
          row.department,
          row.agentWallet,
          row.userWallet,
          filesNote(row),
        ]);
      });
      const countries = [...byCountry.keys()].sort((a, b) => a.localeCompare(b));
      // Сводка справа: сколько тикетов у каждого субагента на этом листе и
      // сколько из них VIP (с 0.26; «Итого» — VIP по всему гео).
      // Числа — формулами по колонкам «Субагент» (E) и «VIP» (D): поправят
      // строки — сводка пересчитается. Точное сравнение через SUMPRODUCT, а не
      // COUNTIF: в COUNTIF символы * ? и > в названии считались бы шаблоном.
      const header = [
        'Ticket ID', 'External Status', 'User ID', 'VIP', 'Субагент', 'Inside comment',
        'Transaction ID', 'Статус транзакции', 'Департамент', 'Кошелёк агента',
        'Кошелёк пользователя', "Agent's files",
      ];
      // Буквы колонок — от ширины основной таблицы: добавят колонку — формулы не съедут
      const subIdx = header.indexOf('Субагент');
      const subCol = xlsxColumn(subIdx);
      const nameCol = xlsxColumn(header.length + 1);
      const countCol = xlsxColumn(header.length + 2);
      const vipIdx = header.indexOf('VIP');
      const vipCol = xlsxColumn(vipIdx);
      const vipCountCol = xlsxColumn(header.length + 3);
      const subagentSummary = (sheetRows) => {
        const last = sheetRows.length + 1;
        const range = `$${subCol}$2:$${subCol}$${last}`;
        const vipRange = `$${vipCol}$2:$${vipCol}$${last}`;
        const counts = new Map();
        const vips = new Map();
        sheetRows.forEach((r) => {
          const key = r[subIdx] || '';
          counts.set(key, (counts.get(key) || 0) + 1);
          if (r[vipIdx] === 'VIP') vips.set(key, (vips.get(key) || 0) + 1);
        });
        const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        const rowsOut = ordered.map(([name, count], i) => {
          const at = i + 2;
          const match = name ? `(${range}=${nameCol}${at})` : `(${range}="")`;
          return [
            name || '(без субагента)',
            { f: `SUMPRODUCT(--${match})`, v: count },
            { f: `SUMPRODUCT(${match}*(${vipRange}="VIP"))`, v: vips.get(name) || 0 },
          ];
        });
        const end = ordered.length + 1;
        const vipTotal = sheetRows.filter((r) => r[vipIdx] === 'VIP').length;
        rowsOut.push([
          'Итого',
          { f: `SUM(${countCol}2:${countCol}${end})`, v: sheetRows.length },
          { f: `SUM(${vipCountCol}2:${vipCountCol}${end})`, v: vipTotal },
        ]);
        return { header: ['Субагент', 'Тикетов', 'из них VIP'], widths: [34, 10, 11], rows: rowsOut, boldLastRow: true };
      };
      return {
        tickets: ticketIds.length,
        countries: countries.length,
        build: () =>
          buildSheetsXlsx(
            countries.map((country) => ({
              name: country,
              header,
              widths: [14, 26, 14, 8, 32, 30, 18, 18, 22, 24, 24, 14],
              rows: byCountry.get(country),
              side: subagentSummary(byCountry.get(country)),
            }))
          ),
      };
    };
    const describe = (wb) =>
      `${wb.tickets} ${pluralRu(wb.tickets, 'тикет', 'тикета', 'тикетов')}, ` +
      `${wb.countries} ${pluralRu(wb.countries, 'страна', 'страны', 'стран')}`;
    const options = { downloads: [] };
    if (found.length > 0) {
      const all = workbookFor(found);
      options.downloads.push({
        kind: 'all',
        label: `Excel: все (${describe(all)})`,
        fileName: () => stampedFileName('agents-files_vse'),
        build: all.build,
      });
    }
    // Только «пусто»: тикеты без колонки в ответе сюда не идут — про них неизвестно
    if (empty.length > 0) {
      const none = workbookFor(empty);
      options.downloads.push({
        kind: 'empty',
        label: `Excel: без файлов (${describe(none)})`,
        fileName: () => stampedFileName('agents-files_bez-faylov'),
        build: none.build,
      });
    }
    showReportWindow(lines.join('\n'), blocks, options);
  }

  // ------------------------------------------------------------------
  // СОСТОЯНИЕ ТИКЕТОВ (с 0.30).
  //
  // Кнопка, которая только ЧИТАЕТ: по списку Ticket ID (или по экрану)
  // спрашивает сайт тем же запросом списка и показывает, в каком тикет
  // состоянии сейчас, — с файлом Excel. Строки идут в порядке списка;
  // тикеты, которых сайт не нашёл, тоже попадают в файл — с пометкой.
  // ------------------------------------------------------------------
  // Финальные статусы тикета — как в фильтре External Status на сайте. Узнаём
  // по номеру в начале («246 Closed (M)»), а без номера — по названию: регистр,
  // лишние пробелы, «(M)» в конце и «(Deposit)» не важны.
  const FINAL_STATUSES = [
    { code: '246', label: '246 Closed (M)', name: 'closed' },
    { code: '219', label: '219 Credited (M)', name: 'credited' },
    { code: '221', label: '221 Credited (Fraud) (M)', name: 'credited (fraud)' },
    { code: '243', label: '243 Credited to another account by agent (M)', name: 'credited to another account by agent' },
    { code: '225', label: '225 Approved by agent (M)', name: 'approved by agent' },
    { code: '231', label: '231 Adjusted the amount (Deposit) (M)', name: 'adjusted the amount' },
  ];

  // Какой из финальных статусов у тикета, или null
  function finalStatusOf(externalStatus) {
    const raw = String(externalStatus || '').replace(/\s+/g, ' ').trim();
    const m = raw.match(/^(\d+)\s*(.*)$/);
    if (m) return FINAL_STATUSES.find((f) => f.code === m[1]) || null;
    const name = raw.toLowerCase()
      .replace(/\s*\(deposit\)/g, '')
      .replace(/\s*\(m\)$/, '')
      .trim();
    return FINAL_STATUSES.find((f) => f.name === name) || null;
  }

  function showTicketStateReport(ids, rows, sourceLabel) {
    const found = ids.filter((id) => rows.has(id));
    const notFound = ids.filter((id) => !rows.has(id));
    // ГЕО, Реферал, Агент: undefined — такого поля в ответе сайта нет
    const extraNote = (v) => (v === undefined ? 'нет данных' : v);
    const header = [
      'Ticket ID', 'External Status', 'Transaction ID', 'Inside comment',
      'User ID', 'ГЕО', 'Реферал', 'Агент', 'Субагент', 'Date of ticket update',
      'Последний pay_mena', 'Сотрудник (команда // должность // ФИО)',
    ];
    const widths = [14, 28, 18, 40, 14, 14, 24, 24, 32, 22, 20, 50];
    const NOT_FOUND = 'сайт не нашёл по фильтру';
    const tableRows = ids.map((id) => {
      const row = rows.get(id);
      if (!row) return [id, NOT_FOUND, ...header.slice(2).map(() => '')];
      return [
        id, row.externalStatus, row.transactionId, row.insideComment,
        row.userId, extraNote(row.geo), extraNote(row.referral),
        extraNote(row.agent), row.subagent, row.historyDate || '',
        row.payMena && typeof row.payMena === 'object' ? row.payMena.login : row.payMena || '',
        row.payMena === HISTORY_FAILED ? HISTORY_FAILED : row.payMenaStaff || '',
      ];
    });
    window.__bulkApproveTicketState = tableRows.map((r) =>
      Object.fromEntries(header.map((h, i) => [h, r[i]]))
    );

    const byStatus = countByStatus(found.map((id) => ({ externalStatus: rows.get(id).externalStatus })));
    const withTx = found.filter((id) => rows.get(id).transactionId !== '').length;
    const historyFailed = found.filter((id) => rows.get(id).historyDate === HISTORY_FAILED).length;
    const states = found.map((id) => parseAgentFiles(rows.get(id).agentFiles).state);
    const filesFilled = states.filter((st) => st === 'filled').length;
    const filesEmpty = states.filter((st) => st === 'empty').length;
    const filesMissing = states.filter((st) => st === 'missing').length;
    const finalCounts = new Map(FINAL_STATUSES.map((f) => [f, 0]));
    found.forEach((id) => {
      const f = finalStatusOf(rows.get(id).externalStatus);
      if (f) finalCounts.set(f, finalCounts.get(f) + 1);
    });
    const finalTotal = [...finalCounts.values()].reduce((a, b) => a + b, 0);
    const percent = (n) => (found.length > 0 ? `${Math.round((n / found.length) * 100)}%` : '0%');
    const lines = [
      'СОСТОЯНИЕ ТИКЕТОВ',
      `Проверено: ${ids.length} (${sourceLabel}), сайт нашёл: ${found.length}`,
    ];
    if (notFound.length > 0) {
      lines.push(
        `  • сайт не нашёл по фильтру: ${notFound.length} — проверь, не стоит ли на странице ` +
          'ещё какой-то фильтр (даты, статус, отдел)'
      );
    }
    if (found.length > 0) {
      lines.push(
        '',
        `В финальном статусе: ${finalTotal} из ${found.length} (${percent(finalTotal)}), ` +
          `не в финальном: ${found.length - finalTotal}`
      );
      FINAL_STATUSES.forEach((f) => lines.push(`  • ${f.label}: ${finalCounts.get(f)}`));
      lines.push('', 'External Status:');
      byStatus.forEach(([name, count]) => lines.push(`  • ${name || '(пусто)'}: ${count}`));
      lines.push(
        '',
        `Transaction ID: заполнен ${withTx}, пусто ${found.length - withTx}`,
        `Agent's files: есть файлы ${filesFilled}, пусто ${filesEmpty}` +
          (filesMissing > 0 ? `, нет данных ${filesMissing} (колонки нет в ответе сайта)` : '')
      );
      if (historyFailed > 0) {
        lines.push(`Date of ticket update и Последний pay_mena: история не загрузилась у ${historyFailed} — попробуй проверить их ещё раз`);
      }
      if (staffNote) {
        lines.push(`Сотрудник: справочник Confluence не загрузился (${staffNote}) — в колонке имя из истории тикета`);
      }
    }
    lines.push('', 'Скрипт только читал — в тикетах ничего не менялось.');

    // Та же таблица текстом — вставить в свою таблицу без файла
    const tsvCell = (v) => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ').trim();
    const blocks = [{
      label: `Таблица (${ids.length}) — ${header.join(', ')}:`,
      text: tableRows.map((r) => r.map(tsvCell).join('\t')).join('\n'),
    }];
    if (notFound.length > 0) {
      blocks.push({ label: `Сайт не нашёл (${notFound.length}) — Ticket ID:`, text: notFound.join('\n') });
    }

    // Лист «Итоги» — первый в файле: те же цифры, что в сводке окна.
    // Жирным — строки-заголовки разделов.
    const summarySheet = () => {
      const out = [];
      const bold = [];
      const add = (label, value, isBold) => {
        if (isBold) bold.push(out.length);
        out.push(value === undefined ? [label] : [label, value]);
      };
      const gap = () => out.push([]);
      add('Проверено тикетов', ids.length, true);
      add('Сайт нашёл', found.length);
      add('Сайт не нашёл по фильтру', notFound.length);
      gap();
      add('В финальном статусе', finalTotal, true);
      FINAL_STATUSES.forEach((f) => add(f.label, finalCounts.get(f)));
      add('Не в финальном статусе', found.length - finalTotal, true);
      gap();
      add('External Status — все', found.length, true);
      byStatus.forEach(([name, count]) => add(name || '(пусто)', count));
      gap();
      add('Transaction ID заполнен', withTx);
      add('Transaction ID пусто', found.length - withTx);
      if (historyFailed > 0) add('История не загрузилась', historyFailed);
      return {
        name: 'Итоги', header: ['Итог', 'Тикетов'], widths: [46, 12],
        rows: out, boldRows: bold, noFilter: true,
      };
    };

    const options = {
      downloads: [{
        kind: 'state',
        label: `Excel (${ids.length} ${pluralRu(ids.length, 'тикет', 'тикета', 'тикетов')})`,
        fileName: () => stampedFileName('sostoyanie-tiketov'),
        // Первый лист — «Итоги», второй — все тикеты в порядке списка. Дальше по листу на
        // каждый External Status (от самого частого), в конце — тикеты,
        // которых сайт не нашёл. Строки на листах — в том же порядке списка.
        build: () =>
          buildSheetsXlsx([
            summarySheet(),
            { name: 'Тикеты', header, widths, rows: tableRows },
            ...byStatus.map(([name]) => ({
              name: name === '(пусто)' ? 'Без статуса' : name,
              header,
              widths,
              rows: tableRows.filter((r, i) => rows.has(ids[i]) && (r[1] || '(пусто)') === name),
            })),
            ...(notFound.length > 0
              ? [{ name: 'Сайт не нашёл', header, widths, rows: tableRows.filter((_, i) => !rows.has(ids[i])) }]
              : []),
          ]),
      }],
    };
    showReportWindow(lines.join('\n'), blocks, options);
  }

  function showReportWindow(reportText, copyBlocks, options) {
    // Если что-то пойдёт не так с вёрсткой — отчёт всё равно должен дойти
    // до человека, поэтому любой сбой откатывается на обычный alert.
    try {
      const existing = document.querySelector('.bulk-approve-beta-report-overlay');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.className = 'bulk-approve-beta-report-overlay';
      overlay.style.cssText = [
        'position:fixed', 'inset:0', 'z-index:2147483600',
        'background:rgba(0,0,0,.5)', 'display:flex',
        'align-items:center', 'justify-content:center', 'padding:20px',
      ].join(';');

      const panel = document.createElement('div');
      panel.style.cssText = [
        'background:#fff', 'color:#222', 'border-radius:8px',
        'box-shadow:0 10px 40px rgba(0,0,0,.35)', 'max-width:820px',
        'width:100%', 'max-height:90vh', 'display:flex',
        'flex-direction:column', 'font-family:system-ui,Arial,sans-serif',
        'font-size:14px', 'line-height:1.45',
      ].join(';');

      const body = document.createElement('div');
      body.style.cssText = 'padding:18px 20px;overflow:auto;flex:1';

      const report = document.createElement('pre');
      report.className = 'bulk-approve-beta-report-text';
      report.textContent = reportText;
      report.style.cssText = [
        'margin:0', 'white-space:pre-wrap', 'word-break:break-word',
        'font-family:inherit', 'font-size:14px', 'user-select:text',
      ].join(';');
      body.appendChild(report);

      (copyBlocks || [])
        .filter((block) => block && block.text !== '')
        .forEach((block) => appendCopyBlock(body, block));

      const footer = document.createElement('div');
      footer.style.cssText =
        'padding:12px 20px;border-top:1px solid #eee;display:flex;gap:8px;' +
        'justify-content:flex-end;flex-shrink:0;flex-wrap:wrap';

      // Файл Excel с дублями — только когда их есть что выгружать
      const duplicates = (options && options.duplicates) || [];
      if (duplicates.length > 0) {
        const downloadBtn = document.createElement('button');
        downloadBtn.className = 'bulk-approve-beta-report-download';
        downloadBtn.textContent = `Скачать отчёт (${duplicates.length} дублей, Excel)`;
        downloadBtn.style.cssText = [
          'padding:8px 20px', 'border:none', 'border-radius:4px',
          'background:#E8590C', 'color:#fff', 'font-size:14px', 'font-weight:600',
          'cursor:pointer', 'box-shadow:0 2px 6px rgba(232,89,12,.4)',
        ].join(';');
        downloadBtn.addEventListener('click', () => {
          try {
            downloadBlob(buildDuplicatesXlsx(duplicates), duplicatesFileName());
          } catch (e) {
            console.error('[BulkApproveBETA] Не удалось собрать файл Excel с дублями:', e);
            alert('Не удалось собрать файл Excel — подробности в консоли (F12). Пары есть в блоке для копирования ниже.');
          }
        });
        footer.appendChild(downloadBtn);
      }

      // Другие файлы Excel к отчёту: [{ kind, label, fileName, build: () => Blob }]
      const downloads = (options && options.downloads) || [];
      downloads.forEach((download) => {
        const fileBtn = document.createElement('button');
        fileBtn.className =
          'bulk-approve-beta-report-download' +
          (download.kind ? ` bulk-approve-beta-report-download-${download.kind}` : '');
        fileBtn.textContent = download.label;
        fileBtn.style.cssText = [
          'padding:8px 20px', 'border:none', 'border-radius:4px',
          'background:#E8590C', 'color:#fff', 'font-size:14px', 'font-weight:600',
          'cursor:pointer', 'box-shadow:0 2px 6px rgba(232,89,12,.4)',
        ].join(';');
        fileBtn.addEventListener('click', () => {
          try {
            downloadBlob(download.build(), download.fileName());
          } catch (e) {
            console.error('[BulkApproveBETA] Не удалось собрать файл Excel:', e);
            alert('Не удалось собрать файл Excel — подробности в консоли (F12). Данные есть в блоках для копирования ниже.');
          }
        });
        footer.appendChild(fileBtn);
      });

      const closeBtn = document.createElement('button');
      closeBtn.textContent = 'Закрыть';
      closeBtn.style.cssText = [
        'padding:8px 20px', 'border:1px solid #bbb', 'border-radius:4px',
        'background:#f5f5f5', 'font-size:14px', 'cursor:pointer',
      ].join(';');
      footer.appendChild(closeBtn);

      // Закрывается ТОЛЬКО кнопкой и только после подтверждения. Клик мимо
      // окна и Esc больше не закрывают: при выделении текста мышь легко
      // уезжает за край панели, и отчёт пропадал вместе с несохранённым.
      closeBtn.addEventListener('click', () => {
        if (!confirm('Точно хотите закрыть отчёт?')) return;
        overlay.remove();
      });

      panel.appendChild(body);
      panel.appendChild(footer);
      overlay.appendChild(panel);
      document.body.appendChild(overlay);
      closeBtn.focus();
    } catch (e) {
      console.error('[BulkApproveBETA] Не удалось показать окно отчёта, показываю обычный alert:', e);
      alert(reportText);
    }
  }

  function requestStop() {
    if (!state.isRunning) return;
    state.stopRequested = true;
    console.log('[BulkApproveBETA] Запрошена остановка — завершаю текущий шаг и останавливаюсь...');
    updateButtonsUI();
  }

  // ------------------------------------------------------------------
  // Кнопки на экране (с 0.31 — меню). Все действия — пункты выпадающего
  // меню за одной компактной кнопкой «Bulk Approve BETA ▴» в правом нижнем
  // углу: восемь больших кнопок в ряд закрывали полстраницы. Пункт меню —
  // по одному на каждый workflow из WORKFLOWS плюс две проверки, которые
  // только читают. Кнопка СТОП во время прогона видна всегда, отдельно от
  // меню (одновременно идёт только один прогон — это гарантирует
  // state.isRunning). У пунктов прежние id и подписи.
  // ------------------------------------------------------------------
  let startBtns = [];
  let stopBtn;
  let menuBtn = null;
  let menuPanel = null;

  function setMenuOpen(open) {
    if (!menuPanel || !menuBtn) return;
    if (open) {
      // Кнопку можно перетащить (0.37): меню раскрывается в ту сторону, где больше места.
      const c = menuPanel.parentElement;
      const r = c ? c.getBoundingClientRect() : null;
      const down = !!r && r.top + r.height / 2 < window.innerHeight / 2;
      const toRight = !!r && r.left + r.width / 2 < window.innerWidth / 2;
      menuPanel.style.top = down ? 'calc(100% + 8px)' : 'auto';
      menuPanel.style.bottom = down ? 'auto' : 'calc(100% + 8px)';
      menuPanel.style.left = toRight ? '0' : 'auto';
      menuPanel.style.right = toRight ? 'auto' : '0';
    }
    menuPanel.style.display = open ? 'flex' : 'none';
    // Открытое меню — поверх соседних плавающих кнопок (Limits, другая версия Bulk Approve)
    if (menuPanel.parentElement) menuPanel.parentElement.style.zIndex = open ? '2147483646' : '999999';
    menuBtn.textContent = open ? 'Bulk Approve BETA ▾' : 'Bulk Approve BETA ▴';
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function updateButtonsUI() {
    if (startBtns.length === 0 || !stopBtn) return;
    startBtns.forEach((btn) => {
      btn.disabled = state.isRunning;
      btn.style.opacity = state.isRunning ? '0.5' : '1';
      btn.style.cursor = state.isRunning ? 'default' : 'pointer';
    });
    // Во время прогона меню закрыто и не открывается: запускать нечего
    if (menuBtn) {
      menuBtn.disabled = state.isRunning;
      menuBtn.style.opacity = state.isRunning ? '0.5' : '1';
      menuBtn.style.cursor = state.isRunning ? 'default' : 'pointer';
      if (state.isRunning) setMenuOpen(false);
    }

    stopBtn.disabled = !state.isRunning || state.stopRequested;
    stopBtn.style.display = state.isRunning ? 'inline-flex' : 'none';
    stopBtn.textContent = state.stopRequested ? 'Останавливаю...' : 'СТОП (BETA)';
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

  // ---------------------------------------------------------------------------
  // stylePill — единый вид плавающих кнопок во всех скриптах отдела: тёмная
  // «таблетка», цветная точка и рамка в цвет кнопки. Точка — псевдоэлемент,
  // поэтому смена textContent её не стирает. Класс thbb-pulse — точка пульсирует.
  // ---------------------------------------------------------------------------
  function stylePill(btn, accent) {
    if (!document.getElementById('thbb-pill-style')) {
      const st = document.createElement('style');
      st.id = 'thbb-pill-style';
      st.textContent =
        '.thbb-pill{display:inline-flex;align-items:center;gap:7px;padding:8px 14px;border-radius:999px;' +
        'background:rgba(12,18,35,.9);border:1px solid var(--pill-b);color:var(--pill-t);' +
        'font:600 13px system-ui,Arial,sans-serif;line-height:1.2;cursor:pointer;' +
        'box-shadow:0 4px 12px rgba(0,0,0,.25);user-select:none;white-space:nowrap;}' +
        '.thbb-pill::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--pill-a);flex-shrink:0;}' +
        '.thbb-pill:hover:not(:disabled){border-color:var(--pill-a);box-shadow:0 4px 14px rgba(0,0,0,.3),0 0 10px var(--pill-g);}' +
        '.thbb-pill.thbb-pulse::before{animation:thbb-pulse 1.2s ease-in-out infinite;}' +
        '@keyframes thbb-pulse{0%,100%{opacity:1;}50%{opacity:.3;}}';
      (document.head || document.documentElement).appendChild(st);
    }
    const h = accent.replace('#', '');
    const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    const tint = rgb.map((c) => Math.round(c * 0.45 + 255 * 0.55));
    btn.classList.add('thbb-pill');
    btn.style.setProperty('--pill-a', accent);
    btn.style.setProperty('--pill-b', 'rgba(' + rgb.join(',') + ',.55)');
    btn.style.setProperty('--pill-g', 'rgba(' + rgb.join(',') + ',.35)');
    btn.style.setProperty('--pill-t', 'rgb(' + tint.join(',') + ')');
  }

  function addTriggerButtons() {
    if (document.getElementById('bulk-approve-beta-btn')) return;

    const container = document.createElement('div');
    container.id = 'bulk-approve-beta-buttons';
    Object.assign(container.style, {
      position: 'fixed',
      bottom: '62px', // над стабильной версией: обе могут стоять одновременно
      right: '20px',
      zIndex: 999999,
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      fontFamily: 'system-ui,Arial,sans-serif',
    });

    // Меню раскрывается вверх над кнопкой
    menuPanel = document.createElement('div');
    menuPanel.id = 'bulk-approve-beta-menu';
    Object.assign(menuPanel.style, {
      position: 'absolute',
      right: '0',
      bottom: 'calc(100% + 8px)',
      display: 'none',
      flexDirection: 'column',
      gap: '6px',
      padding: '8px',
      minWidth: '270px',
      maxHeight: 'calc(100vh - 100px)',
      overflowY: 'auto',
      background: '#fff',
      border: '1px solid #DFE1E6',
      borderRadius: '10px',
      boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
    });

    // Пункт меню: белая плашка с цветной полосой слева — цвет прежней кнопки
    const makeItem = (id, label, color, action, logName) => {
      const btn = document.createElement('button');
      btn.id = id;
      btn.type = 'button';
      btn.textContent = label;
      Object.assign(btn.style, {
        display: 'block',
        width: '100%',
        padding: '8px 12px',
        background: '#fff',
        color: '#172B4D',
        border: '1px solid #DFE1E6',
        borderLeft: `5px solid ${color}`,
        borderRadius: '6px',
        fontSize: '13px',
        fontWeight: '600',
        textAlign: 'left',
        whiteSpace: 'nowrap',
        cursor: 'pointer',
      });
      btn.addEventListener('mouseenter', () => { if (!btn.disabled) btn.style.background = '#F4F5F7'; });
      btn.addEventListener('mouseleave', () => { btn.style.background = '#fff'; });
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        setMenuOpen(false);
        try {
          const ret = action();
          if (ret && typeof ret.catch === 'function') {
            ret.catch((e) => {
              stopKeepalive();
              console.error(`[BulkApproveBETA] ${logName}: Fatal error:`, e);
            });
          }
        } catch (e) {
          console.error(`[BulkApproveBETA] ${logName}:`, e);
        }
      });
      menuPanel.appendChild(btn);
      return btn;
    };

    startBtns = WORKFLOWS.map((workflow, idx) =>
      makeItem(
        idx === 0 ? 'bulk-approve-beta-btn' : `bulk-approve-beta-btn-${workflow.id}`,
        workflow.buttonLabel,
        workflow.buttonColor,
        () => runBulkApprove(workflow),
        workflow.id
      )
    );

    // Проверки, которые только читают (Agent's files — с 0.20, состояние
    // тикетов — с 0.30). Во время прогона недоступны, как и запуск: работают
    // с фильтром страницы. Отделены от прогонов чертой.
    const divider = document.createElement('div');
    Object.assign(divider.style, { borderTop: '1px solid #DFE1E6', margin: '2px 0' });
    menuPanel.appendChild(divider);
    startBtns.push(
      makeItem('bulk-approve-beta-btn-agent-files', "BETA Проверка Agent's files", '#6A5ACD',
        runAgentFilesCheck, "Проверка Agent's files")
    );
    startBtns.push(
      makeItem('bulk-approve-beta-btn-ticket-state', 'BETA Состояние тикетов', '#4F6D8F',
        runTicketStateCheck, 'Состояние тикетов')
    );

    menuBtn = document.createElement('button');
    menuBtn.id = 'bulk-approve-beta-menu-btn';
    menuBtn.type = 'button';
    menuBtn.title = 'Действия Bulk Approve (BETA)';
    menuBtn.setAttribute('aria-haspopup', 'true');
    stylePill(menuBtn, '#2ABFCF');
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (menuBtn.disabled) return;
      setMenuOpen(menuPanel.style.display === 'none');
    });

    // Клик мимо меню и Esc — закрыть
    document.addEventListener('click', (e) => {
      if (menuPanel.style.display !== 'none' && !container.contains(e.target)) setMenuOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menuPanel.style.display !== 'none') setMenuOpen(false);
    });

    stopBtn = document.createElement('button');
    stopBtn.id = 'bulk-approve-beta-stop-btn';
    stopBtn.textContent = 'СТОП (BETA)';
    stylePill(stopBtn, '#ff5252');
    stopBtn.classList.add('thbb-pulse');
    stopBtn.style.display = 'none';
    stopBtn.addEventListener('click', requestStop);

    container.appendChild(menuPanel);
    container.appendChild(stopBtn);
    container.appendChild(menuBtn);
    document.body.appendChild(container);
    makeDraggable(container, 'th-bulk-approve-beta-pos', { exclude: '#bulk-approve-beta-menu' });
    setMenuOpen(false);
    updateButtonsUI();
  }

  // Ждём, пока страница (Vue-приложение) отрисуется, и добавляем кнопки.
  // Без жёсткого таймаута: страница/фильтры могут грузиться дольше 8 секунд
  // (особенно если у формы фильтров method="post" и Apply делает полную
  // перезагрузку страницы — тогда ждать нужно заново после каждой такой перезагрузки).
  function waitForeverAndAddButtons() {
    if (document.querySelector('.table-wrapper tbody tr[data-table-row]')) {
      addTriggerButtons();
      return;
    }

    console.log('[BulkApproveBETA] Жду появления таблицы тикетов...');
    let lastLog = Date.now();

    const observer = new MutationObserver(() => {
      if (document.querySelector('.table-wrapper tbody tr[data-table-row]')) {
        observer.disconnect();
        console.log('[BulkApproveBETA] Таблица найдена, добавляю кнопки.');
        addTriggerButtons();
        return;
      }
      if (Date.now() - lastLog > 5000) {
        lastLog = Date.now();
        console.log('[BulkApproveBETA] Всё ещё жду таблицу тикетов...');
      }
    });

    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  installRequestLog();
  waitForeverAndAddButtons();

})();
