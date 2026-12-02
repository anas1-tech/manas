import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCalc, DEFAULT_SETTINGS, monthlyFixed, monthlyBase, bizOf } from './calc.js';
import { makeContext, analyzeAll, shopSummary, solveShelf, offerAnalysis, offerActual, offerUnitPrice, ceilHalf, buildAlerts, todayISO, addDays } from './pricing.js';

/**
 * المثال المرجعي (نفس الأرقام في docs/المعادلات.md):
 * كرك: تكلفة المواد 2.50، سعر البيع 8.00 شامل الضريبة 15%، مصاريف ثابتة 15,000 بالشهر، تبيع 5,000 حبة.
 * بطاقة: 70% من الطلبات × 1.2% = 0.84% من السعر الشامل. كل الطلبات محلي.
 */
const mat = { id: 'mx', name: 'مكونات الكرك', package_price: 250, units_per_package: 100, unit_size: 1, size_unit: 'pcs', price_includes_vat: false };
const mk = (overrides = {}) => ({
  id: 'k', name: 'كرك', size: 'وسط', sell_price: 8, price_includes_vat: true, waste_pct: 0, expected_units: 5000, items: [{ type: 'material', id: 'mx', qty: 1, unit: 'pcs' }], ...overrides,
});
function setup({ price = 8, expenses = [{ amount: 15000, period: 'month' }], biz = {}, s = {}, products } = {}) {
  const settings = { ...DEFAULT_SETTINGS, vat_registered: true, vat_rate: 15, expected_units: 5000, biz: { contingency: 0, ...biz }, ...s };
  const prods = products || [mk({ sell_price: price })];
  const calc = makeCalc([mat], prods, settings);
  const ctx = makeContext({ settings, expenses, sales: [], products: prods, calc });
  return { settings, ctx, calc, rows: analyzeAll(ctx), prods };
}
const near = (a, b, d = 0.005) => assert.ok(Math.abs(a - b) <= d, `${a} ≉ ${b}`);

test('الاحتياطي يضاف فوق المصاريف الثابتة', () => {
  const s = { ...DEFAULT_SETTINGS, working_days: 30, biz: { contingency: 10 } };
  const e = [{ amount: 1000, period: 'month' }];
  assert.equal(monthlyBase(e, s), 1000);
  near(monthlyFixed(e, s), 1100);
  assert.equal(bizOf({}).contingency, 5);
});

test('المنتج: الصافي، رسوم البطاقة، المساهمة، الربح بعد المصاريف', () => {
  const { rows } = setup();
  const r = rows[0];
  near(r.econ.net, 8 / 1.15);          // 6.9565
  near(r.econ.fee, 8 * 0.0084);        // 0.0672
  near(r.econ.contribution, 8 / 1.15 - 0.0672 - 2.5);
  near(r.fp.unit, 3);                  // 15000 ÷ 5000
  near(r.econ.profit, r.econ.contribution - 3);
  assert.equal(r.status, 'good');
});

test('أدنى سعر: بدون خسارة على الحبة، وآمن بعد المصاريف، ومقترح بهامش', () => {
  const { rows, ctx } = setup();
  const r = rows[0];
  near(r.direct, 2.5 / (1 / 1.15 - 0.0084), 0.001);       // 2.903
  near(r.safe, 5.5 / (1 / 1.15 - 0.0084), 0.001);         // 6.386
  near(r.suggested, 5.5 / (1 / 1.15 - 0.0084 - 0.15 / 1.15), 0.001);
  // السعر الآمن فعلاً يعطي ربح صفر، والمقترح يعطي الهامش المطلوب
  const at = (shelf) => analyzeAll(setup({ price: shelf }).ctx)[0].econ;
  near(at(r.safe).profit, 0, 1e-6);
  near(at(r.suggested).margin, 0.15, 1e-6);
  assert.equal(ceilHalf(6.386), 6.5);
  assert.ok(Number.isFinite(solveShelf({ cost: 2.5, setup: ctx.setup, fp: { unit: 0, rate: 0 } })));
});

test('نقطة التعادل وهامش الأمان للمنتج وللمحل', () => {
  const { rows, ctx } = setup();
  const r = rows[0];
  near(r.beUnits, 15000 / r.econ.contribution, 0.01);
  near(r.safety, 1 - r.beUnits / 5000, 1e-9);
  const shop = shopSummary(rows, ctx);
  near(shop.beUnits, 15000 / r.econ.contribution, 0.01);
  near(shop.bePerDay, shop.beUnits / 30, 1e-9);
  // هدف ربح 6000 ← نحتاج (15000+6000) ÷ المساهمة
  const t = setup({ biz: { profit_target: 6000 } });
  near(shopSummary(t.rows, t.ctx).needUnits, 21000 / r.econ.contribution, 0.01);
});

