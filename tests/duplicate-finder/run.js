// Проверки логики scripts/th-duplicate-finder.user.js без браузера.
// Запуск: node tests/duplicate-finder/run.js
const assert = require('assert');
const Core = require('../../scripts/th-duplicate-finder.user.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('  ✓', name);
}

const base = {
  ticketId: '1', status: 'New', userId: '10', amount: '200', paymentDate: '2026-12-25 10:00:00', userWallet: '01080969968',
  agentWallet: '0111222333', subagent: 'Vodafone X', transferNumber: '', transactionId: '', paymentType: '1', files: [],
};
const t = (over) => ({ ...base, ticketId: '2', ...over });
const level = (a, b) => Core.compare({ ...base, ...a }, t(b)).level;

test('один Transaction ID — дубль даже при другой сумме', () => {
  assert.strictEqual(level({ transactionId: '555' }, { transactionId: '555', amount: '20' }), 3);
});
test('один номер перевода: пробелы, префикс и O/0 не мешают', () => {
  assert.strictEqual(level({ transferNumber: 'P2P261217-10XSXLRV51' }, { transferNumber: 'P2P261217 - 10XSXLRV51', userWallet: '' }), 3);
  assert.strictEqual(level({ transferNumber: '76JGR10P' }, { transferNumber: '76JGR1OP' }), 3);
});
test('«1» и «P2P 261225» — не номера перевода', () => {
  assert.ok(!Core.isUsefulNumber('1'));
  assert.ok(!Core.isUsefulNumber('P2P 261225'));
  assert.strictEqual(level({ transferNumber: 'P2P261225', amount: '11' }, { transferNumber: 'P2P 261225', amount: '25' }), 0);
});
test('номер перевода равен Transaction ID другого тикета', () => {
  assert.strictEqual(level({ transferNumber: '25390676597', transactionId: '25390648607' }, { transferNumber: '2134713615530323968', transactionId: '25390676597' }), 3);
});
test('игрок, сумма, кошельки, время до часа — почти точно', () => {
  assert.strictEqual(level({}, { paymentDate: '2026-12-25 10:40:00' }), 3);
});
test('то же, но время другое — проверить', () => {
  assert.strictEqual(level({}, { paymentDate: '2026-12-24 15:31:00' }), 2);
});
test('пустой кошелёк агента заменяет субагент', () => {
  assert.strictEqual(level({}, { agentWallet: '' }), 3);
  assert.strictEqual(level({}, { agentWallet: '', subagent: 'Другой', paymentDate: '2026-12-24 15:31:00' }), 1);
});
test('разные номера перевода снижают оценку', () => {
  const r = Core.compare({ ...base, transferNumber: '694167300' }, t({ transferNumber: '681488768' }));
  assert.strictEqual(r.level, 2);
  assert.ok(r.against.includes('номера перевода разные'));
});
test('номера отличаются одной цифрой — проверить, а не дубль', () => {
  assert.strictEqual(level({ transferNumber: '426835858' }, { transferNumber: '426835859', userWallet: '777777777', paymentDate: '2026-12-20 01:02:00' }), 2);
  assert.ok(!Core.isSimilarNumber('426835858', '426835811'));
});
test('депозит и вывод не считаются одним платежом', () => {
  assert.strictEqual(level({}, { paymentType: '2' }), 2);
});
test('другой игрок: кошелёк и сумма, время до 10 минут', () => {
  assert.strictEqual(level({}, { userId: '99', paymentDate: '2026-12-25 10:07:00' }), 2);
});
test('другой игрок: минуты те же, часы другие', () => {
  const r = Core.compare({ ...base, paymentDate: '2026-11-14 06:29:00' }, t({ userId: '99', paymentDate: '2026-11-14 17:29:00' }));
  assert.strictEqual(r.level, 2);
  assert.ok(r.match.minute);
});
test('другой игрок: только кошелёк и сумма — слабо', () => {
  assert.strictEqual(level({}, { userId: '99', paymentDate: '2026-12-20 03:41:00' }), 1);
});
test('связанный аккаунт считается тем же человеком', () => {
  assert.strictEqual(level({}, { userId: '99', linked: true }), 3);
});
test('только сумма у того же игрока — слабо, без суммы — ноль', () => {
  const far = { userWallet: '777777777', paymentDate: '2026-12-01 01:01:00' };
  assert.strictEqual(level({}, far), 1);
  assert.strictEqual(level({}, { ...far, amount: '300' }), 0);
});
test('замаскированные кошельки и пустые поля не совпадают', () => {
  const r = Core.compare({ ...base, userWallet: 'TR****01', agentWallet: '', subagent: '' }, t({ userWallet: 'TR****01', agentWallet: '', subagent: '' }));
  assert.ok(!r.match.userWallet && !r.match.agentWallet && !r.match.subagent && !r.match.transaction && !r.match.number);
});
test('00:00:00 — время неизвестно, совпала только дата', () => {
  const r = Core.compare({ ...base, paymentDate: '2026-12-25 00:00:00' }, t({ paymentDate: '2026-12-25 00:00:00' }));
  assert.ok(!r.match.time && !r.match.minute && r.match.date);
});
test('порядок: уровень, затем закрытые; сам тикет не показывается', () => {
  const list = Core.rank(base, [
    base, t({ ticketId: '3', amount: '9' }), t({ ticketId: '4' }), t({ ticketId: '5', status: '219 - Credited (M)' }),
  ]);
  assert.deepStrictEqual(list.map((r) => r.ticket.ticketId), ['5', '4', '3']);
  assert.ok(list[0].closed);
});
test('закрытые статусы', () => {
  assert.ok(Core.isClosed('Closed (M)') && Core.isClosed('Credited (Fraud) (M)') && Core.isClosed('Duplicated ticket'));
  assert.ok(!Core.isClosed('Approved (M)') && !Core.isClosed('Credited to another account (M)'));
});

