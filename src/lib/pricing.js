import { makeCalc, channelSetup, blendedVar, monthlyFixed, monthlyBase, piecesOf, overheadInfo, salesSummary } from './calc.js';

/* ───────── أدوات ───────── */
const num0 = (v) => Number(v) || 0;
export const ceilHalf = (x) => (Number.isFinite(x) ? Math.ceil(x * 2 - 1e-9) / 2 : x);
// تاريخ اليوم بتوقيت الرياض (مثل القاعدة)، مهما كان توقيت جهاز المستخدم
export const todayISO = () => new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10);
export const addDays = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
export const diffDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/* ───────── اقتصاديات الحبة الواحدة ───────── */

/**
 * ربح حبة وحدة بسعر شامل `shelf` في قناة وحدة.
 * الصافي = السعر ÷ (1+الضريبة). رسوم القناة تنحسب من السعر الشامل.
 * contribution = الصافي − رسوم القناة − تغليف القناة − تكلفة المواد (قبل المصاريف الثابتة)
 * profit = contribution − نصيب الحبة من المصاريف الثابتة
 */
export function unitEcon({ cost, shelf, f, ch, fixedUnit = 0, fixedRate = 0 }) {
  const price = shelf * (1 + ch.markup);
  const net = price / f;
  const fee = price * ch.fee;
  const contribution = net - fee - ch.pack - cost;
  const fixed = fixedUnit + fixedRate * net;
  const profit = contribution - fixed;
  return { price, net, fee, pack: ch.pack, cost, contribution, fixed, profit, margin: net > 0 ? profit / net : null };
}

const SUM_KEYS = ['price', 'net', 'fee', 'pack', 'contribution', 'fixed', 'profit'];

/** المتوسط حسب نسبة كل قناة من الطلبات */
export function blendEcon(setup, { cost, shelf, fp, mix }) {
  const m = mix || setup.mix;
  const out = Object.fromEntries(SUM_KEYS.map((k) => [k, 0]));
  const per = {};
  for (const k of Object.keys(setup.chans)) {
    const e = unitEcon({ cost, shelf, f: setup.f, ch: setup.chans[k], fixedUnit: fp.unit, fixedRate: fp.rate });
    per[k] = e;
    const w = m[k] || 0;
    if (w) for (const key of SUM_KEYS) out[key] += w * e[key];
  }
  out.cost = cost;
  out.margin = out.net > 0 ? out.profit / out.net : null;
  out.cmargin = out.net > 0 ? out.contribution / out.net : null;
  return { ...out, per };
}

/**
 * السعر الشامل اللي يحقق هامش `margin` (نسبة من الصافي) بعد الرسوم، ومعه المصاريف الثابتة لو includeFixed.
 * margin=0 وبدون ثابتة ← أقل سعر ما تخسر فيه على الحبة.
 * margin=0 ومعه الثابتة ← أدنى سعر آمن.
 */
export function solveShelf({ cost, setup, fp, margin = 0, includeFixed = true, mix }) {
  const m = mix || setup.mix;
  let A = 0, B = 0, N = 0;
  for (const k of Object.keys(setup.chans)) {
    const w = m[k] || 0;
    const ch = setup.chans[k];
    A += w * (1 + ch.markup) * (1 / setup.f - ch.fee);
    B += w * ch.pack;
    N += w * (1 + ch.markup);
  }
  const fixedRate = includeFixed ? fp.rate : 0;
  const fixedUnit = includeFixed ? fp.unit : 0;
  const den = A - ((fixedRate + margin) * N) / setup.f;
  return den > 1e-9 ? (cost + B + fixedUnit) / den : Infinity;
}

/** نصيب المنتج من المصاريف الثابتة: مبلغ ثابت لكل حبة، أو نسبة من صافي سعره */
export function fixedParts(c, oh) {
  if (!c || !oh || c.product.is_component || c.product.kind === 'addon') return { unit: 0, rate: 0 };
  if (oh.mode === 'price') return { unit: 0, rate: oh.rate || 0 };
  return { unit: (oh.perUnit || 0) * piecesOf(c), rate: 0 };
}

