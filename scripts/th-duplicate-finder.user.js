// ==UserScript==
// @name         TH Management — Дубли тикета
// @namespace    th-management-duplicate-finder
// @version      0.4
// @description  Кнопка у каждого тикета в списке платёжных запросов и на странице приоритетов (paymentticketpriority): ищет другие тикеты этого игрока (Main account ID), тикеты с тем же кошельком пользователя, номером перевода и Transaction ID, сравнивает их с исходным и показывает возможные дубли в окне — с оценкой, совпавшими полями и сравнением скриншотов. Только читает: в тикетах ничего не меняется.
// @match        https://th-managment.com/en/admin/backoffice/paymentsupport*
// @match        https://th-managment.com/en/admin/backoffice/paymentticketpriority*
// @match        https://my-managment.com/en/admin/backoffice/paymentsupport*
// @match        https://my-managment.com/en/admin/backoffice/paymentticketpriority*
// @match        https://managment.io/en/admin/backoffice/paymentsupport*
// @match        https://managment.io/en/admin/backoffice/paymentticketpriority*
// @match        https://webmanegment.com/en/admin/backoffice/paymentsupport*
// @match        https://webmanegment.com/en/admin/backoffice/paymentticketpriority*
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      self
// @connect      amazonaws.com
// @updateURL    https://raw.githubusercontent.com/partenkoEgor/Monitoring/main/scripts/th-duplicate-finder.user.js
// @downloadURL  https://raw.githubusercontent.com/partenkoEgor/Monitoring/main/scripts/th-duplicate-finder.user.js
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = {
    // Тот же запрос, что шлёт страница по кнопке Apply. Фильтры пустые,
    // даты пустые — поиск идёт за всё время. Форма — как в Team Helper.
    listUrl: '/en/admin/backoffice/paymentsupport',
    listForm: {
      dateFrom: '', dateTo: '', isVip: false, myTickets: false, isSupport: null,
      userId: null, transactionId: '', uniqueTransferNumber: null,
      numberWallet: null, walletNumber: null, selectDtChange: null,
      agentId: [], subAgentId: [], topicId: [], subTopicId: [], refIds: [],
      countryIds: [], currencyIds: null, departments: [], adminSelect: [],
      externalStatus: [], internalStatus: [], idStatusUser: [],
      requestTypeIds: [], depositTransactionStatus: [], withdrawalTransactionStatus: [],
      nameColumnToSort: null, orderBy: -1, page: 1, perPage: 100, idTicket: '',
    },
    perPage: 100,
    // Больше страниц на один поиск не листаем (3 × 100 тикетов)
    maxPages: 3,
    // Пауза между запросами и повторы, если сайт перегружен (мс)
    requestDelay: 300,
    retries: 3,
    retryDelay: 1000,
    // Кошелёк короче этого не ищем: «1», «прп» и подобное совпадёт с чем угодно
    minWalletLength: 5,
    // Сколько картинок одного тикета сравнивать и предел размера стороны
    maxImagesPerTicket: 8,
    maxImageSide: 2400,
    // Ширина картинок в окне и сколько похожих пар показывать сразу
    shownImageWidth: 1080,
    shownPairs: 3,
  };

  // ==================================================================
  // ЛОГИКА СРАВНЕНИЯ — без страницы, проверяется тестами в Node
  // ==================================================================
  function createCore() {
    const str = (v) => (v == null ? '' : String(v).trim());

    // Номер перевода: без пробелов, дефисов и ведущих нулей; O и 0, I/L и 1
    // клиенты путают (76JGR10P / 76JGR1OP)
    function normNumber(v) {
      return str(v).toLowerCase().replace(/[^0-9a-zа-я]/g, '')
        .replace(/[oо]/g, '0').replace(/[il]/g, '1').replace(/^0+/, '');
    }

    // Кошелёк. Замаскированные (TR****01) одинаковы у разных людей — не сравниваем
    function normWallet(v) {
      const s = str(v);
      if (s.includes('*')) return '';
      return s.toLowerCase().replace(/[^0-9a-zа-я]/g, '').replace(/^0+/, '');
    }

    function parseAmount(v) {
      if (v == null || str(v) === '') return null;
      const n = Number(str(v).replace(/[\s ]/g, '').replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    }

    // Время без часового пояса: сравниваем тикеты между собой, пояс у них один
    function parseTime(v) {
      const s = str(v);
      let m = s.match(/^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d))?)?/);
      let p = m && [m[1], m[2], m[3], m[4], m[5], m[6]];
      if (!p) {
        m = s.match(/^(\d\d)\.(\d\d)\.(\d{4})(?:[T ](\d\d):(\d\d)(?::(\d\d))?)?/);
        p = m && [m[3], m[2], m[1], m[4], m[5], m[6]];
      }
      if (!p) return null;
      const [y, mo, d, h, mi, sec] = p.map((x) => Number(x || 0));
      return {
        ms: Date.UTC(y, mo - 1, d, h, mi, sec),
        minute: mi,
        // 00:00:00 — время не указали, известна только дата
        dateOnly: h === 0 && mi === 0 && sec === 0,
      };
    }

    // Номер годится для точного поиска: «1» или «P2P261225» (это просто дата) — нет
    function isUsefulNumber(v) {
      const n = normNumber(v);
      return n.length >= 6 && /\d{4}/.test(n) && !/^p2p\d{6}$/.test(n);
    }

    // Не больше одной другой цифры или один номер целиком внутри другого
    function isSimilarNumber(a, b) {
      const x = normNumber(a);
      const y = normNumber(b);
      if (x === y || !isUsefulNumber(a) || !isUsefulNumber(b)) return false;
      if (x.includes(y) || y.includes(x)) return true;
      if (x.length !== y.length) return false;
      let diff = 0;
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) diff++;
      return diff <= 1;
    }

    const same = (a, b) => a !== '' && a === b;

    // Имя файла на сайте — длинный хеш; короткие имена (image.jpg) не в счёт
    function fileKey(path) {
      const name = str(path).split('/').pop().toLowerCase();
      return name.replace(/\.[a-z0-9]+$/, '').length >= 16 ? name : '';
    }

    // Уже закрытые и зачисленные тикеты — дубль им опаснее всего
    const CLOSED = [
      'duplicated ticket', 'credited', 'closed', 'credited (fraud)', 'approved by agent',
      'credited to another account by agent', 'adjusted the amount (deposit)',
    ];
    function isClosed(status) {
      const s = str(status).toLowerCase().replace(/^\d+\s*[-–.]?\s*/, '').replace(/\s*\(m\)$/, '');
      return CLOSED.includes(s);
    }

    // Уровни: 3 — почти точно дубль, 2 — проверить глазами, 1 — слабый, 0 — не похож
    function compare(a, b) {
      const match = {};
      const reasons = [];
      const against = [];

      match.user = same(str(a.userId), str(b.userId));
      const samePerson = match.user || !!b.linked;
      const amountA = parseAmount(a.amount);
      const amountB = parseAmount(b.amount);
      match.amount = amountA !== null && amountA === amountB;
      const wa = normWallet(a.userWallet);
      const wb = normWallet(b.userWallet);
      match.userWallet = same(wa, wb);
      const ga = normWallet(a.agentWallet);
      const gb = normWallet(b.agentWallet);
      match.agentWallet = same(ga, gb);
      match.subagent = same(str(a.subagent).toLowerCase(), str(b.subagent).toLowerCase());
      match.transaction = same(str(a.transactionId), str(b.transactionId));

      const usefulBoth = isUsefulNumber(a.transferNumber) && isUsefulNumber(b.transferNumber);
      match.number = usefulBoth && normNumber(a.transferNumber) === normNumber(b.transferNumber);
      match.numberSimilar = !match.number && isSimilarNumber(a.transferNumber, b.transferNumber);
      match.numberCross =
        (isUsefulNumber(a.transferNumber) && same(normNumber(a.transferNumber), normNumber(b.transactionId))) ||
        (isUsefulNumber(b.transferNumber) && same(normNumber(b.transferNumber), normNumber(a.transactionId)));

      const ta = parseTime(a.paymentDate);
      const tb = parseTime(b.paymentDate);
      const timed = ta && tb && !ta.dateOnly && !tb.dateOnly;
      const minutes = timed ? Math.abs(ta.ms - tb.ms) / 60000 : null;
      match.time = minutes !== null && minutes <= 60;
      match.minute = timed && !match.time && ta.minute === tb.minute;
      match.date = !!(ta && tb && Math.floor(ta.ms / 864e5) === Math.floor(tb.ms / 864e5));

      const keysA = (a.files || []).map((f) => fileKey(f.path)).filter(Boolean);
      match.file = (b.files || []).some((f) => fileKey(f.path) && keysA.includes(fileKey(f.path)));

      // Получатель тот же: кошелёк агента, а если он где-то пуст — субагент
      const sameReceiver = match.agentWallet || ((!ga || !gb) && match.subagent);

      let level = 0;
      if (match.amount && samePerson) level = 1;
      if (match.amount && match.userWallet) level = Math.max(level, 1);
      if (match.amount && samePerson && match.userWallet && sameReceiver) level = match.time ? 3 : 2;
      if (match.amount && samePerson && match.time) level = Math.max(level, 2);
      if (match.amount && match.numberSimilar) level = Math.max(level, 2);
      if (match.amount && !samePerson && match.userWallet &&
          ((minutes !== null && minutes <= 10) || (match.minute && sameReceiver))) level = Math.max(level, 2);

      const conflict = usefulBoth && !match.number && !match.numberSimilar;
      if (conflict) against.push('номера перевода разные');
      const otherKind = a.paymentType && b.paymentType && str(a.paymentType) !== str(b.paymentType);
      if (otherKind) against.push('один тикет про депозит, другой про вывод');
      if (level > 0 && (conflict || otherKind)) level = Math.max(1, level - 1);
      // Сумма есть у обоих и разная — это только подсказка для точных совпадений
      if (amountA !== null && amountB !== null && !match.amount) against.push('сумма разная');

      // Точные признаки сильнее всего остального
      if (match.file) level = Math.max(level, match.amount ? 3 : 2);
      if (match.number || match.numberCross) level = Math.max(level, match.amount ? 3 : 2);
      if (match.transaction) level = 3;

      if (match.transaction) reasons.push('один Transaction ID');
      if (match.number) reasons.push('один номер перевода');
      if (match.numberCross) reasons.push('номер перевода равен Transaction ID другого тикета');
      if (match.file) reasons.push('приложен тот же файл');
      if (match.amount) reasons.push('сумма');
      if (match.numberSimilar) reasons.push('похожий номер перевода');
      if (match.time) reasons.push(minutes < 1 ? 'время платежа до минуты' : `время платежа ±${Math.round(minutes)} мин`);
      else if (match.minute) reasons.push('минуты платежа совпали, часы разные');
      else if (match.date) reasons.push('дата платежа');
      if (match.userWallet) reasons.push('кошелёк пользователя');
      if (match.agentWallet) reasons.push('кошелёк агента');
      if (match.subagent) reasons.push('субагент');
      if (!match.user) reasons.push(b.linked ? 'связанный аккаунт' : 'другой игрок');

      return { level, match, reasons, against, minutes, closed: isClosed(b.status) };
    }

    // Сначала сильные, внутри уровня — уже закрытые, затем где больше совпадений
    function rank(self, others) {
      const weight = (r) => Object.values(r.match).filter(Boolean).length;
      return others
        .filter((t) => t.ticketId !== self.ticketId)
        .map((ticket) => ({ ticket, ...compare(self, ticket) }))
        .sort((x, y) => y.level - x.level || Number(y.closed) - Number(x.closed) ||
          weight(y) - weight(x) || Number(y.ticket.ticketId) - Number(x.ticket.ticketId));
    }

    // Файлы из строки сайта: колонки приходят HTML-ссылками или путями
    function extractFiles(row) {
      const files = [];
      const seen = new Set();
      const add = (href, path) => {
        const key = path.replace(/^\/+/, '');
        if (!key || seen.has(key)) return;
        seen.add(key);
        files.push({ href, path: key });
      };
      const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"');
      Object.values(row).forEach((value) => {
        if (value == null || typeof value === 'number' || typeof value === 'boolean') return;
        const text = (typeof value === 'string' ? value : JSON.stringify(value)).replace(/\\\//g, '/').replace(/\\"/g, '"');
        const hrefRe = /href\s*=\s*(["'])(.*?)\1/gi;
        let m;
        while ((m = hrefRe.exec(text))) {
          const href = unescape(m[2]);
          const q = href.match(/^\/admin\/amazon\/?\?(?:.*&)?url=([^&]+)/) ||
            href.match(/^https?:\/\/[^/]+\/admin\/amazon\/?\?(?:.*&)?url=([^&]+)/);
          if (!q) continue;
          let path = q[1];
          try { path = decodeURIComponent(path); } catch (e) { /* оставляем как есть */ }
          add(href, path);
        }
        const pathRe = /WebUserDocuments\/[^\s"'<>?#\\&]+\.[a-z0-9]{2,5}/gi;
        while ((m = pathRe.exec(text.replace(/<a\b[\s\S]*?<\/a>/gi, ' ')))) {
          add('/admin/amazon/?url=/' + m[0], m[0]);
        }
      });
      return files;
    }

    // ── Поля ответа сайта ────────────────────────────────────────────
    // Часть имён известна из других скриптов, остальные узнаём, сверяя
    // таблицу на экране с ответом сайта по тем же тикетам.
    const KNOWN = {
      ticketId: ['idTicket'], status: ['nameExternalStatus'], transactionId: ['idTransaction'],
      userId: ['idUser'], userWallet: ['numberWallet'], agentWallet: ['walletAccountNumber'],
      subagent: ['nameSubagent'], country: ['nameCountry'], paymentType: ['idTypePayment'],
      txStatus: ['status', 'transactionStatusName'],
    };
    const GUESSED = {
      amount: {
        headers: ['amount'],
        names: [/^(amount|summa|sum)$/i, /^(?!.*(trans|fee|total)).*(amount|summa)/i],
      },
      transferNumber: {
        headers: ['unique transfer number'],
        names: [/^unique_?transfer_?number$/i, /unique.*(number|transfer)/i, /transfer_?number/i],
      },
      paymentDate: {
        headers: ['payment date', 'date of payment', 'payment creation date'],
        names: [/^(date_?payment|payment_?date)$/i, /(date|time).*payment|payment.*(date|time)/i],
      },
      created: {
        headers: ['date of creation', 'date created'],
        names: [/^date_?(create|created|creation|add)$/i, /^(create|created|creation)_?(date|at)$/i, /date.*creat|creat.*date/i],
      },
    };

    function sameCell(cell, value) {
      const c = str(cell).replace(/\s+/g, ' ');
      const v = str(value).replace(/\s+/g, ' ');
      if (c === v) return true;
      if (/^-?[\d\s.,]+$/.test(c) && /^-?[\d.,]+$/.test(v)) {
        const x = parseAmount(c);
        return x !== null && x === parseAmount(v);
      }
      const x = parseTime(c);
      const y = parseTime(v);
      return !!x && !!y && x.ms === y.ms;
    }

    // screen: [{ ticketId, cells: { 'amount': '1 200', ... } }], rows — ответ сайта
    function learnFields(rows, screen) {
      const fields = {};
      const byId = new Map(rows.map((r) => [str(r.idTicket), r]));
      const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
      const taken = new Set(Object.values(KNOWN).flat());
      Object.entries(GUESSED).forEach(([field, rule]) => {
        const free = keys.filter((k) => !taken.has(k));
        const nameRank = (k) => {
          const i = rule.names.findIndex((re) => re.test(k));
          return i === -1 ? rule.names.length : i;
        };
        let candidates = free.filter((k) => nameRank(k) < rule.names.length);
        const header = rule.headers.find((h) => screen.some((s) => h in s.cells));
        if (header) {
          const fits = free.filter((k) => {
            let hits = 0;
            for (const s of screen) {
              const r = byId.get(s.ticketId);
              if (!r || !(header in s.cells)) continue;
              const value = r[k];
              if (value !== null && typeof value === 'object') return false;
              if (!sameCell(s.cells[header], value)) return false;
              if (str(value) !== '') hits++;
            }
            return hits > 0;
          });
          // Экран важнее догадки по имени; имя решает, когда подошли несколько
          if (fits.length > 0) candidates = fits;
        }
        candidates.sort((x, y) => nameRank(x) - nameRank(y));
        if (candidates.length > 0) fields[field] = candidates[0];
      });
      return fields;
    }

    function toTicket(row, fields) {
      const pick = (names) => {
        for (const k of names) if (k in row && row[k] != null) return str(row[k]);
        return '';
      };
      const t = { files: extractFiles(row) };
      Object.entries(KNOWN).forEach(([field, names]) => { t[field] = pick(names); });
      Object.keys(GUESSED).forEach((field) => { t[field] = fields[field] ? pick([fields[field]]) : ''; });
      return t;
    }

    // Какое поле запроса заполняет фильтр «Main account ID». Имя на сайте
    // нам не известно: узнаём его, когда человек сам ищет через этот фильтр.
    function findMainAccountKey(body, typed) {
      const value = str(typed.main);
      if (value && !Object.entries(typed).some(([k, v]) => k !== 'main' && str(v) === value)) {
        const byValue = Object.keys(body).filter((k) => {
          const v = body[k];
          return v !== null && typeof v !== 'object' && str(v) === value;
        });
        if (byValue.length === 1) return byValue[0];
      }
      const byName = Object.keys(body).filter((k) => /main|master|parent/i.test(k) && /user|account|id/i.test(k));
      return byName.length === 1 ? byName[0] : null;
    }

    // ── Сравнение картинок ───────────────────────────────────────────
    // Вход: { w, h, g } — яркость 0…255. Ищем меньшую картинку в большей
    // без изменения масштаба: грубо по самым «пёстрым» кусочкам, потом
    // сверяем всю площадь блоками. Небольшой разброс яркости допускается:
    // пересохранение в JPEG меняет почти каждый пиксель.
    const COARSE = 4;
    const PATCH = 20;
    const BLOCK = 24;

    function shrink(m, k) {
      const w = Math.floor(m.w / k);
      const h = Math.floor(m.h / k);
      const g = new Float32Array(w * h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let s = 0;
          for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += m.g[(y * k + j) * m.w + x * k + i];
          g[y * w + x] = s / (k * k);
        }
      }
      return { w, h, g };
    }

    function verify(big, small, ox, oy, limit) {
      const bad = [];
      let total = 0;
      for (let y = 0; y + BLOCK <= small.h; y += BLOCK) {
        for (let x = 0; x + BLOCK <= small.w; x += BLOCK) {
          let s = 0;
          for (let j = 0; j < BLOCK; j += 2) {
            const a = (y + j) * small.w + x;
            const b = (oy + y + j) * big.w + ox + x;
            for (let i = 0; i < BLOCK; i += 2) s += Math.abs(small.g[a + i] - big.g[b + i]);
          }
          total++;
          if (s / ((BLOCK * BLOCK) / 4) > 8) {
            bad.push([x, y]);
            if (bad.length > limit) return null;
          }
        }
      }
      return { bad, total, share: total ? bad.length / total : 1, ox, oy };
    }

    function locate(first, second) {
      const swapped = second.w * second.h > first.w * first.h;
      const big = swapped ? second : first;
      const small = swapped ? first : second;
      if (small.w > big.w || small.h > big.h) return null;
      const hs = shrink(big, COARSE);
      const ns = shrink(small, COARSE);
      if (ns.w < PATCH || ns.h < PATCH) return null;

      const patches = [];
      for (let y = 0; y + PATCH <= ns.h; y += PATCH / 2) {
        for (let x = 0; x + PATCH <= ns.w; x += PATCH / 2) {
          let s = 0;
          let q = 0;
          for (let j = 0; j < PATCH; j++) {
            for (let i = 0; i < PATCH; i++) {
              const v = ns.g[(y + j) * ns.w + x + i];
              s += v;
              q += v * v;
            }
          }
          const n = PATCH * PATCH;
          patches.push({ x, y, variance: q / n - (s / n) ** 2 });
        }
      }
      // Однотонный кусок совпадёт с любым пустым местом — по нему не судим
      const picked = patches.filter((p) => p.variance > 60).sort((a, b) => b.variance - a.variance).slice(0, 3);
      const totalBlocks = Math.floor(small.w / BLOCK) * Math.floor(small.h / BLOCK);
      let best = null;
      const LIMIT = PATCH * PATCH * 40;
      for (const p of picked) {
        const found = [];
        for (let y = 0; y + PATCH <= hs.h; y++) {
          for (let x = 0; x + PATCH <= hs.w; x++) {
            let s = 0;
            for (let j = 0; j < PATCH && s < LIMIT; j++) {
              const a = (p.y + j) * ns.w + p.x;
              const b = (y + j) * hs.w + x;
              for (let i = 0; i < PATCH; i++) s += Math.abs(ns.g[a + i] - hs.g[b + i]);
            }
            if (s < LIMIT) found.push([s, x, y]);
          }
        }
        found.sort((a, b) => a[0] - b[0]);
        const spots = [];
        for (const [, x, y] of found) {
          if (spots.length >= 5) break;
          if (spots.some((q) => Math.abs(q[0] - x) < 3 && Math.abs(q[1] - y) < 3)) continue;
          spots.push([x, y]);
        }
        for (const [x, y] of spots) {
          for (let dy = -COARSE; dy <= COARSE; dy++) {
            for (let dx = -COARSE; dx <= COARSE; dx++) {
              const ox = (x - p.x) * COARSE + dx;
              const oy = (y - p.y) * COARSE + dy;
              if (ox < 0 || oy < 0 || ox + small.w > big.w || oy + small.h > big.h) continue;
              // Хуже уже найденного и хуже 10% отличий дальше не считаем
              const r = verify(big, small, ox, oy, best ? best.bad.length : totalBlocks * 0.1);
              if (r && (!best || r.share < best.share)) best = r;
            }
          }
        }
        if (best && best.bad.length === 0) break;
      }
      if (!best) return null;
      return { ...best, swapped, area: (small.w * small.h) / (big.w * big.h) };
    }

    // Что показать человеку. Чеки одного банка совпадают больше чем на 99%,
    // поэтому «есть отличия» — отдельный ответ, а не «почти та же картинка»
    function imageVerdict(found) {
      if (!found) return { kind: 'different', text: 'Картинки разные' };
      const fragment = found.area < 0.9;
      if (found.bad.length === 0) {
        return fragment
          ? { kind: 'fragment', text: 'Одна картинка вырезана из другой' }
          : { kind: 'same', text: 'Картинки совпадают' };
      }
      return {
        kind: 'marked',
        text: fragment ? 'Похоже на кусок другой картинки, но есть отличия' : 'Картинки похожи, но есть отличия',
      };
    }

    return {
      normNumber, normWallet, parseAmount, parseTime, isUsefulNumber, isSimilarNumber, isClosed,
      compare, rank, extractFiles, learnFields, toTicket, findMainAccountKey, locate, imageVerdict, BLOCK,
    };
  }
  const Core = createCore();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Core;
    return;
  }

  // ==================================================================
  // СТРАНИЦА
  // ==================================================================
  const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const isDark = pageWindow._THEME === 'dark';
  const T = isDark ? {
    bg: '#1C2128', panel: '#161B22', border: '#30363D', text: '#C9D1D9', strong: '#F0F6FC', dim: '#8B949E',
    match: '#5FD6E2', matchBg: 'rgba(42,191,207,.14)', hover: '#262C36', red: '#FF7B72', amber: '#E3A03B', gray: '#8B949E',
  } : {
    bg: '#fff', panel: '#F4F6F8', border: '#DFE1E6', text: '#42526E', strong: '#172B4D', dim: '#626F86',
    match: '#0B6E79', matchBg: 'rgba(42,191,207,.14)', hover: '#EBEEF2', red: '#C9372C', amber: '#A35200', gray: '#626F86',
  };
  const ACCENT = '#2ABFCF';
  const LEVELS = [
    { level: 3, color: T.red, title: 'Почти точно дубль', open: true },
    { level: 2, color: T.amber, title: 'Проверить', open: true },
    { level: 1, color: T.gray, title: 'Слабое совпадение', open: false },
    { level: 0, color: T.gray, title: 'Без совпадений', open: false },
  ];
  const MAIN_KEY_STORE = 'thd-main-account-key';
  const FIELDS_STORE = 'thd-fields';
  // На других страницах (paymentticketpriority) колонки и запросы свои,
  // поэтому имена полей узнаём только на списке платёжных запросов.
  const ON_LIST = location.pathname.toLowerCase().startsWith(CONFIG.listUrl);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const headerName = (s) => clean(s).replace(/[’‘`´]/g, "'").toLowerCase();

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === 'class') node.className = v;
      else if (k === 'style') node.style.cssText = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node[k] = v;
    });
    children.flat().forEach((c) => { if (c != null) node.append(c); });
    return node;
  }

  const css = `
    .thd-btn { display:inline-flex; align-items:center; gap:5px; height:24px; padding:0 8px; margin-left:6px; box-sizing:border-box;
      border:1px solid ${ACCENT}; border-radius:5px; background:transparent; color:${T.match}; font:600 11px/1 "Open Sans",Tahoma,Arial,sans-serif;
      white-space:nowrap; cursor:pointer; vertical-align:middle; transition:background .12s; }
    .thd-btn:hover { background:${T.matchBg}; }
    .thd-btn[data-level="3"] { border-color:${T.red}; color:${T.red}; }
    .thd-btn[data-level="2"] { border-color:${T.amber}; color:${T.amber}; }
    .thd-btn[data-level="0"] { border-color:${T.border}; color:${T.dim}; }

    #thd-overlay { position:fixed; inset:0; z-index:999990; background:rgba(9,18,32,.55); display:flex; align-items:center; justify-content:center; padding:24px; box-sizing:border-box; }
    #thd-modal { width:1320px; max-width:100%; max-height:100%; display:flex; flex-direction:column; overflow:hidden; background:${T.bg}; color:${T.text};
      border-radius:10px; box-shadow:0 16px 48px rgba(0,0,0,.35); font:13px/1.45 "Open Sans",Tahoma,Arial,sans-serif; font-variant-numeric:tabular-nums; text-align:left; }
    #thd-modal *, #thd-modal *::before { box-sizing:border-box; }
    #thd-modal button { font-family:inherit; }
    #thd-modal :focus-visible, .thd-btn:focus-visible { outline:2px solid ${ACCENT}; outline-offset:2px; }

    #thd-head { padding:16px 20px 14px; border-bottom:1px solid ${T.border}; }
    .thd-title { display:flex; align-items:center; gap:8px; }
    .thd-title h2 { margin:0 auto 0 0; font-size:18px; line-height:1.3; font-weight:700; color:${T.strong}; }
    .thd-summary { margin:4px 0 0; color:${T.text}; }
    .thd-warn { margin:10px 0 0; padding:8px 12px; border-radius:6px; background:${T.panel}; color:${T.strong}; }
    .thd-warn::before { content:"!"; display:inline-block; width:16px; height:16px; margin-right:8px; border-radius:50%; background:${T.amber}; color:${T.bg}; font-weight:700; font-size:11px; line-height:16px; text-align:center; }

    .thd-act { height:32px; padding:0 12px; border:1px solid ${T.border}; border-radius:6px; background:${T.bg}; color:${T.strong}; font-size:13px; font-weight:600; white-space:nowrap; cursor:pointer; transition:background .12s; }
    .thd-act:hover, .thd-act[aria-expanded="true"] { background:${T.hover}; }
    .thd-act.thd-main { border-color:#0B7A86; background:#0B7A86; color:#fff; }
    .thd-act.thd-main:hover { background:#096570; }
    .thd-close { width:32px; padding:0; font-size:20px; line-height:1; border-color:transparent; }

    #thd-body { overflow:auto; overscroll-behavior:contain; flex:1 1 auto; min-height:0; }
    .thd-table { width:100%; min-width:1080px; table-layout:fixed; border-collapse:separate; border-spacing:0; margin:0; }
    .thd-table th, .thd-table td { height:auto; border:0; text-align:left; vertical-align:top; overflow-wrap:anywhere; white-space:normal; }
    .thd-table thead th { position:sticky; top:0; z-index:3; height:32px; padding:0 12px; vertical-align:middle; background:${T.bg}; color:${T.dim}; font-size:12px; font-weight:600; }
    .thd-table td { padding:12px; background:${T.bg}; color:${T.text}; border-bottom:1px solid ${T.border}; font-size:13px; }
    .thd-table th:first-child, .thd-table td:first-child { padding-left:20px; }
    .thd-table th:last-child, .thd-table td:last-child { padding-right:20px; }
    .thd-table .thd-self td { position:sticky; top:32px; z-index:2; background:${T.panel}; color:${T.strong}; border-top:1px solid ${T.border}; }

    .thd-table .thd-group td { padding:18px 20px 6px; border-bottom:1px solid ${T.border}; }
    .thd-group button { display:inline-flex; align-items:center; gap:8px; padding:0; border:0; background:none; font-size:14px; font-weight:700; cursor:pointer; }
    .thd-group button::before { content:""; width:7px; height:7px; border-right:2px solid; border-bottom:2px solid; transform:rotate(-45deg); transition:transform .12s; }
    .thd-group button[aria-expanded="true"]::before { transform:translateY(-2px) rotate(45deg); }
    .thd-count { font-weight:600; color:${T.dim}; }

    .thd-line { display:block; }
    .thd-line + .thd-line { margin-top:4px; }
    .thd-label { display:block; font-size:11px; color:${T.dim}; font-weight:400; }
    .thd-hit { padding:0 5px; margin-left:-5px; border-radius:4px; background:${T.matchBg}; color:${T.match}; font-weight:600; -webkit-box-decoration-break:clone; box-decoration-break:clone; }
    .thd-sub { display:block; margin-top:2px; font-size:12px; color:${T.dim}; font-weight:400; }
    .thd-closed { color:${T.red}; font-weight:600; }
    .thd-remarks { margin:6px 0 0; padding:0; list-style:none; font-size:12px; color:${T.strong}; }
    .thd-remarks .thd-against { color:${T.red}; }
    .thd-id { padding:0; border:0; background:none; color:${T.strong}; font-size:14px; font-weight:700; cursor:pointer; }
    .thd-id::after { content:""; display:inline-block; width:9px; height:10px; margin-left:7px; border:1.5px solid ${T.dim}; border-radius:2px; box-shadow:2px -2px 0 -0.5px ${T.bg}, 2px -2px 0 1px ${T.dim}; opacity:.75; }
    .thd-id:hover { color:${T.match}; }
    .thd-id.thd-ok::after { width:5px; height:10px; border-width:0 2px 2px 0; border-color:${T.match}; border-radius:0; box-shadow:none; transform:rotate(45deg); opacity:1; }
    .thd-diff-char { background:${T.red}; color:${T.bg}; border-radius:2px; }

    .thd-empty { padding:44px 20px; text-align:center; }
    .thd-empty strong { display:block; margin-bottom:4px; font-size:16px; color:${T.strong}; }
    .thd-bar { height:3px; margin-top:12px; border-radius:2px; overflow:hidden; background:${T.border}; }
    .thd-bar::before { content:""; display:block; width:30%; height:100%; background:${ACCENT}; animation:thd-run 1.1s ease-in-out infinite alternate; }
    @keyframes thd-run { from { transform:translateX(0); } to { transform:translateX(233%); } }

    .thd-table td.thd-panel { padding:16px 20px 20px; background:${T.panel}; }
    .thd-panel .thd-note { margin:0; color:${T.text}; }
    .thd-pair { margin-top:16px; }
    .thd-pair h3 { margin:0; font-size:14px; font-weight:700; color:${T.strong}; }
    .thd-pair p { margin:2px 0 0; color:${T.dim}; }
    .thd-pics { display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-top:10px; align-items:start; }
    .thd-pics figure { margin:0; padding:12px; background:${T.bg}; border-radius:8px; text-align:center; }
    .thd-pics figcaption { margin-bottom:8px; font-weight:600; color:${T.strong}; }
    .thd-pics canvas { max-width:100%; max-height:52vh; vertical-align:top; cursor:zoom-in; }
    .thd-pics.thd-zoom canvas { width:100%; max-height:none; cursor:zoom-out; }

    #thd-foot { display:flex; align-items:center; gap:16px; padding:10px 20px; border-top:1px solid ${T.border}; font-size:12px; color:${T.dim}; }
    #thd-foot span { margin-right:auto; }
    .thd-link { padding:0; border:0; background:none; color:${T.dim}; font-size:12px; text-decoration:underline; cursor:pointer; }
    .thd-link:hover { color:${T.strong}; }
    @media (max-width:700px) { #thd-overlay { padding:0; } #thd-modal { height:100%; border-radius:0; } .thd-title { flex-wrap:wrap; } .thd-title h2 { flex:1 1 60%; } .thd-main { order:3; } }
    @media (prefers-reduced-motion:reduce) { .thd-bar::before { animation:none; width:100%; } .thd-group button::before { transition:none; } }
  `;
  document.head.append(el('style', { id: 'thd-style', textContent: css }));

  // ── Имя поля «Main account ID» в запросе ───────────────────────────
  // Перехват только смотрит на запрос списка, который отправила сама
  // страница, и запоминает имя поля. Значения нигде не сохраняются.
  let pageKeys = [];

  function filterValue(placeholder) {
    const want = headerName(placeholder);
    const field = [...document.querySelectorAll('input[placeholder], textarea[placeholder]')]
      .find((f) => headerName(f.placeholder) === want);
    return field ? field.value : '';
  }

  function noteListRequest(body) {
    if (!ON_LIST || typeof body !== 'string' || !body.includes('idTicket')) return;
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed !== 'object' || !('page' in parsed) || !('perPage' in parsed)) return;
    pageKeys = Object.keys(parsed);
    const key = Core.findMainAccountKey(parsed, {
      main: filterValue('Main account ID'),
      transactionAccount: filterValue('Transaction account ID'),
      ticket: filterValue('Ticket ID'),
      transaction: filterValue('Transaction ID'),
      number: filterValue('Unique transfer number'),
    });
    if (key) localStorage.setItem(MAIN_KEY_STORE, key);
  }

  const ownFetch = pageWindow.fetch;
  (function watchPageRequests() {
    const send = pageWindow.XMLHttpRequest.prototype.send;
    pageWindow.XMLHttpRequest.prototype.send = function (...args) {
      try { noteListRequest(args[0]); } catch (e) { /* чужому запросу не мешаем */ }
      return send.apply(this, args);
    };
    pageWindow.fetch = function (...args) {
      try { noteListRequest(args[1] && args[1].body); } catch (e) { /* см. выше */ }
      return ownFetch.apply(this, args);
    };
  })();

  // ── Запросы к сайту ────────────────────────────────────────────────
  class Stopped extends Error {}

  async function fetchPage(filter, page) {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/plain, */*',
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (typeof pageWindow._TIMEZONE === 'string') headers['X-Time-Zone'] = pageWindow._TIMEZONE;
    const meta = document.querySelector('meta[name="csrf-token"]');
    if (meta && meta.content) headers['X-CSRF-TOKEN'] = meta.content;
    const body = JSON.stringify({ ...CONFIG.listForm, ...filter, page, perPage: CONFIG.perPage });

    let problem = '';
    for (let attempt = 0; attempt <= CONFIG.retries; attempt++) {
      if (attempt > 0) await sleep(CONFIG.retryDelay * attempt);
      let resp;
      let text;
      try {
        resp = await ownFetch.call(pageWindow, CONFIG.listUrl, {
          method: 'POST', credentials: 'same-origin', cache: 'no-store', headers, body,
        });
        text = await resp.text();
      } catch (e) {
        problem = 'нет связи с сайтом';
        continue;
      }
      if (resp.status === 429 || resp.status >= 500) { problem = `сайт перегружен (${resp.status})`; continue; }
      if (resp.status === 401 || resp.status === 419 || /^\s*</.test(text)) {
        throw new Error('похоже, закончилась сессия: обновите страницу');
      }
      if (!resp.ok) throw new Error(`сайт ответил ${resp.status}`);
      let json;
      try { json = JSON.parse(text); } catch (e) { throw new Error('ответ сайта не читается'); }
      if (json && json.is_polling) { problem = 'сайт долго собирает ответ'; continue; }
      if (!json || json.success === false || !Array.isArray(json.data)) throw new Error('сайт ответил в незнакомом виде');
      return {
        rows: json.data.flat().filter((r) => r && typeof r === 'object' && r.idTicket != null),
        hasMore: !!(json.otherData && json.otherData.hasMore),
      };
    }
    throw new Error(problem);
  }

  async function fetchAll(filter, isStopped) {
    const rows = [];
    for (let page = 1; page <= CONFIG.maxPages; page++) {
      const res = await fetchPage(filter, page);
      if (isStopped()) throw new Stopped();
      rows.push(...res.rows);
      if (!res.hasMore) return { rows, cut: false };
      await sleep(CONFIG.requestDelay);
    }
    return { rows, cut: true };
  }

  // ── Таблица на экране ──────────────────────────────────────────────
  function tableHeaders(table) {
    return [...table.querySelectorAll('thead th')].map((th) => headerName(th.textContent));
  }

  // На странице приоритетов колонка с номером может называться иначе
  function ticketColumn(headers) {
    const exact = headers.indexOf('ticket id');
    if (exact !== -1 || ON_LIST) return exact;
    return headers.findIndex((h) => /^(id ticket|id of ticket|ticket|ticket (number|no\.?|№|#))$/.test(h));
  }

  // Подсветка дублей Team B дописывает в ячейку бейджи, а само значение
  // держит в .b-value
  function cellText(cell) {
    return clean((cell.querySelector('.b-value') || cell).textContent);
  }

  function ticketIdOf(row, headers) {
    const cell = row.children[ticketColumn(headers)];
    const m = cell && cellText(cell).match(/^\d+/);
    return m ? m[0] : '';
  }

  function readScreen(table) {
    const headers = tableHeaders(table);
    return [...table.querySelectorAll('tbody tr')].map((row) => {
      const cells = {};
      headers.forEach((h, i) => { if (h && row.children[i]) cells[h] = cellText(row.children[i]); });
      return { ticketId: ticketIdOf(row, headers), cells };
    }).filter((r) => r.ticketId).slice(0, CONFIG.perPage);
  }

  function knownFields(rows, screen) {
    const learned = Core.learnFields(rows, screen);
    if (ON_LIST) {
      localStorage.setItem(FIELDS_STORE, JSON.stringify(learned));
      return learned;
    }
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(FIELDS_STORE)) || {}; } catch (e) { /* узнаем заново */ }
    Object.entries(saved).forEach(([field, key]) => {
      if (rows.some((row) => key in row)) learned[field] = key;
    });
    return learned;
  }

  // ── Поиск ──────────────────────────────────────────────────────────
  async function findDuplicates(ticketId, screen, report, isStopped) {
    report('Читаю тикет…');
    const ids = [...new Set([ticketId, ...screen.map((s) => s.ticketId)])].slice(0, CONFIG.perPage);
    const first = await fetchPage({ idTicket: ids.join('\n') }, 1);
    if (isStopped()) throw new Stopped();
    const own = first.rows.find((r) => String(r.idTicket) === ticketId);
    if (!own) throw new Error('сайт не вернул этот тикет');
    const fields = knownFields(first.rows, screen);
    const self = Core.toTicket(own, fields);
    const notes = [];
    const found = new Map();
    const mainKey = localStorage.getItem(MAIN_KEY_STORE);

    const searches = [];
    if (self.userId) {
      searches.push(mainKey
        ? { name: 'Main account ID', filter: { [mainKey]: self.userId }, main: true }
        : { name: 'User ID', filter: { userId: self.userId }, keep: (t) => t.userId === self.userId });
      if (!mainKey) {
        notes.push('Связанные аккаунты пока не ищу: не знаю, как сайт называет фильтр «Main account ID». Один раз введите в него любой номер на странице List of payment queries и нажмите Apply, скрипт запомнит.');
      }
    }
    const wallet = Core.normWallet(self.userWallet);
    if (wallet.length >= CONFIG.minWalletLength) {
      searches.push({ name: 'кошелёк пользователя', filter: { numberWallet: self.userWallet }, keep: (t) => Core.normWallet(t.userWallet) === wallet });
    } else {
      notes.push(self.userWallet ? 'По кошельку пользователя не искал: он слишком короткий или скрыт звёздочками.' : 'По кошельку пользователя не искал: в тикете он пустой.');
    }
    const number = Core.normNumber(self.transferNumber);
    if (Core.isUsefulNumber(self.transferNumber)) {
      searches.push({ name: 'номер перевода', filter: { uniqueTransferNumber: self.transferNumber }, keep: (t) => Core.normNumber(t.transferNumber) === number });
      if (/^\d+$/.test(self.transferNumber)) {
        searches.push({ name: 'номер перевода среди Transaction ID', filter: { transactionId: self.transferNumber }, keep: (t) => t.transactionId === self.transferNumber });
      }
    }
    if (self.transactionId) {
      searches.push({ name: 'Transaction ID', filter: { transactionId: self.transactionId }, keep: (t) => t.transactionId === self.transactionId });
      searches.push({ name: 'Transaction ID среди номеров перевода', filter: { uniqueTransferNumber: self.transactionId }, keep: (t) => Core.normNumber(t.transferNumber) === Core.normNumber(self.transactionId) });
    }

    const done = [];
    for (const s of searches) {
      report(`Ищу: ${s.name}…`);
      await sleep(CONFIG.requestDelay);
      try {
        const res = await fetchAll(s.filter, isStopped);
        const tickets = res.rows.map((r) => Core.toTicket(r, fields));
        // Неизвестный фильтр сайт может молча пропустить и вернуть чужие
        // тикеты. Свой тикет обязан быть в выдаче по своему же аккаунту.
        if (s.main && !tickets.some((t) => t.ticketId === ticketId)) {
          notes.push(res.cut
            ? 'Поиск по Main account ID вернул слишком много тикетов, результат не использую.'
            : 'Поиск по Main account ID не вернул сам этот тикет, результат не использую.');
          const plain = await fetchAll({ userId: self.userId }, isStopped);
          plain.rows.map((r) => Core.toTicket(r, fields)).filter((t) => t.userId === self.userId)
            .forEach((t) => found.set(t.ticketId, t));
          done.push('User ID');
          continue;
        }
        tickets.filter(s.keep || (() => true)).forEach((t) => {
          const known = found.get(t.ticketId) || t;
          if (s.main && t.userId !== self.userId) known.linked = true;
          found.set(t.ticketId, known);
        });
        done.push(s.name);
        if (res.cut) notes.push(`Поиск «${s.name}»: тикетов больше ${CONFIG.maxPages * CONFIG.perPage}, проверены первые.`);
      } catch (e) {
        if (e instanceof Stopped) throw e;
        notes.push(`Поиск «${s.name}» не удался: ${e.message}.`);
      }
    }
    const missing = [['amount', 'сумму'], ['paymentDate', 'дату платежа'], ['transferNumber', 'номер перевода']]
      .filter(([f]) => !fields[f]).map(([, label]) => label);
    if (missing.length > 0) {
      notes.push(`Не нашёл в ответе сайта: ${missing.join(', ')}. ${ON_LIST ? 'Включите эти колонки в Column settings.' : 'Один раз проверьте любой тикет на странице List of payment queries с этими колонками.'} Если не поможет, скопируйте диагностику внизу окна и пришлите текст.`);
    }
    const diagnostics = [
      `Дубли тикета 0.4, ${location.hostname}`,
      `Поля ответа: ${[...new Set(first.rows.flatMap((r) => Object.keys(r)))].join(', ')}`,
      `Узнал: ${JSON.stringify(fields)}`,
      `Поля запроса страницы: ${pageKeys.join(', ') || 'запрос не пойман'}`,
      `Main account ID: ${mainKey || 'не известно'}`,
      `Колонки: ${[...new Set(screen.flatMap((s) => Object.keys(s.cells)))].join(', ')}`,
    ].join('\n');
    return { self, results: Core.rank(self, [...found.values()]), notes, done, diagnostics };
  }

  // ── Картинки ───────────────────────────────────────────────────────
  const IMAGE_RE = /\.(png|jpe?g|webp|gif|bmp)$/i;
  const imagesOf = (t) => t.files.filter((f) => IMAGE_RE.test(f.path)).slice(0, CONFIG.maxImagesPerTicket);
  const imageCache = new Map();

  function gmBlob(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET', url, responseType: 'blob', timeout: 30000,
        onload: (r) => (r.status >= 200 && r.status < 300 ? resolve(r.response) : reject(new Error(`сайт ответил ${r.status}`))),
        onerror: () => reject(new Error('файл не загрузился')),
        ontimeout: () => reject(new Error('файл грузится слишком долго')),
      });
    });
  }

  async function loadImage(file) {
    const url = new URL(file.href, location.origin);
    // Файлы берём только через просмотрщик админки
    if (!/^\/admin\/amazon\/?$/.test(url.pathname)) throw new Error('незнакомая ссылка на файл');
    const address = location.origin + url.pathname + url.search;
    let blob;
    try {
      const resp = await ownFetch.call(pageWindow, address, { credentials: 'same-origin' });
      if (!resp.ok) throw new Error(`сайт ответил ${resp.status}`);
      blob = await resp.blob();
    } catch (e) {
      // Сайт может перенаправить на хранилище, куда обычный запрос не пускают
      blob = await gmBlob(address);
    }
    const buffer = await blob.arrayBuffer();
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))].join('.');
    let bitmap;
    try { bitmap = await createImageBitmap(new Blob([buffer])); } catch (e) { throw new Error('это не картинка'); }
    return { bitmap, digest };
  }

  // Картинки проверяемого тикета нужны каждому сравнению — держим до
  // закрытия окна. Чужие грузим на одно сравнение и сразу отпускаем.
  function loadOwnImage(file) {
    if (!imageCache.has(file.path)) {
      const job = loadImage(file);
      imageCache.set(file.path, job);
      job.catch(() => imageCache.delete(file.path));
    }
    return imageCache.get(file.path);
  }

  function forgetOwnImages() {
    imageCache.forEach((job) => job.then((img) => img.bitmap.close(), () => {}));
    imageCache.clear();
  }

  // Поиск картинки в картинке считает отдельный поток, чтобы страница не
  // замирала. Если сайт его не разрешает, считаем здесь же.
  let worker = null;
  let workerBroken = false;
  let jobId = 0;
  const jobs = new Map(); // номер → { a, b, resolve }

  function locateImages(a, b) {
    if (workerBroken) return Promise.resolve(Core.locate(a, b));
    return new Promise((resolve) => {
      const id = ++jobId;
      jobs.set(id, { a, b, resolve });
      try {
        if (!worker) {
          const code = `const Core = (${createCore})(); onmessage = (e) => postMessage([e.data[0], Core.locate(e.data[1], e.data[2])]);`;
          worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
          worker.onmessage = (e) => finishJob(e.data[0], e.data[1]);
          worker.onerror = (e) => { e.preventDefault(); computeHere(); };
        }
        worker.postMessage([id, a, b]);
      } catch (e) {
        computeHere();
      }
    });
  }

  function finishJob(id, result) {
    const job = jobs.get(id);
    jobs.delete(id);
    if (job) job.resolve(result);
  }

  function computeHere() {
    workerBroken = true;
    [...jobs].forEach(([id, job]) => finishJob(id, Core.locate(job.a, job.b)));
  }

  // Прерывает счёт: ждать результата больше некому
  function stopWorker() {
    if (worker) worker.terminate();
    worker = null;
    [...jobs.keys()].forEach((id) => finishJob(id, null));
  }

  function draw(bitmap, scale) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bitmap.width * scale));
    c.height = Math.max(1, Math.round(bitmap.height * scale));
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(bitmap, 0, 0, c.width, c.height);
    return c;
  }

  function gray(canvas) {
    const { width: w, height: h } = canvas;
    const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const g = new Float32Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
    return { w, h, g };
  }

  function joinBlocks(blocks) {
    const left = new Set(blocks.map((b) => b.join()));
    const boxes = [];
    blocks.forEach((start) => {
      if (!left.delete(start.join())) return;
      const queue = [start];
      let [x0, y0] = start;
      let [x1, y1] = start;
      while (queue.length > 0) {
        const [x, y] = queue.pop();
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (const dy of [-1, 0, 1]) {
          for (const dx of [-2, -1, 0, 1, 2]) {
            const next = [x + dx * Core.BLOCK, y + dy * Core.BLOCK];
            if (left.delete(next.join())) queue.push(next);
          }
        }
      }
      boxes.push([x0, y0, x1 - x0 + Core.BLOCK, y1 - y0 + Core.BLOCK]);
    });
    return boxes;
  }

  // В окне хватает уменьшенной копии: полные размеры съедают память вкладки
  function toShow(canvas) {
    return canvas.width <= CONFIG.shownImageWidth ? canvas : draw(canvas, CONFIG.shownImageWidth / canvas.width);
  }

  async function compareImages(a, b) {
    const side = Math.max(a.bitmap.width, a.bitmap.height, b.bitmap.width, b.bitmap.height);
    const scale = Math.min(1, CONFIG.maxImageSide / side);
    let ca = draw(a.bitmap, scale);
    let cb = draw(b.bitmap, scale);
    if (a.digest === b.digest) return { ca: toShow(ca), cb: toShow(cb), verdict: { kind: 'same', text: 'Это один и тот же файл' } };
    let found = await locateImages(gray(ca), gray(cb));
    const ratioA = a.bitmap.width / a.bitmap.height;
    const ratioB = b.bitmap.width / b.bitmap.height;
    if (!found && a.bitmap.width !== b.bitmap.width && Math.abs(ratioA / ratioB - 1) < 0.02) {
      // Та же картинка в другом размере: приводим к меньшей ширине
      const width = Math.min(ca.width, cb.width, 720);
      const da = draw(a.bitmap, width / a.bitmap.width);
      const db = draw(b.bitmap, width / b.bitmap.width);
      const h = Math.min(da.height, db.height);
      const cut = (c) => { const o = document.createElement('canvas'); o.width = width; o.height = h; o.getContext('2d').drawImage(c, 0, 0); return o; };
      const ea = cut(da);
      const eb = cut(db);
      found = await locateImages(gray(ea), gray(eb));
      if (found) { ca = ea; cb = eb; }
    }
    const verdict = Core.imageVerdict(found);
    if (!found) return { verdict };
    const big = found.swapped ? cb : ca;
    const small = found.swapped ? ca : cb;
    const outline = (c, color, x, y, w, h) => {
      const p = c.getContext('2d');
      p.strokeStyle = color;
      p.lineWidth = Math.max(2, Math.round(c.width / 270));
      p.strokeRect(x, y, w, h);
    };
    if (found.area < 0.9) outline(big, ACCENT, found.ox, found.oy, small.width, small.height);
    // Соседние блоки обводим одной рамкой с отступом, чтобы не закрыть цифры
    joinBlocks(found.bad).forEach(([x, y, w, h]) => {
      const pad = 6;
      outline(small, '#E5484D', x - pad, y - pad, w + pad * 2, h + pad * 2);
      outline(big, '#E5484D', found.ox + x - pad, found.oy + y - pad, w + pad * 2, h + pad * 2);
    });
    return { ca: toShow(ca), cb: toShow(cb), verdict };
  }

  // Наполняет раскрытый блок. true — сравнение дошло до конца, false — блок закрыли
  async function fillPanel(self, other, box, isStopped) {
    const mine = imagesOf(self);
    const theirs = imagesOf(other);
    const status = el('p', { class: 'thd-note', textContent: 'Загружаю скриншоты…' });
    box.replaceChildren(status);
    // Блок могли открыть и сразу закрыть — тогда ничего не грузим
    await sleep(200);
    if (isStopped()) return false;
    const errors = new Set();
    const loaded = [];
    const load = async (t, files, get) => {
      const out = [];
      for (const f of files) {
        if (isStopped()) break;
        try {
          const img = await get(f);
          // Один и тот же файл бывает приложен к тикету несколько раз
          if (!out.some((x) => x.digest === img.digest)) out.push(img);
        } catch (e) { errors.add(`${t.ticketId}: ${e.message}`); }
      }
      return out;
    };
    const order = { same: 3, fragment: 3, marked: 2 };
    const similar = [];
    let checked = 0;
    try {
      const a = await load(self, mine, loadOwnImage);
      const b = await load(other, theirs, async (f) => {
        const img = await loadImage(f);
        loaded.push(img);
        return img;
      });
      for (const x of a) {
        for (const y of b) {
          if (isStopped()) return false;
          status.textContent = `Сравниваю: ${checked + 1} из ${a.length * b.length}…`;
          await sleep(0); // даём странице перерисоваться
          const r = await compareImages(x, y);
          checked++;
          if (order[r.verdict.kind]) similar.push(r);
        }
      }
    } finally {
      loaded.forEach((img) => img.bitmap.close());
    }
    if (isStopped()) return false;

    const parts = [];
    if (checked > 0) {
      parts.push(similar.length > 0
        ? `Похожих пар: ${similar.length} из ${checked}.`
        : `Проверено пар: ${checked}, одинаковых картинок и вырезанных кусков не нашёл.`);
    }
    if (errors.size > 0) parts.push(`Не загрузилось: ${[...errors].join('; ')}.`);
    status.textContent = parts.join(' ');
    similar.sort((p, q) => order[q.verdict.kind] - order[p.verdict.kind]);
    const show = (list) => list.forEach((p) => {
      const pics = el('div', { class: 'thd-pics', title: 'Нажмите, чтобы увеличить обе картинки' },
        el('figure', {}, el('figcaption', { textContent: `Проверяемый ${self.ticketId}` }), p.ca),
        el('figure', {}, el('figcaption', { textContent: other.ticketId }), p.cb));
      pics.addEventListener('click', (e) => { if (e.target.tagName === 'CANVAS') pics.classList.toggle('thd-zoom'); });
      const hint = { marked: 'Отличия обведены красным, сверьте цифры.', fragment: 'Найденное место обведено на большой картинке.' }[p.verdict.kind];
      box.append(el('section', { class: 'thd-pair' },
        el('h3', { textContent: p.verdict.text }), hint ? el('p', { textContent: hint }) : null, pics));
    });
    show(similar.slice(0, CONFIG.shownPairs));
    const hidden = similar.slice(CONFIG.shownPairs);
    if (hidden.length > 0) {
      const more = el('button', { type: 'button', class: 'thd-act', style: 'margin-top:16px', textContent: `Показать ещё пары (${hidden.length})` });
      more.addEventListener('click', () => { more.remove(); show(hidden); });
      box.append(more);
    }
    return errors.size === 0;
  }

  // Скриншоты раскрываются под строкой тикета. Открыт всегда один блок:
  // повторный клик его закрывает, клик у другого тикета — переключает.
  // Готовое сравнение запоминается, незаконченное при закрытии прерывается.
  function createPanels(self) {
    const ready = new Map(); // ticketId → готовое содержимое
    let current = null;
    function close() {
      if (!current) return;
      current.stopped = true;
      stopWorker();
      current.row.remove();
      current.button.textContent = current.label;
      current.button.setAttribute('aria-expanded', 'false');
      current = null;
    }
    async function toggle(ticket, afterRow, button) {
      const wasOpen = current && current.button === button;
      close();
      if (wasOpen) return;
      const box = ready.get(ticket.ticketId) || el('div');
      const row = el('tr', {}, el('td', { class: 'thd-panel', colSpan: afterRow.children.length }, box));
      const panel = { row, button, after: afterRow, label: button.textContent, stopped: false };
      current = panel;
      button.textContent = 'Свернуть';
      button.setAttribute('aria-expanded', 'true');
      afterRow.after(row);
      if (ready.has(ticket.ticketId)) return;
      try {
        if (await fillPanel(self, ticket, box, () => panel.stopped)) ready.set(ticket.ticketId, box);
      } catch (e) {
        box.replaceChildren(el('p', { class: 'thd-note', textContent: `Сравнить не получилось: ${e.message}.` }));
      }
    }
    const isUnder = (row) => !!current && current.after === row;
    return { toggle, close, isUnder };
  }

  // ── Окно ───────────────────────────────────────────────────────────
  async function copy(text, button, okText) {
    const label = button.textContent;
    let ok = true;
    try { await navigator.clipboard.writeText(text); } catch (e) { ok = false; }
    if (button.classList.contains('thd-id')) {
      button.classList.toggle('thd-ok', ok);
      setTimeout(() => button.classList.remove('thd-ok'), 1200);
      return;
    }
    // Ширину держим, чтобы соседние кнопки не прыгали
    button.style.minWidth = `${button.offsetWidth}px`;
    button.disabled = true;
    button.textContent = ok ? okText : 'Не скопировалось';
    setTimeout(() => { button.textContent = label; button.disabled = false; }, 1200);
  }

  // Значение в ячейке: совпавшее с проверяемым тикетом подсвечено
  function value(text, hit) {
    return el('span', { class: hit ? 'thd-hit' : '', textContent: text || '—' });
  }

  function line(label, node, sub) {
    return el('span', { class: 'thd-line' }, el('span', { class: 'thd-label', textContent: label }), node,
      sub ? el('span', { class: 'thd-sub', textContent: sub }) : null);
  }

  const sub = (text) => (text ? el('span', { class: 'thd-sub', textContent: text }) : null);

  function timeRemark(r) {
    if (r.match.time) return r.minutes < 1 ? 'в ту же минуту' : `разница ${Math.round(r.minutes)} мин`;
    if (r.match.minute) return 'минуты те же, часы другие';
    return r.match.date ? 'в тот же день' : '';
  }

  function numberNode(t, self, r) {
    if (!r || !r.match.numberSimilar || t.transferNumber.length !== self.transferNumber.length) {
      return value(t.transferNumber, r && (r.match.number || r.match.numberCross));
    }
    // Похожий номер: сразу видно, какая цифра другая
    return el('span', { class: 'thd-hit' }, [...t.transferNumber].map((ch, i) => (ch === self.transferNumber[i]
      ? ch : el('span', { class: 'thd-diff-char', textContent: ch }))));
  }

  const COLUMNS = [
    ['Тикет', 21], ['Сумма и платёж', 14], ['Игрок', 11], ['Кошельки', 17], ['Номера', 16], ['Субагент', 13], ['Скриншоты', 12],
  ];

  function ticketRow(self, r, onCompare) {
    const t = r ? r.ticket : self;
    const m = r ? r.match : {};
    const tr = el('tr', { class: r ? '' : 'thd-self' });

    const id = el('button', { type: 'button', class: 'thd-id', title: 'Скопировать Ticket ID', textContent: t.ticketId });
    id.addEventListener('click', () => copy(t.ticketId, id));
    const remarks = [];
    if (r) {
      // Только то, чего не видно по подсветке в ячейках
      if (m.file) remarks.push(['Приложен тот же файл']);
      if (m.numberCross) remarks.push(['Номер перевода одного равен Transaction ID другого']);
      if (m.numberSimilar) remarks.push(['Номера перевода похожи']);
      r.against.filter((x) => r.level > 0 || x !== 'сумма разная')
        .forEach((x) => remarks.push([x[0].toUpperCase() + x.slice(1), 'thd-against']));
    }
    const ticket = el('td', {}, id,
      el('span', { class: 'thd-sub' }, r && r.closed ? el('span', { class: 'thd-closed', textContent: `${t.status}, уже закрыт` }) : t.status || '—'),
      t.created ? sub(`создан ${t.created.replace(/:\d\d$/, '')}`) : null,
      remarks.length > 0 ? el('ul', { class: 'thd-remarks' }, remarks.map(([text, cls]) => el('li', { class: cls || '', textContent: text }))) : null);

    const person = r && !m.user ? (t.linked ? 'связанный аккаунт' : 'другой игрок') : '';
    const shots = el('td');
    const count = imagesOf(t).length;
    if (!r || count === 0 || imagesOf(self).length === 0) {
      shots.append(count > 0 ? String(count) : 'нет');
    } else {
      const b = el('button', { type: 'button', class: 'thd-act', textContent: `Сравнить (${count})` });
      b.setAttribute('aria-expanded', 'false');
      b.addEventListener('click', () => onCompare(t, tr, b));
      shots.append(b);
    }
    tr.append(ticket,
      el('td', {}, value(t.amount, m.amount), el('span', { class: 'thd-line' }, value(t.paymentDate, m.time || m.minute)), r ? sub(timeRemark(r)) : null),
      el('td', {}, value(t.userId, m.user), sub(person)),
      el('td', {}, line('пользователя', value(t.userWallet, m.userWallet)), line('агента', value(t.agentWallet, m.agentWallet))),
      el('td', {}, line('перевода', numberNode(t, self, r)), line('Transaction ID', value(t.transactionId, m.transaction || m.numberCross))),
      el('td', {}, value(t.subagent, m.subagent)),
      shots);
    return tr;
  }

  function resultTable(self, results, panels) {
    const body = el('tbody', {}, ticketRow(self, null));
    const groups = LEVELS.map((g) => ({ ...g, list: results.filter((r) => r.level === g.level) })).filter((g) => g.list.length > 0);
    groups.forEach((g) => {
      const button = el('button', { type: 'button', style: `color:${g.color}` }, g.title, el('span', { class: 'thd-count', textContent: String(g.list.length) }));
      const head = el('tr', { class: 'thd-group' }, el('td', { colSpan: COLUMNS.length }, button));
      let rows = null;
      const setOpen = (open) => {
        button.setAttribute('aria-expanded', String(open));
        if (open) {
          rows = rows || g.list.map((r) => ticketRow(self, r, panels.toggle));
          head.after(...rows);
        } else if (rows) {
          if (rows.some((row) => panels.isUnder(row))) panels.close();
          rows.forEach((row) => row.remove());
        }
      };
      body.append(head);
      // Слабые совпадения раскрыты, только если ничего сильнее нет
      setOpen(g.open || (g.level === 1 && groups[0] === g));
      button.addEventListener('click', () => setOpen(button.getAttribute('aria-expanded') !== 'true'));
    });
    return el('table', { class: 'thd-table' },
      el('colgroup', {}, COLUMNS.map(([, width]) => el('col', { style: `width:${width}%` }))),
      el('thead', {}, el('tr', {}, COLUMNS.map(([name]) => el('th', { textContent: name, scope: 'col' })))), body);
  }

  let closeCurrent = null;

  async function openWindow(ticketId, screen, opener) {
    if (closeCurrent) closeCurrent();
    let stopped = false;
    let panels = null;
    const main = el('button', { type: 'button', class: 'thd-act thd-main', hidden: true });
    const closeButton = el('button', { type: 'button', class: 'thd-act thd-close', title: 'Закрыть (Esc)', textContent: '×', onclick: () => close() });
    closeButton.setAttribute('aria-label', 'Закрыть');
    const summary = el('p', { class: 'thd-summary', textContent: 'Читаю тикет…' });
    summary.setAttribute('role', 'status');
    const bar = el('div', { class: 'thd-bar' });
    const head = el('div', { id: 'thd-head' },
      el('div', { class: 'thd-title' }, el('h2', { textContent: `Дубли тикета ${ticketId}` }), main, closeButton), summary, bar);
    const modal = el('div', { id: 'thd-modal' }, head);
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', `Дубли тикета ${ticketId}`);
    const overlay = el('div', { id: 'thd-overlay' }, modal);
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab') return;
      // Tab не должен уходить на страницу под окном
      const items = [...modal.querySelectorAll('button')].filter((b) => b.offsetParent && !b.disabled);
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      if (document.activeElement === edge || !modal.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? items[items.length - 1] : items[0]).focus();
      }
    };
    const pageOverflow = document.documentElement.style.overflow;
    function close() {
      stopped = true;
      overlay.remove();
      document.documentElement.style.overflow = pageOverflow;
      document.removeEventListener('keydown', onKey, true);
      if (panels) panels.close();
      forgetOwnImages();
      stopWorker();
      closeCurrent = null;
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    }
    closeCurrent = close;
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onKey, true);
    document.documentElement.style.overflow = 'hidden';
    document.body.append(overlay);
    closeButton.focus({ preventScroll: true });

    let data;
    try {
      data = await findDuplicates(ticketId, screen, (text) => { summary.textContent = text; }, () => stopped);
    } catch (e) {
      if (stopped) return;
      bar.remove();
      summary.textContent = 'Проверить не получилось.';
      head.append(el('p', { class: 'thd-warn', textContent: `${e.message[0].toUpperCase()}${e.message.slice(1)}.` }));
      return;
    }
    if (stopped) return;
    bar.remove();

    const { self, results, notes, done } = data;
    const strong = results.filter((r) => r.level >= 2);
    const total = results.length;
    if (done.length === 0) {
      summary.textContent = 'Поиск не выполнен, о дублях судить нельзя.';
    } else if (strong.length > 0) {
      const closed = strong.filter((r) => r.closed).length;
      summary.textContent = `Возможных дублей: ${strong.length}` +
        `${closed > 0 ? `, из них уже закрыто: ${closed}` : ''}. Всего похожих и связанных тикетов: ${total}.`;
    } else {
      summary.textContent = total > 0 ? `Сильных совпадений нет. Просмотрено связанных тикетов: ${total}.` : 'Дублей не нашёл.';
    }
    notes.forEach((n) => head.append(el('p', { class: 'thd-warn', textContent: n })));

    panels = createPanels(self);
    const body = el('div', { id: 'thd-body' }, resultTable(self, results, panels));
    if (total === 0 && done.length > 0) {
      body.append(el('div', { class: 'thd-empty' }, el('strong', { textContent: 'Других тикетов нет' }), 'Ни у этого игрока, ни с тем же кошельком или номером.'));
    }
    const diagnostics = el('button', { type: 'button', class: 'thd-link', textContent: 'Скопировать диагностику', title: 'Имена полей сайта, без данных тикетов' });
    diagnostics.addEventListener('click', () => copy(data.diagnostics, diagnostics, 'Скопировано'));
    modal.append(body, el('div', { id: 'thd-foot' },
      el('span', { textContent: done.length > 0 ? `Искал по: ${done.join(', ')}. Подсвечено то, что совпало с проверяемым тикетом.` : '' }), diagnostics));

    if (strong.length > 0) {
      main.textContent = `Скопировать с дублями (${strong.length + 1})`;
      main.title = 'Номер проверяемого тикета и всех возможных дублей, по одному в строке';
      main.hidden = false;
      main.addEventListener('click', () => copy([ticketId, ...strong.map((r) => r.ticket.ticketId)].join('\n'), main, 'Скопировано'));
    }
    if (done.length > 0) {
      checked.set(ticketId, { level: strong.length > 0 ? strong[0].level : 0, count: strong.length });
      addButtons();
    }
  }

  // Что уже проверили, пока открыта страница: ticketId → { level, count }
  const checked = new Map();

  // ── Кнопка в строке ────────────────────────────────────────────────
  // После проверки кнопка помнит результат. Меняем её, только если он другой:
  // за изменениями страницы следит наблюдатель, иначе он вызовет нас снова.
  function labelButton(btn, ticketId) {
    const result = checked.get(ticketId);
    const text = !result ? 'Дубли' : result.count > 0 ? `Дубли: ${result.count}` : 'Дублей нет';
    if (btn.textContent === text && (btn.dataset.level || '') === (result ? String(result.level) : '')) return;
    btn.textContent = text;
    btn.title = result ? 'Проверить ещё раз' : 'Найти возможные дубли этого тикета';
    if (result) btn.dataset.level = String(result.level);
    else delete btn.dataset.level;
  }

  function addButtons() {
    document.querySelectorAll(ON_LIST ? '.table-wrapper table' : 'table:not(.thd-table)').forEach((table) => {
      const headers = tableHeaders(table);
      const idColumn = ticketColumn(headers);
      if (idColumn === -1) return;
      const usual = ['ticket history', 'actions'].map((h) => headers.indexOf(h)).find((i) => i !== -1);
      // Вне основного списка этих колонок может не быть: ставим рядом с номером
      const place = usual === undefined && !ON_LIST ? idColumn : usual;
      if (place === undefined) return;
      table.querySelectorAll('tbody tr').forEach((row) => {
        const cell = row.children[place];
        const ticketId = cell && ticketIdOf(row, headers);
        if (!ticketId) return;
        const ready = cell.querySelector('.thd-btn');
        if (ready) { labelButton(ready, ticketId); return; }
        const btn = el('button', { type: 'button', class: 'thd-btn' });
        labelButton(btn, ticketId);
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          // Номер читаем в момент клика: сайт переиспользует строки таблицы
          const id = ticketIdOf(row, tableHeaders(table));
          if (id) openWindow(id, readScreen(table), btn);
        });
        cell.append(btn);
      });
    });
  }

  addButtons();
  new MutationObserver(addButtons).observe(document.body, { childList: true, subtree: true });
})();