test('файлы: ссылки, пути и повторы', () => {
  const files = Core.extractFiles({
    a: "<a href='/admin/amazon/?type=6&amp;url=%2FWebUserDocuments%2F1%2Fab.jpg' target='_blank'>x</a>",
    b: 'WebUserDocuments/1/ab.jpg, WebUserDocuments/1/cd.png',
    c: "<a href='https://evil.example/x.jpg'>x</a>", d: 5, e: null,
  });
  assert.deepStrictEqual(files.map((f) => f.path), ['WebUserDocuments/1/ab.jpg', 'WebUserDocuments/1/cd.png']);
  assert.strictEqual(files[0].href, '/admin/amazon/?type=6&url=%2FWebUserDocuments%2F1%2Fab.jpg');
});

test('имена полей узнаются по экрану', () => {
  const rows = [
    { idTicket: 1, x1: 1200, x2: 1200, trxSum: 1200, u: '777888', dt: '2026-12-22 03:22:44' },
    { idTicket: 2, x1: 50, x2: 50, trxSum: 40, u: '', dt: '2026-12-21 01:00:00' },
  ];
  const screen = [
    { ticketId: '1', cells: { amount: '1 200', 'unique transfer number': '777888', 'date of creation': '2026-12-22 03:22:44' } },
    { ticketId: '2', cells: { amount: '50', 'unique transfer number': '', 'date of creation': '2026-12-21 01:00:00' } },
  ];
  const f = Core.learnFields(rows, screen);
  assert.strictEqual(f.amount, 'x1');
  assert.strictEqual(f.transferNumber, 'u');
  assert.strictEqual(f.created, 'dt');
  assert.strictEqual(f.paymentDate, undefined);
});
test('без колонки на экране имя подбирается по смыслу', () => {
  const f = Core.learnFields([{ idTicket: 1, amount: 5, transactionAmount: 5, uniqueTransferNumber: 'a', datePayment: 'x', dateCreate: 'y' }], []);
  assert.deepStrictEqual(f, { amount: 'amount', transferNumber: 'uniqueTransferNumber', paymentDate: 'datePayment', created: 'dateCreate' });
});
test('фильтр Main account ID узнаётся по введённому значению', () => {
  const body = { idTicket: '', userId: null, acc: '555', page: 1 };
  assert.strictEqual(Core.findMainAccountKey(body, { main: '555', ticket: '' }), 'acc');
  assert.strictEqual(Core.findMainAccountKey({ ...body, idTicket: '555' }, { main: '555', ticket: '555' }), null);
  assert.strictEqual(Core.findMainAccountKey(body, { main: '' }), null);
  assert.strictEqual(Core.findMainAccountKey({ mainUserId: null, userId: null }, { main: '' }), 'mainUserId');
});

// Картинка: шум из прямоугольников — на нём однозначно видно, куда лёг кусок
function picture(w, h, seed) {
  const g = new Float32Array(w * h).fill(255);
  let s = seed;
  const rnd = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); };
  for (let k = 0; k < 400; k++) {
    const x0 = rnd(w); const y0 = rnd(h); const ww = 4 + rnd(30); const hh = 4 + rnd(14); const v = rnd(256);
    for (let y = y0; y < Math.min(h, y0 + hh); y++) for (let x = x0; x < Math.min(w, x0 + ww); x++) g[y * w + x] = v;
  }
  return { w, h, g };
}
function crop(m, x0, y0, w, h) {
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = m.g[(y + y0) * m.w + x + x0];
  return { w, h, g };
}
const pic = picture(480, 800, 7);

test('картинки: та же, с шумом сжатия', () => {
  const noisy = { ...pic, g: pic.g.map((v, i) => v + ((i * 7919) % 7) - 3) };
  assert.strictEqual(Core.imageVerdict(Core.locate(pic, noisy)).kind, 'same');
});
test('картинки: кусок найден на своём месте в любом порядке', () => {
  const part = crop(pic, 37, 253, 300, 200);
  for (const f of [Core.locate(pic, part), Core.locate(part, pic)]) {
    assert.strictEqual(Core.imageVerdict(f).kind, 'fragment');
    assert.deepStrictEqual([f.ox, f.oy], [37, 253]);
  }
});
test('картинки: одно изменённое место отмечено', () => {
  const g = Float32Array.from(pic.g);
  for (let y = 100; y < 118; y++) for (let x = 100; x < 118; x++) g[y * pic.w + x] = 255 - g[y * pic.w + x];
  const f = Core.locate(pic, { ...pic, g });
  assert.strictEqual(Core.imageVerdict(f).kind, 'marked');
  assert.ok(f.bad.length >= 1 && f.bad.length <= 4);
});
test('картинки: разные и пустые не совпадают', () => {
  assert.strictEqual(Core.imageVerdict(Core.locate(pic, picture(480, 800, 99))).kind, 'different');
  const blank = { w: 200, h: 200, g: new Float32Array(40000).fill(255) };
  assert.strictEqual(Core.locate(pic, blank), null);
});

console.log(`Готово: ${passed} проверок`);