test('الحالات: خسارة على الحبة، تحت الآمن، قريب من التعادل', () => {
  assert.equal(setup({ price: 2.5 }).rows[0].status, 'loss');
  assert.equal(setup({ price: 5 }).rows[0].status, 'below');
  const near_ = setup({ price: 6.6 }).rows[0];
  assert.ok(['near', 'below'].includes(near_.status));
  assert.equal(setup({ price: 6.9 }).rows[0].status, 'near'); // ربح الحبة موجب لكن الهامش أقل من 8%
  assert.equal(setup({ price: 7.5 }).rows[0].status, 'good');
});

test('القنوات: التوصيل أغلى تكلفة بسبب العمولة', () => {
  const { rows } = setup({ biz: { delivery_share: 30, delivery_commission: 20, pack_delivery: 1 } });
  const ch = rows[0].channels;
  assert.ok(ch.delivery.safe > ch.dine.safe);
  near(ch.delivery.econ.fee, 8 * 0.2);
  // الخليط يخفض الربح عن المحلي فقط
  const dineOnly = setup().rows[0].econ.profit;
  assert.ok(rows[0].econ.profit < dineOnly);
});

test('أنواع العروض: سعر الحبة', () => {
  assert.equal(offerUnitPrice({ type: 'pct', value: 20 }, 8), 6.4);
  assert.equal(offerUnitPrice({ type: 'amt', value: 2 }, 8), 6);
  assert.equal(offerUnitPrice({ type: 'bogo' }, 8), 4);
  near(offerUnitPrice({ type: 'b3p2' }, 9), 6);
  assert.equal(offerUnitPrice({ type: 'coupon', value_kind: 'amt', value: 3 }, 8), 5);
  assert.equal(offerUnitPrice({ type: 'amt', value: 99 }, 8), 0);
});

const offer = (o = {}) => ({ id: 'o1', name: 'خصم الكرك', type: 'pct', value: 20, items: [{ id: 'k', units: 1400, base: 1000 }], expense: 300, date_from: '2026-01-01', date_to: '2026-01-07', max_units: 1400, ...o });

test('العرض: خصم 20% على الكرك (المثال المرجعي)', () => {
  const { ctx } = setup();
  const an = offerAnalysis(offer(), ctx);
  const was = 8 / 1.15 - 0.0672 - 2.5;
  const now = 6.4 / 1.15 - 6.4 * 0.0084 - 2.5;
  near(an.rows[0].p2, 6.4);
  near(an.rows[0].now.contribution, now);
  near(an.withProfit, 1400 * now - 300, 0.01);
  near(an.withoutProfit, 1000 * was, 0.01);
  near(an.delta, 1400 * now - 300 - 1000 * was, 0.01);
  assert.equal(an.status, 'needsVolume');
  near(an.requiredUnits, ((1000 * was + 300) / (1400 * now)) * 1400, 0.01);
  near(an.extraNeeded, an.requiredUnits - 1000, 0.01);
  near(an.maxDisc0, 1 - 2.5 / (1 / 1.15 - 0.0084) / 8, 0.001); // ≈ 63.7%
  assert.ok(an.maxDisc1 < an.maxDisc0 && Math.abs(an.maxDisc1 - 0.2) < 0.01);
});

test('العرض: يربح لو المبيعات تكفي، ويخسر على كل حبة لو السعر تحت التكلفة', () => {
  const { ctx } = setup();
  assert.equal(offerAnalysis(offer({ items: [{ id: 'k', units: 3000, base: 1000 }], max_units: 3000 }), ctx).status, 'safe');
  assert.equal(offerAnalysis(offer({ value: 70 }), ctx).status, 'lossEach');
});

test('عرض اشترِ 1 وخذ 1 = خصم 50%', () => {
  const { ctx } = setup();
  const an = offerAnalysis(offer({ type: 'bogo' }), ctx);
  near(an.discount, 0.5, 1e-9);
  near(an.rows[0].p2, 4);
});