/** كم تبيع من كل منتج بالشهر: تقديرك للمنتج، وإلا مبيعات آخر 30 يوم مكبّرة لشهر */
export function monthlyUnits(products, sales) {
  const since = addDays(todayISO(), -30);
  const byId = new Map();
  let first = null;
  for (const sa of sales) {
    if (sa.sale_date < since) continue;
    byId.set(sa.product_id, (byId.get(sa.product_id) || 0) + num0(sa.qty));
    if (!first || sa.sale_date < first) first = sa.sale_date;
  }
  const days = first ? Math.min(30, Math.max(1, diffDays(first, todayISO()) + 1)) : 0;
  const scale = days ? 30 / days : 0;
  const out = new Map();
  for (const p of products) {
    const est = num0(p.expected_units);
    if (est > 0) out.set(p.id, { units: est, source: 'estimate' });
    else if (byId.get(p.id)) out.set(p.id, { units: byId.get(p.id) * scale, source: 'sales' });
  }
  return out;
}

/* ───────── سياق الحساب (يتبنى مرة وحدة) ───────── */
export function makeContext({ settings, expenses, sales, products, calc }) {
  const setup = channelSetup(settings);
  const oh = overheadInfo(expenses, settings, sales, calc);
  const units = monthlyUnits(products, sales);
  return {
    s: settings, ...setup, setup, oh, units, calc, products, sales, expenses, fee: blendedVar(settings),
    fixed: monthlyFixed(expenses, settings),
    fixedBase: monthlyBase(expenses, settings),
    days: Number(settings.working_days) || 30,
  };
}

/* ───────── تحليل منتج ───────── */
export function analyzeProduct(c, ctx) {
  const { setup, b } = ctx;
  const fp = fixedParts(c, ctx.oh);
  const shelf = num0(c.shelf);
  const cost = c.total;
  const econ = blendEcon(setup, { cost, shelf, fp });
  const solve = (extra) => solveShelf({ cost, setup, fp, ...extra });
  const direct = solve({ includeFixed: false });
  const safe = solve({});
  const suggested = solve({ margin: b.net_margin / 100 });
  const channels = {};
  for (const k of Object.keys(setup.chans)) {
    const only = { dine: 0, take: 0, delivery: 0, [k]: 1 };
    const mk = 1 + setup.chans[k].markup;
    channels[k] = {
      ...setup.chans[k], econ: econ.per[k], weight: setup.mix[k],
      direct: solveShelf({ cost, setup, fp, includeFixed: false, mix: only }) * mk,
      safe: solveShelf({ cost, setup, fp, mix: only }) * mk,
      suggested: solveShelf({ cost, setup, fp, margin: b.net_margin / 100, mix: only }) * mk,
    };
  }

  const u = ctx.units.get(c.id);
  const units = u?.units ?? null;
  let status;
  if (c.noRecipe) status = 'norecipe';
  else if (shelf <= 0) status = 'noprice';
  else if (econ.contribution < 0) status = 'loss';
  else if (econ.profit < 0) status = 'below';
  else if (econ.margin < b.near_margin / 100) status = 'near';
  else status = 'good';

  let beUnits = null, bePerDay = null, beSar = null, safety = null;
  if (units && econ.contribution > 0 && !['norecipe', 'noprice'].includes(status)) {
    const allocated = (fp.unit + fp.rate * econ.net) * units;
    beUnits = allocated / econ.contribution;
    bePerDay = beUnits / ctx.days;
    beSar = beUnits * econ.price;
    safety = 1 - beUnits / units;
  }
  return {
    id: c.id, c, name: c.product.name, size: c.product.size || '', kind: c.product.kind || 'product',
    shelf, cost, fp, econ, direct, safe, suggested, channels, status,
    units, unitsSource: u?.source || null, beUnits, bePerDay, beSar, safety,
    monthlyContribution: units ? units * econ.contribution : null,
    enough: ceilHalf(safe) <= shelf + 1e-9,
  };
}

export function analyzeAll(ctx) {
  return ctx.products
    .filter((p) => !p.is_component)
    .map((p) => ctx.calc.product(p.id))
    .filter(Boolean)
    .map((c) => analyzeProduct(c, ctx));
}

