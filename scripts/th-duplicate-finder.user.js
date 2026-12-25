// ==UserScript==
// @name         TH Management — Дубли тикета
// @namespace    th-management-duplicate-finder
// @version      0.2
// @description  Кнопка у каждого тикета в списке платёжных запросов: ищет другие тикеты этого игрока (Main account ID), тикеты с тем же кошельком пользователя, номером перевода и Transaction ID, сравнивает их с исходным и показывает возможные дубли в окне — с оценкой, совпавшими полями и сравнением скриншотов. Только читает: в тикетах ничего не меняется.
// @match        https://th-managment.com/en/admin/backoffice/paymentsupport*
// @match        https://my-managment.com/en/admin/backoffice/paymentsupport*
// @match        https://managment.io/en/admin/backoffice/paymentsupport*
// @match        https://webmanegment.com/en/admin/backoffice/paymentsupport*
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
    shownImageWidth: 720,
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

      return { level, match, reasons, against, closed: isClosed(b.status) };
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
      if (!found) return { kind: 'different', text: 'картинки разные' };
      const fragment = found.area < 0.9;
      if (found.bad.length === 0) {
        return fragment
          ? { kind: 'fragment', text: 'одна картинка — кусок другой' }
          : { kind: 'same', text: 'картинки совпадают' };
      }
      return {
        kind: 'marked',
        text: `${fragment ? 'похоже на кусок другой картинки' : 'картинки очень похожи'}, отличия обведены красным: проверьте цифры`,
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
    bg: '#1C2128', panel: '#161B22', border: '#30363D', text: '#C9D1D9', strong: '#E6EDF3', dim: '#8B949E',
    hit: 'rgba(42,191,207,.22)', bad: '#ff7b72',
  } : {
    bg: '#fff', panel: '#F6F7F8', border: '#DFE1E6', text: '#42526E', strong: '#172B4D', dim: '#6B778C',
    hit: 'rgba(42,191,207,.20)', bad: '#C9372C',
  };
  const ACCENT = '#2ABFCF';
  const LEVELS = {
    3: { color: '#D64545', label: 'Почти точно дубль' },
    2: { color: '#D9822B', label: 'Проверить' },
    1: { color: '#7A869A', label: 'Слабое совпадение' },
  };
  const MAIN_KEY_STORE = 'thd-main-account-key';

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
    .thd-btn { display:inline-flex; align-items:center; justify-content:center; height:24px; padding:0 8px; margin-left:6px;
      border:none; border-radius:5px; background:${ACCENT}; color:#fff; font:600 11px "Open Sans",Tahoma,Arial,sans-serif; cursor:pointer; vertical-align:middle; }
    .thd-btn:hover { background:#1fa8b8; }
    #thd-overlay { position:fixed; inset:0; z-index:999990; background:rgba(0,0,0,.5); display:flex; align-items:center; justify-content:center; padding:20px; box-sizing:border-box; }
    #thd-modal { width:1480px; max-width:100%; max-height:94vh; display:flex; flex-direction:column; background:${T.bg}; color:${T.text};
      border:1px solid ${T.border}; border-radius:10px; box-shadow:0 8px 24px rgba(0,0,0,.35); font:12px/1.45 "Open Sans",Tahoma,Arial,sans-serif; }
    #thd-head { display:flex; align-items:center; gap:10px; padding:12px 16px; border-bottom:1px solid ${T.border}; }
    #thd-head h2 { margin:0; flex:1; font-size:15px; font-weight:700; color:${T.strong}; }
    #thd-body { overflow:auto; padding:14px 16px; }
    .thd-act { padding:6px 12px; border:1px solid ${T.border}; border-radius:6px; background:${T.panel}; color:${T.strong}; font-size:12px; font-weight:600; font-family:inherit; white-space:nowrap; cursor:pointer; }
    .thd-act:hover { border-color:${ACCENT}; }
    .thd-act:disabled { opacity:.6; cursor:default; }
    .thd-note { margin:0 0 10px; color:${T.dim}; }
    .thd-warn { margin:0 0 10px; padding:8px 11px; border-radius:6px; border:1px solid #D9822B; color:${T.strong}; background:rgba(217,130,43,.12); }
    .thd-scroll { overflow-x:auto; }
    .thd-table { border-collapse:collapse; width:100%; }
    .thd-table th { text-align:left; padding:6px 8px; font-size:11px; font-weight:600; color:${T.dim}; border-bottom:1px solid ${T.border}; white-space:nowrap; background:none; }
    .thd-table td { padding:8px; vertical-align:top; border-bottom:1px solid ${T.border}; color:${T.text}; overflow-wrap:anywhere; min-width:64px; text-align:left; background:none; }
    .thd-table .thd-self td { background:${T.panel}; color:${T.strong}; font-weight:600; }
    .thd-table td.thd-hit { background:${T.hit}; color:${T.strong}; }
    .thd-level { display:inline-block; padding:2px 8px; border-radius:999px; color:#fff; font-weight:600; white-space:nowrap; }
    .thd-why { margin-top:5px; min-width:190px; max-width:260px; }
    .thd-against { color:${T.bad}; }
    .thd-closed { display:block; margin-top:3px; font-weight:600; color:${T.bad}; }
    .thd-id { border:none; background:none; padding:0; color:inherit; font-size:12px; font-weight:600; font-family:inherit; text-decoration:underline; cursor:pointer; }
    .thd-same-char { background:${T.hit}; }
    .thd-diff-char { background:#D64545; color:#fff; }
    .thd-table td.thd-panel { padding:12px 16px 16px; background:${T.panel}; }
    .thd-panel h3 { margin:12px 0 8px; font-size:13px; font-weight:600; color:${T.strong}; }
    .thd-panel .thd-note { margin:0; }
    .thd-pics { display:flex; gap:12px; flex-wrap:wrap; }
    .thd-pics figure { margin:0; flex:1 1 280px; max-width:460px; }
    .thd-pics figcaption { margin-bottom:4px; color:${T.dim}; }
    .thd-pics canvas, .thd-pics img { max-width:100%; max-height:70vh; border:1px solid ${T.border}; }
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
    if (typeof body !== 'string' || !body.includes('idTicket')) return;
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

  // Подсветка дублей Team B дописывает в ячейку бейджи, а само значение
  // держит в .b-value
  function cellText(cell) {
    return clean((cell.querySelector('.b-value') || cell).textContent);
  }

  function ticketIdOf(row, headers) {
    const cell = row.children[headers.indexOf('ticket id')];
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

  // ── Поиск ──────────────────────────────────────────────────────────
  async function findDuplicates(ticketId, screen, report, isStopped) {
    report('Читаю тикет…');
    const ids = [...new Set([ticketId, ...screen.map((s) => s.ticketId)])].slice(0, CONFIG.perPage);
    const first = await fetchPage({ idTicket: ids.join('\n') }, 1);
    if (isStopped()) throw new Stopped();
    const own = first.rows.find((r) => String(r.idTicket) === ticketId);
    if (!own) throw new Error('сайт не вернул этот тикет');
    const fields = Core.learnFields(first.rows, screen);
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
        notes.push('Связанные аккаунты пока не ищу: не знаю, как сайт называет фильтр «Main account ID». Один раз введите в него любой номер и нажмите Apply, скрипт запомнит.');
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
      notes.push(`Не нашёл в ответе сайта: ${missing.join(', ')}. Включите эти колонки в Column settings. Если не поможет, нажмите «Диагностика» и пришлите текст.`);
    }
    const diagnostics = [
      `Дубли тикета 0.2, ${location.hostname}`,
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
    if (a.digest === b.digest) return { ca: toShow(ca), cb: toShow(cb), verdict: { kind: 'same', text: 'это один и тот же файл' } };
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
      box.append(
        el('h3', { textContent: p.verdict.text[0].toUpperCase() + p.verdict.text.slice(1) }),
        el('div', { class: 'thd-pics' },
          el('figure', {}, el('figcaption', { textContent: self.ticketId }), p.ca),
          el('figure', {}, el('figcaption', { textContent: other.ticketId }), p.cb)));
    });
    show(similar.slice(0, CONFIG.shownPairs));
    const hidden = similar.slice(CONFIG.shownPairs);
    if (hidden.length > 0) {
      const more = el('button', { type: 'button', class: 'thd-act', style: 'margin-top:12px', textContent: `Показать ещё пары (${hidden.length})` });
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
      const panel = { row, button, label: button.textContent, stopped: false };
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
    return { toggle, close };
  }

  // ── Окно ───────────────────────────────────────────────────────────
  function copyButton(text, getValue, cls) {
    const b = el('button', { type: 'button', class: cls, textContent: text, title: 'Скопировать' });
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(getValue());
        b.textContent = 'Скопировано';
      } catch (e) {
        b.textContent = 'Не скопировалось';
      }
      setTimeout(() => { b.textContent = text; }, 1200);
    });
    return b;
  }

  // Похожие номера: где цифры разошлись, видно сразу
  function numberCell(value, own, result) {
    if (!result || !result.match.numberSimilar || value.length !== own.length) return value || '—';
    return [...value].map((ch, i) => el('span', { class: ch === own[i] ? 'thd-same-char' : 'thd-diff-char', textContent: ch }));
  }

  const COLUMNS = [
    ['Ticket ID', null],
    ['Статус', (t) => t.status],
    ['Сумма', (t) => t.amount, (m) => m.amount],
    ['Дата платежа', (t) => t.paymentDate, (m) => m.time || m.minute || m.date],
    ['User ID', (t) => t.userId, (m) => m.user],
    ['Кошелёк пользователя', (t) => t.userWallet, (m) => m.userWallet],
    ['Кошелёк агента', (t) => t.agentWallet, (m) => m.agentWallet],
    ['Номер перевода', (t) => t.transferNumber, (m) => m.number || m.numberCross],
    ['Transaction ID', (t) => t.transactionId, (m) => m.transaction || m.numberCross],
    ['Субагент', (t) => t.subagent, (m) => m.subagent],
    ['Создан', (t) => t.created],
  ];

  function ticketRow(self, result, onCompare) {
    const t = result ? result.ticket : self;
    const tr = el('tr', { class: result ? '' : 'thd-self' });
    const verdict = el('td');
    if (!result) {
      verdict.append('Проверяемый тикет');
    } else {
      const level = LEVELS[result.level];
      if (level) verdict.append(el('span', { class: 'thd-level', style: `background:${level.color}`, textContent: level.label }));
      verdict.append(el('div', { class: 'thd-why', textContent: `Совпало: ${result.reasons.filter((r) => !/игрок$|аккаунт$/.test(r)).join(', ') || 'только игрок'}` }));
      const person = result.reasons.find((r) => /игрок$|аккаунт$/.test(r));
      if (person) verdict.append(el('div', { textContent: person[0].toUpperCase() + person.slice(1) }));
      if (result.against.length > 0) verdict.append(el('div', { class: 'thd-against', textContent: `Против: ${result.against.join(', ')}` }));
    }
    tr.append(verdict);
    COLUMNS.forEach(([name, get, hit]) => {
      const td = el('td');
      if (name === 'Ticket ID') td.append(copyButton(t.ticketId, () => t.ticketId, 'thd-id'));
      else if (name === 'Номер перевода') td.append(...[numberCell(t.transferNumber, self.transferNumber, result)].flat());
      else td.append(get(t) || '—');
      if (name === 'Статус' && result && result.closed) td.append(el('span', { class: 'thd-closed', textContent: 'уже закрыт' }));
      if (result && hit && hit(result.match)) td.classList.add('thd-hit');
      tr.append(td);
    });
    const shots = el('td');
    const count = imagesOf(t).length;
    if (!result) shots.append(String(count));
    else if (count > 0 && imagesOf(self).length > 0) {
      const b = el('button', { type: 'button', class: 'thd-act', textContent: `Сравнить (${count})` });
      b.setAttribute('aria-expanded', 'false');
      b.addEventListener('click', () => onCompare(t, tr, b));
      shots.append(b);
    } else shots.append('—');
    tr.append(shots);
    return tr;
  }

  function resultTable(self, results, onCompare) {
    return el('div', { class: 'thd-scroll' }, el('table', { class: 'thd-table' },
      el('thead', {}, el('tr', {}, ['Оценка', ...COLUMNS.map((c) => c[0]), 'Скриншоты'].map((h) => el('th', { textContent: h })))),
      el('tbody', {}, ticketRow(self, null), results.map((r) => ticketRow(self, r, onCompare)))));
  }

  let closeCurrent = null;

  async function openWindow(ticketId, screen) {
    if (closeCurrent) closeCurrent();
    let stopped = false;
    let panels = null;
    const body = el('div', { id: 'thd-body' });
    const actions = el('div', { style: 'display:flex;gap:8px' });
    const modal = el('div', { id: 'thd-modal' },
      el('div', { id: 'thd-head' }, el('h2', { textContent: `Дубли тикета ${ticketId}` }), actions,
        el('button', { type: 'button', class: 'thd-act', textContent: 'Закрыть', onclick: () => close() })), body);
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', `Дубли тикета ${ticketId}`);
    const overlay = el('div', { id: 'thd-overlay' }, modal);
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    function close() {
      stopped = true;
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      if (panels) panels.close();
      forgetOwnImages();
      stopWorker();
      closeCurrent = null;
    }
    closeCurrent = close;
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(overlay);

    const progress = el('p', { class: 'thd-note' });
    body.append(progress);
    let data;
    try {
      data = await findDuplicates(ticketId, screen, (text) => { progress.textContent = text; }, () => stopped);
    } catch (e) {
      if (!stopped) progress.replaceWith(el('p', { class: 'thd-warn', textContent: `Проверить не получилось: ${e.message}.` }));
      return;
    }
    if (stopped) return;

    const strong = data.results.filter((r) => r.level >= 2);
    const weak = data.results.filter((r) => r.level === 1);
    const rest = data.results.filter((r) => r.level === 0);
    progress.textContent = `Найдено связанных тикетов: ${data.results.length}. Искал по: ${data.done.join(', ') || 'ничего не удалось проверить'}.`;
    data.notes.forEach((n) => body.append(el('p', { class: 'thd-warn', textContent: n })));

    panels = createPanels(data.self);
    const onCompare = panels.toggle;
    if (strong.length === 0) {
      body.append(el('p', { textContent: data.done.length > 0 ? 'Сильных совпадений нет.' : 'Поиск не выполнен, о дублях судить нельзя.' }));
    }
    body.append(resultTable(data.self, [...strong, ...weak], onCompare));
    if (rest.length > 0) {
      const more = el('button', { type: 'button', class: 'thd-act', style: 'margin-top:10px', textContent: `Показать остальные тикеты без совпадений (${rest.length})` });
      more.addEventListener('click', () => more.replaceWith(resultTable(data.self, rest, onCompare)));
      body.append(more);
    }

    if (strong.length > 0) {
      actions.append(copyButton(`Скопировать тикет и дубли (${strong.length})`,
        () => [ticketId, ...strong.map((r) => r.ticket.ticketId)].join('\n'), 'thd-act'));
    }
    actions.append(copyButton('Диагностика', () => data.diagnostics, 'thd-act'));
  }

  // ── Кнопка в строке ────────────────────────────────────────────────
  function addButtons() {
    document.querySelectorAll('.table-wrapper table').forEach((table) => {
      const headers = tableHeaders(table);
      if (!headers.includes('ticket id')) return;
      const place = headers.includes('ticket history') ? headers.indexOf('ticket history') : headers.indexOf('actions');
      if (place === -1) return;
      table.querySelectorAll('tbody tr').forEach((row) => {
        const cell = row.children[place];
        if (!cell || cell.querySelector('.thd-btn') || !ticketIdOf(row, headers)) return;
        const btn = el('button', { type: 'button', class: 'thd-btn', textContent: 'Дубли', title: 'Найти возможные дубли этого тикета' });
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          // Номер читаем в момент клика: сайт переиспользует строки таблицы
          const id = ticketIdOf(row, tableHeaders(table));
          if (id) openWindow(id, readScreen(table));
        });
        cell.append(btn);
      });
    });
  }

  addButtons();
  new MutationObserver(addButtons).observe(document.body, { childList: true, subtree: true });
})();