test('الباقة: تنبيه لو صنف يباع تحت تكلفته', () => {
  const cheap = { id: 'c', name: 'كوكيز', size: '', sell_price: 3, price_includes_vat: true, items: [{ type: 'material', id: 'mx', qty: 1, unit: 'pcs' }] };
  const { ctx } = setup({ products: [mk(), cheap] });
  const o = { id: 'b', name: 'باقة', type: 'bundle', value: 5, units: 100, base: 80, expense: 0, items: [{ id: 'k', qty: 1 }, { id: 'c', qty: 1 }], date_from: '2026-01-01', date_to: '2026-01-10', max_units: 100 };
  const an = offerAnalysis(o, ctx);
  near(an.ratio, 5 / 11);
  assert.ok(an.rows.some((r) => r.below));
  assert.ok(an.warnings.some((w) => w.includes('أقل من تكلفته')));
});

test('قريب الانتهاء: الهدر اللي تتفاداه يحسب ربح', () => {
  const { ctx } = setup();
  const base = offerAnalysis(offer({ value: 60, items: [{ id: 'k', units: 50, base: 0, waste: 50 }], expense: 0, max_units: 50 }), ctx);
  const ne = offerAnalysis(offer({ value: 60, near_expiry: true, items: [{ id: 'k', units: 50, base: 0, waste: 50 }], expense: 0, max_units: 50 }), ctx);
  near(ne.wasteGain, 50 * 2.5);
  assert.ok(ne.delta > base.delta);
  assert.equal(ne.status, 'safe');
});

test('تقرير ما بعد العرض: الفعلي مقابل نفس المدة قبله', () => {
  const { ctx } = setup();
  const from = addDays(todayISO(), -9), to = addDays(todayISO(), -3);
  const o = offer({ date_from: from, date_to: to });
  const sale = (d, q, price) => ({ sale_date: d, product_id: 'k', qty: q, unit_price: price, unit_net: price / 1.15, unit_cost: 2.5 });
  const sales = [sale(addDays(from, -2), 100, 8), sale(addDays(from, 1), 150, 6.4)];
  const res = offerActual(o, { ...ctx, sales }, offerAnalysis(o, ctx));
  assert.equal(res.ended, true);
  assert.equal(res.during.qty, 150);
  assert.equal(res.before.qty, 100);
  assert.ok(['repeat', 'adjust', 'stop'].includes(res.verdict));
});

test('التنبيهات: سعر يخسّر، وعرض انتهى بدون رجوع، وراتب المالك ناقص', () => {
  const { ctx, rows } = setup({ price: 2.5 });
  const shop = shopSummary(rows, ctx);
  const ended = offer({ date_from: addDays(todayISO(), -10), date_to: addDays(todayISO(), -2) });
  const al = buildAlerts({ ctx, rows, shop, offers: [ended], history: [], materials: [mat], sales: [], expenses: [{ name: 'إيجار', amount: 1 }] });
  assert.ok(al.some((a) => a.level === 'bad' && a.title.includes('يخسّرك')));
  assert.ok(al.some((a) => a.title.includes('انتهى عرض')));
  assert.ok(al.some((a) => a.title.includes('راتبك')));
});

test('ارتفاع سعر مادة ← تنبيه بالسعر الآمن الجديد', () => {
  const { ctx, rows, settings } = setup();
  const old = addDays(todayISO(), -40);
  const m2 = { ...mat, package_price: 400 }; // كان 250 وصار 400
  const calc2 = makeCalc([m2], ctx.products, settings);
  const ctx2 = makeContext({ settings, expenses: [{ amount: 15000, period: 'month' }], sales: [], products: ctx.products, calc: calc2 });
  const rows2 = analyzeAll(ctx2);
  const al = buildAlerts({ ctx: ctx2, rows: rows2, shop: shopSummary(rows2, ctx2), offers: [], history: [{ material_id: 'mx', package_price: 250, recorded_at: old }, { material_id: 'mx', package_price: 400, recorded_at: todayISO() }], materials: [m2], sales: [], expenses: [{ name: 'راتب المالك', amount: 5000 }] });
  assert.ok(al.some((a) => a.title.includes('ارتفعت تكلفة')));
  assert.ok(rows.length === 1);
});

test('المعدات: الإهلاك الشهري يدخل في المصاريف الثابتة', async () => {
  const { assetMonthly, assetExpenses } = await import('./calc.js');
  assert.equal(assetMonthly({ price: 120, qty: 2, life_months: 24 }), 10); // 240 ÷ 24
  const e = assetExpenses([{ id: 'a', name: 'براد', price: 120, qty: 1, life_months: 12 }]);
  const s = { ...DEFAULT_SETTINGS, biz: { contingency: 0 } };
  assert.equal(monthlyFixed([{ amount: 1000, period: 'month' }, ...e], s), 1010);
});