/** ملخص المحل كله: نقطة التعادل، هدف الربح، هامش الأمان */
export function shopSummary(rows, ctx) {
  const list = rows.filter((r) => r.kind !== 'addon' && !['norecipe', 'noprice'].includes(r.status));
  const known = list.filter((r) => r.units);
  const weights = known.length ? known.map((r) => [r, r.units]) : list.map((r) => [r, 1]);
  const wSum = weights.reduce((a, [, w]) => a + w, 0);
  if (!wSum) return { fixed: ctx.fixed, ready: false };
  const contribution = weights.reduce((a, [r, w]) => a + w * r.econ.contribution, 0) / wSum;
  const price = weights.reduce((a, [r, w]) => a + w * r.econ.price, 0) / wSum;
  const net = weights.reduce((a, [r, w]) => a + w * r.econ.net, 0) / wSum;
  const target = num0(ctx.b.profit_target);
  const expected = known.length ? known.reduce((a, r) => a + r.units, 0) : ctx.oh.units || null;
  const beUnits = contribution > 0 ? ctx.fixed / contribution : null;
  const needUnits = contribution > 0 ? (ctx.fixed + target) / contribution : null;
  return {
    ready: true, fixed: ctx.fixed, contribution, price, net, expected,
    beUnits, bePerDay: beUnits && beUnits / ctx.days, beSar: beUnits && beUnits * price,
    needUnits, needPerDay: needUnits && needUnits / ctx.days, needSar: needUnits && needUnits * price, target,
    safety: beUnits && expected ? 1 - beUnits / expected : null,
    monthlyProfit: expected && contribution ? expected * contribution - ctx.fixed : null,
    estimated: !known.length,
  };
}

/* ───────── العروض ───────── */
export const OFFER_TYPES = [
  ['pct', 'خصم بالنسبة'], ['amt', 'خصم بمبلغ'], ['bogo', 'اشترِ 1 وخذ 1'], ['b3p2', 'اشترِ 3 وادفع 2'], ['bundle', 'باقة بسعر واحد'], ['coupon', 'كوبون'],
];

/** سعر الحبة (شامل) بعد العرض */
export function offerUnitPrice(o, p) {
  const v = num0(o.value);
  switch (o.type) {
    case 'pct': return p * (1 - Math.min(Math.max(v, 0), 100) / 100);
    case 'amt': return Math.max(0, p - v);
    case 'bogo': return p / 2;
    case 'b3p2': return (p * 2) / 3;
    case 'coupon': return o.value_kind === 'amt' ? Math.max(0, p - v) : p * (1 - Math.min(Math.max(v, 0), 100) / 100);
    default: return p;
  }
}

export function offerPhase(o, today = todayISO()) {
  if (!o.date_from || !o.date_to) return { phase: 'nodates', days: null, left: null };
  const days = diffDays(o.date_from, o.date_to) + 1;
  if (today < o.date_from) return { phase: 'upcoming', days, left: diffDays(today, o.date_from) };
  if (today > o.date_to) return { phase: 'ended', days, left: -diffDays(o.date_to, today) };
  return { phase: 'active', days, left: diffDays(today, o.date_to) };
}

/**
 * تحليل عرض قبل ما تطلقه.
 * الفكرة: المصاريف الثابتة نفسها بعرض أو بدون، فنقارن «مساهمة» المبيعات (بعد المواد والرسوم) في الحالتين.
 *  - معه: وحدات العرض × مساهمة الحبة بالسعر المخفض − مصاريف العرض
 *  - بدونه: مبيعاتك المعتادة في نفس الفترة × مساهمة الحبة بالسعر الأصلي − الهدر اللي كان بيضيع (للقريب من الانتهاء)
 */
