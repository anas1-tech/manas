import test from 'node:test';
import assert from 'node:assert/strict';
import { guess, withSize, parseRawaa, compareDays, riyadhDay, autoChoice, MIN_FILL } from './rawaa.js';

test('تخمين الأسماء: الصيغة الجديدة والقديمة', () => {
  assert.deepEqual(guess('شاهي أحمر | Black Tea-كاسة ورق صغير | Small Paper Cup'), ['شاهي أحمر', 'ورق صغير']);
  assert.deepEqual(guess('شاهي أحمر مدخن | Smoked Black Tea-براد وسط | Medium Teapot'), ['شاهي أحمر مدخن', 'براد وسط']);
  assert.deepEqual(guess('شاهي أحمر |Black Tea-صغير | S-كاسة ورق|Paper Cup-خفيف'), ['شاهي أحمر', 'ورق صغير']);
  assert.deepEqual(guess('شاهي أحمر |Black Tea-كبير | L-كاسة زجاج|Glass Cup-زيادة'), ['شاهي أحمر', 'زجاج كبير']);
  assert.deepEqual(guess('شاهي أحمر |Black Tea-وسط | M-براد|Teapot-وسط'), ['شاهي أحمر', 'براد وسط']);
  assert.deepEqual(guess('شاهي كرك-صغير-كاسة ورق-مضبوط'), ['شاهي كرك', 'ورق صغير']);
  assert.deepEqual(guess('خلطة مأنس | Manas Mix -كبير-كاسة زجاج | Glass Cup'), ['خلطة مأنس', 'زجاج كبير']);
  assert.deepEqual(guess('خلطة مأنس | Manas Mix-كاسة ورق صغير | Small Paper Cup'), ['خلطة مأنس', 'ورق صغير']);
  assert.deepEqual(guess('قهوة اليوم | Coffee of the Day-بارد كوب كبير | Cold Large Cup'), ['قهوة اليوم بارد', 'ورق كبير']);
  assert.deepEqual(guess('القهوة السعودية|Saudi Coffee-كبير | L-دلة |Dallah'), ['القهوة السعودية', 'دلة كبيرة']);
  assert.deepEqual(guess('اعادة التعبئه -مدخن-لتر'), ['اعادة تعبئه', 'براد كبير']);
  assert.deepEqual(guess('ماء|Water'), ['ماء', '']);
  assert.deepEqual(guess('كيندر كوكيز | Kinder Cookies'), ['كوكيز كيندر', '']);
  assert.equal(guess('شاهي عراقي'), null); // بدون حجم
  assert.equal(guess('شي غريب'), null);
});

test('شاهي بدون حجم: الحجم من سعر الحبة بأسعار المدخن', () => {
  assert.deepEqual(guess(withSize('شاهي عراقي', 4)), ['شاهي عراقي', 'ورق صغير']);
  assert.deepEqual(guess(withSize('شاهي عراقي', 12)), ['شاهي عراقي', 'براد وسط']);
  assert.deepEqual(guess(withSize('شاهي عراقي', 7)), ['شاهي عراقي', 'زجاج كبير']);
  assert.equal(guess(withSize('شاهي عراقي', 9.5)), null); // سعر غريب: يبقى يدوي
  assert.deepEqual(guess('فصفص مدخن'), ['فصفص مدخن', '']);
});

test('جلسة مباراة تنربط بسطر الحد الأدنى', () => assert.equal(autoChoice('جلسة مباراة', []), MIN_FILL));

test('وقت رواء UTC يتحول لتاريخ الرياض', () => {
  assert.equal(riyadhDay('2026-12-12T22:25:49.873'), '2026-12-13');
  assert.equal(riyadhDay('2026-12-12T20:05:00'), '2026-12-12');
});

const HEAD = ['اسم المنتج', 'SKU', 'الموقع', 'نوع العملية', 'مرجع العملية', 'تاريخ العملية', 'قبل', 'الكمية لكل عملية', 'بعد', 'سعر التجزئة (شامل الضريبة)'];
const row = (name, type, ref, at, qty, total) => [name, '1', 'م', type, ref, at, '-', String(qty), '-', String(total)];

test('قراءة ملف رواء: بيع ومرتجع فقط، وأرقام أسطر ثابتة', () => {
  const lines = parseRawaa([
    HEAD,
    row('ماء|Water', 'POSSale', 'S1', '2026-12-10T10:00:00', -2, 2),
    row('ماء|Water', 'POSSale', 'S1', '2026-12-10T10:00:00', -1, 1),
    row('ماء|Water', 'POSReturn', 'R1', '2026-12-10T11:00:00', 1, 1),
    row('x', 'PurchaseOrder', 'P1', '2026-12-10T11:00:00', 5, 0),
  ]);
  assert.deepEqual(lines.map((l) => [l.id, l.qty, l.total]), [['rawaa-S1-1', 2, 2], ['rawaa-S1-2', 1, 1], ['rawaa-R1-1', -1, -1]]);
});

test('ملف غير صحيح يعطي خطأ واضح', () => assert.throws(() => parseRawaa([['a', 'b']]), /رواء/));

test('مقارنة الأيام: جديد، مغطى، ناقص، مستورد', () => {
  const lines = [
    { id: 'rawaa-A-1', day: '2026-12-01', qty: 10, total: 50 },
    { id: 'rawaa-B-1', day: '2026-12-02', qty: 10, total: 50 },
    { id: 'rawaa-C-1', day: '2026-12-03', qty: 10, total: 50 },
    { id: 'rawaa-D-1', day: '2026-12-04', qty: 10, total: 50 },
  ];
  const sales = [
    { id: 'u1', sale_date: '2026-12-02', qty: 10 },
    { id: 'u2', sale_date: '2026-12-03', qty: 3 },
    { id: 'rawaa-D-1', sale_date: '2026-12-04', qty: 10 },
  ];
  assert.deepEqual(compareDays(lines, sales).map((d) => d.state), ['new', 'covered', 'partial', 'done']);
});