export function offerAnalysis(o, ctx) {
  const { setup, b } = ctx;
  const bundle = o.type === 'bundle';
  const items = (o.items || []).filter((it) => it.id).map((it) => ({ it, c: ctx.calc.product(it.id) })).filter((x) => x.c);
  const bundles = num0(o.units);
  const baseBundles = num0(o.base);
  const listSum = items.reduce((a, { it, c }) => a + c.shelf * (num0(it.qty) || 1), 0);
  const ratio = bundle && listSum > 0 ? num0(o.value) / listSum : 1;

  // السقف: لو الكمية المتوقعة أكثر من السقف نعتمد السقف
  const expectedTotal = bundle ? bundles : items.reduce((a, { it }) => a + num0(it.units), 0);
  const cap = num0(o.max_units);
  const capFactor = cap > 0 && expectedTotal > cap ? cap / expectedTotal : 1;

  const rows = items.map(({ it, c }) => {
    const fp = fixedParts(c, ctx.oh);
    const p = c.shelf;
    const p2 = bundle ? p * ratio : offerUnitPrice(o, p);
    const units = (bundle ? bundles * (num0(it.qty) || 1) : num0(it.units)) * capFactor;
    const base = bundle ? baseBundles * (num0(it.qty) || 1) : num0(it.base);
    const waste = o.near_expiry ? Math.min(num0(it.waste), units) : 0;
    const was = blendEcon(setup, { cost: c.total, shelf: p, fp });
    const now = blendEcon(setup, { cost: c.total, shelf: p2, fp });
    const direct = solveShelf({ cost: c.total, setup, fp, includeFixed: false });
    const safe = solveShelf({ cost: c.total, setup, fp });
    return {
      id: it.id, c, name: c.product.name + (c.product.size ? ` ${c.product.size}` : ''), p, p2, units, base, waste, was, now, direct, safe,
      maxDisc0: p > 0 ? Math.max(0, 1 - direct / p) : 0, // أقصى خصم قبل ما تخسر على الحبة
      maxDisc1: p > 0 ? Math.max(0, 1 - safe / p) : 0,   // أقصى خصم قبل ما تخسر بعد نصيب المصاريف
      below: now.contribution < 0,
    };
  });

  const unitsTotal = rows.reduce((a, r) => a + r.units, 0);
  const baseTotal = rows.reduce((a, r) => a + r.base, 0);
  const expense = num0(o.expense);
  const wasteGain = rows.reduce((a, r) => a + r.waste * r.c.total, 0);
  const withContr = rows.reduce((a, r) => a + r.units * r.now.contribution, 0);
  const withProfit = withContr - expense;
  const withoutProfit = rows.reduce((a, r) => a + r.base * r.was.contribution, 0) - wasteGain;
  const delta = withProfit - withoutProfit;

  // كم لازم تبيع عشان العرض ما يكون أسوأ من بدونه
  const k = withContr > 0 ? (withoutProfit + expense) / withContr : Infinity;
  const requiredUnits = Number.isFinite(k) ? Math.max(0, k * unitsTotal) : Infinity;
  const extraNeeded = Number.isFinite(requiredUnits) ? Math.max(0, requiredUnits - baseTotal) : Infinity;

  const listRev = rows.reduce((a, r) => a + r.units * r.p, 0);
  const offerRev = rows.reduce((a, r) => a + r.units * r.p2, 0);
  const discount = listRev > 0 ? 1 - offerRev / listRev : 0;
  const maxDisc0 = rows.length ? Math.min(...rows.map((r) => r.maxDisc0)) : 0;
  const maxDisc1 = rows.length ? Math.min(...rows.map((r) => r.maxDisc1)) : 0;

  const allBelow = rows.length > 0 && rows.every((r) => r.below) && !o.near_expiry;
  let status;
  if (!rows.length || !unitsTotal) status = 'empty';
  else if (allBelow) status = 'lossEach';
  else if (delta < 0) status = 'needsVolume';
  else status = 'safe';

  const warnings = [];
  const ph = offerPhase(o);
  if (ph.phase === 'nodates') warnings.push('حدد تاريخ بداية ونهاية للعرض عشان ما يستمر بدون ما تدري.');
  if (!cap && (ph.days == null || ph.days > 14)) warnings.push('حط سقف للكمية، العرض مفتوح أو مدته أكثر من أسبوعين.');
  for (const r of rows) {
    if (r.below && !o.near_expiry) warnings.push(`«${r.name}» يُباع بأقل من تكلفته (${r.p2.toFixed(2)} والحد الأدنى ${ceilHalf(r.direct).toFixed(2)}).`);
    else if (r.was.margin != null && r.was.margin < b.net_margin / 100 && !o.near_expiry) warnings.push(`«${r.name}» هامشه ضعيف أصلاً. الأفضل تسوي العرض على منتج هامشه عالي.`);
  }
  if (Number.isFinite(requiredUnits) && cap > 0 && requiredUnits > cap && delta < 0) warnings.push(`السقف (${cap}) أقل من الكمية اللي تعوّض الخصم (${Math.ceil(requiredUnits)}). بتخسر لو وصلت للسقف.`);

  return {
    rows, bundle, ratio, listSum, status, delta, withProfit, withoutProfit, withContr, expense, wasteGain,
    unitsTotal, baseTotal, requiredUnits, extraNeeded, discount, maxDisc0, maxDisc1, capFactor, warnings, ...ph,
    unitProfit: unitsTotal ? withContr / unitsTotal : 0,
  };
}

/** نتيجة العرض الفعلية من المبيعات المسجلة، مقارنة بنفس المدة قبله */
export function offerActual(o, ctx, an = offerAnalysis(o, ctx)) {
  const ph = offerPhase(o);
  if (ph.phase === 'upcoming' || ph.phase === 'nodates') return null;
  const ids = new Set((o.items || []).map((it) => it.id).filter(Boolean));
  const days = ph.days;
  const to = ph.phase === 'ended' ? o.date_to : todayISO();
  const from = o.date_from;
  const elapsed = diffDays(from, to) + 1;
  const prevFrom = addDays(from, -elapsed), prevTo = addDays(from, -1);
  const stat = (a, z) => {
    let qty = 0, revenue = 0, contribution = 0;
    for (const sa of ctx.sales) {
      if (sa.sale_date < a || sa.sale_date > z || !ids.has(sa.product_id)) continue;
      const c = ctx.calc.product(sa.product_id);
      const q = num0(sa.qty);
      const price = num0(sa.unit_price);
      const net = sa.unit_net != null ? num0(sa.unit_net) : price / ctx.f;
      const cost = sa.unit_cost != null ? num0(sa.unit_cost) : c?.total ?? 0;
      qty += q; revenue += price * q;
      contribution += (net - cost) * q - (price * ctx.fee.feeRate + ctx.fee.pack) * q;
    }
    return { qty, revenue, contribution };
  };
  const during = stat(from, to);
  const before = stat(prevFrom, prevTo);
  const expense = num0(o.expense) * (ph.phase === 'ended' ? 1 : Math.min(1, elapsed / days));
  const wasteGain = an.rows.reduce((a, r) => a + Math.min(r.waste, during.qty) * r.c.total, 0) * (ph.phase === 'ended' ? 1 : Math.min(1, elapsed / days));
  const profit = during.contribution - expense + wasteGain;
  const delta = profit - before.contribution;
  let verdict;
  if (!before.qty && !during.qty) verdict = 'nodata';
  else if (!before.qty) verdict = 'nobase';
  else if (delta > 0) verdict = 'repeat';
  else if (delta > -0.1 * Math.abs(before.contribution)) verdict = 'adjust';
  else verdict = 'stop';
  return { ...ph, elapsed, during, before, expense, wasteGain, profit, delta, verdict, from, to, prevFrom, prevTo, ended: ph.phase === 'ended' };
}

/* ───────── التنبيهات الذكية ───────── */
const cut = (n) => (Math.round(n * 100) / 100).toFixed(2);

export function buildAlerts({ ctx, rows, shop, offers, history, materials, sales, expenses }) {
  const out = [];
  const add = (level, title, text, to) => out.push({ level, title, text, to });
  const today = todayISO();

  // 1) أسعار تخسّرك
  for (const r of rows) {
    if (r.kind === 'addon' || r.status === 'norecipe' || r.status === 'noprice') continue;
    const nm = `${r.name} ${r.size}`.trim();
    if (r.status === 'loss') add('bad', `«${nm}» يخسّرك على كل حبة`, `تبيعه بـ ${cut(r.shelf)} وتكلفته مع الرسوم أعلى من كذا. لا تنزل عن ${cut(ceilHalf(r.direct))} وسعره الآمن ${cut(ceilHalf(r.safe))}.`, '/pricing');
    else if (r.status === 'below') add('bad', `«${nm}» تحت السعر الآمن`, `يغطي تكلفته بس ما يغطي نصيبه من الإيجار والرواتب. سعره الآمن ${cut(ceilHalf(r.safe))} وأنت تبيعه بـ ${cut(r.shelf)}.`, '/pricing');
  }

  // 2) مبيعات الشهر أقل من نقطة التعادل (من أول أسبوع)
  const day = Number(today.slice(8));
  if (shop.ready && shop.beUnits && day >= 7 && sales.length) {
    const dim = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
    const sold = salesSummary(sales, ctx.calc, today.slice(0, 8) + '01', today).qty;
    const projected = (sold / day) * dim;
    if (projected < shop.beUnits * 0.98) add('warn', 'مبيعاتك هالشهر تحت نقطة التعادل', `بعت ${Math.round(sold)} حبة في ${day} يوم. بهالمعدل تنهي الشهر على ${Math.round(projected)} وتحتاج ${Math.ceil(shop.beUnits)} عشان ما تخسر.`, '/expenses');
  }

  // 3) غلاء المواد: السعر الآمن اليوم مقابل قبل 30 يوم
  const cutoff = addDays(today, -30);
  const overrides = {};
  const byMat = new Map();
  for (const h of history) { if (!byMat.has(h.material_id)) byMat.set(h.material_id, []); byMat.get(h.material_id).push(h); }
  const names = [];
  for (const m of materials) {
    const old = (byMat.get(m.id) || []).filter((h) => String(h.recorded_at).slice(0, 10) <= cutoff).at(-1);
    if (old && Number(old.package_price) !== Number(m.package_price)) { overrides[m.id] = Number(old.package_price); names.push(m.name); }
  }
  if (names.length) {
    const oldCalc = makeCalc(materials, ctx.products, ctx.s, overrides);
    for (const r of rows) {
      if (r.kind === 'addon' || ['norecipe', 'noprice'].includes(r.status)) continue;
      const before = oldCalc.product(r.id);
      if (!before) continue;
      const oldSafe = solveShelf({ cost: before.total, setup: ctx.setup, fp: r.fp });
      if (r.safe - oldSafe >= 0.1) {
        add(r.shelf < r.safe ? 'bad' : 'warn', `ارتفعت تكلفة «${`${r.name} ${r.size}`.trim()}»`, `السعر الآمن صار ${cut(ceilHalf(r.safe))} بدل ${cut(ceilHalf(oldSafe))}${r.shelf < r.safe ? '، وسعرك الحالي تحته' : '، وسعرك الحالي فوقه'}.`, '/pricing');
      }
    }
  }

  // 4) العروض
  for (const o of offers) {
    const an = offerAnalysis(o, ctx);
    const ph = offerPhase(o, today);
    if (ph.phase === 'ended' && !o.restored) add('warn', `انتهى عرض «${o.name}»`, 'تأكد إنك رجّعت الأسعار الأصلية في الكاشير والمنيو، وبعدها علّم العرض «تم الرجوع».', '/offers');
    if (ph.phase === 'ended') continue;
    if (an.status === 'lossEach') add('bad', `عرض «${o.name}» يخسّر على كل حبة`, `سعر الحبة بعد العرض أقل من تكلفتها. أقصى خصم آمن ${Math.floor(an.maxDisc0 * 100)}%.`, '/offers');
    else if (an.status === 'needsVolume') add('warn', `عرض «${o.name}» يربح فقط لو بعت أكثر`, `لازم تبيع ${Number.isFinite(an.requiredUnits) ? Math.ceil(an.requiredUnits) : '∞'} حبة عشان ما تكون أسوأ من بدون عرض (المتوقع ${Math.round(an.unitsTotal)}).`, '/offers');
    if (ph.phase === 'active' && ph.left <= 1) add('info', `عرض «${o.name}» ينتهي ${ph.left === 0 ? 'اليوم' : 'بكرة'}`, 'جهّز رجوع الأسعار الأصلية.', '/offers');
  }

  // 5) بيانات ناقصة تخلي الأرقام وهمية
  if (!expenses.length) add('warn', 'ما أضفت مصاريفك الثابتة', 'أضف الإيجار والرواتب (وراتبك كمالك) والكهرباء عشان يطلع السعر الآمن ونقطة التعادل. بدونها الأرقام ما تغطي مصاريفك.', '/expenses');
  else if (!expenses.some((e) => /مالك|راتبي|صاحب|owner/i.test(`${e.name} ${e.category}`))) add('warn', 'ما أضفت راتبك كمالك', 'بدون راتبك الربح يطلع أكبر من الحقيقي. أضفه في المصاريف.', '/expenses');

  const rank = { bad: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
