import { UNITS, toBase, baseOf, toMaterialBase } from './units.js';

export const DEFAULT_SETTINGS = {
  id: 1,
  shop_name: 'مأنس',
  menu_note: '',
  order_enabled: true, // يقبل طلبات الزبائن من الجوال
  order_min: 0,        // أقل مبلغ للطلب (0 = بدون حد)
  order_min_label: 'جلسة مباراة', // البند اللي يكمّل الطلب للحد الأدنى
  order_start: 1,      // رقم أول طلب باليوم (يتجدد بعد منتصف الليل)
  order_max_open: 5,   // أكثر عدد طلبات غير مدفوعة للطاولة الواحدة
  vat_rate: 15,
  vat_registered: false,
  target_margin: 65,
  default_waste: 0,
  overhead_mode: 'unit', // unit = بالتساوي على كل حبة، price = حسب سعر المنتج، off = بدون
  expected_units: null,  // كم حبة تبيع بالشهر (تقدير). لو فاضي ناخذه من مبيعات آخر 30 يوم
  biz: {},               // إعدادات التسعير (الرسوم، القنوات، الاحتياطي…) انظر BIZ_DEFAULTS
};

/** إعدادات التسعير. أي قيمة ناقصة تاخذ الافتراضي */
export const BIZ_DEFAULTS = {
  card_share: 70,          // % من الطلبات تُدفع بالبطاقة (مدى/فيزا)
  card_fee: 1.2,           // % متوسط رسوم البطاقة من المبلغ الشامل
  takeaway_share: 0,       // % من الطلبات سفري
  delivery_share: 0,       // % من الطلبات عبر تطبيقات التوصيل
  delivery_commission: 20, // % عمولة تطبيق التوصيل
  pack_takeaway: 0,        // تغليف إضافي لكل حبة سفري (كيس، حامل، غطاء إضافي) ر.س
  pack_delivery: 0,        // تغليف إضافي لكل حبة توصيل ر.س
  delivery_markup: 0,      // % زيادة سعر التطبيق عن سعر المحل
  contingency: 5,          // % احتياطي طوارئ فوق المصاريف الثابتة
  net_margin: 15,          // % هامش الربح الصافي المطلوب (بعد كل المصاريف)
  near_margin: 8,          // % تحت هالنسبة نقول «قريب من التعادل»
  profit_target: 0,        // هدف الربح الشهري ر.س
};

export function bizOf(s) {
  const o = { ...BIZ_DEFAULTS };
  for (const [k, v] of Object.entries(s?.biz || {})) if (k in o && v !== '' && v != null && Number.isFinite(Number(v))) o[k] = Number(v);
  return o;
}

/**
 * القنوات (محلي / سفري / توصيل): رسوم كل قناة ونسبة الطلبات منها.
 * الرسوم تنحسب من السعر الشامل: البطاقة (مدى/فيزا) للمحلي والسفري، والعمولة للتوصيل.
 */
export function channelSetup(s) {
  const b = bizOf(s);
  const card = (b.card_share / 100) * (b.card_fee / 100);
  const chans = {
    dine: { label: 'محلي', fee: card, pack: 0, markup: 0 },
    take: { label: 'سفري', fee: card, pack: b.pack_takeaway, markup: 0 },
    delivery: { label: 'توصيل', fee: b.delivery_commission / 100, pack: b.pack_delivery, markup: b.delivery_markup / 100 },
  };
  const d = Math.min(100, Math.max(0, b.delivery_share));
  const t = Math.min(100 - d, Math.max(0, b.takeaway_share));
  const mix = { dine: (100 - d - t) / 100, take: t / 100, delivery: d / 100 };
  const f = s?.vat_registered ? 1 + (Number(s.vat_rate) || 0) / 100 : 1;
  return { b, chans, mix, f };
}

/** متوسط رسوم الدفع/العمولة (نسبة من سعر الحبة) والتغليف الإضافي حسب نسبة كل قناة */
export function blendedVar(s) {
  const { chans, mix } = channelSetup(s);
  let feeRate = 0, pack = 0;
  for (const k of Object.keys(chans)) { feeRate += mix[k] * (1 + chans[k].markup) * chans[k].fee; pack += mix[k] * chans[k].pack; }
  return { feeRate, pack };
}

export const vatFactor = (s) => 1 + (Number(s?.vat_rate) || 0) / 100;

/**
 * سعر العبوة الفعلي اللي يدخل في التكلفة.
 * - المسجل بالضريبة يسترجع ضريبة المشتريات ← التكلفة بدون ضريبة.
 * - غير المسجل ما يسترجعها ← التكلفة شاملة الضريبة.
 */
export function effectivePackagePrice(m, s) {
  const f = vatFactor(s);
  let p = Number(m.package_price) || 0;
  if (s.vat_registered) {
    if (m.price_includes_vat) p = p / f;
  } else if (!m.price_includes_vat) {
    p = p * f;
  }
  return p;
}

/** كمية العبوة كاملة بوحدة الأساس (جرام/مل/حبة) */
export function packageBaseQty(m) {
  const units = Number(m.units_per_package) || 0;
  return units * toBase(m.unit_size ?? 1, m.size_unit || 'pcs');
}

export const materialBase = (m) => baseOf(m.size_unit || 'pcs');

/** تكلفة جرام/مل/حبة واحدة */
export function costPerBase(m, s) {
  const q = packageBaseQty(m);
  return q > 0 ? effectivePackagePrice(m, s) / q : 0;
}

/** تكلفة الحبة الواحدة من العبوة (مثل علبة الحليب الوحدة) */
export function costPerPiece(m, s) {
  const n = Number(m.units_per_package) || 0;
  return n > 0 ? effectivePackagePrice(m, s) / n : 0;
}

/** سعر البيع: الصافي (الإيراد الفعلي) والمعروض للزبون */
export function priceParts(p, s) {
  const f = vatFactor(s);
  const price = Number(p.sell_price) || 0;
  if (!s.vat_registered) return { net: price, shelf: price, vat: 0 };
  const net = p.price_includes_vat ? price / f : price;
  const shelf = p.price_includes_vat ? price : price * f;
  return { net, shelf, vat: shelf - net };
}

export function marginStatus(margin, s) {
  if (margin == null) return 'none';
  const target = (Number(s.target_margin) || 0) / 100;
  if (margin >= target) return 'good';
  if (margin >= target - 0.15) return 'warn';
  return 'bad';
}

/** يقترح سعر بيع يحقق الهامش المستهدف، مقرّب لأقرب نص ريال للأعلى */
export function suggestPrice(cost, s, marginPct = s.target_margin) {
  const m = Math.min(Number(marginPct) || 0, 95) / 100;
  const net = cost / (1 - m);
  const shelf = s.vat_registered ? net * vatFactor(s) : net;
  return { net, shelf, rounded: Math.ceil(shelf * 2 - 1e-9) / 2 };
}

/** منتج يُشترى جاهز بالحبة (له سعر شراء بدل الوصفة) */
export const isPiece = (p) => p.buy_price != null && !p.is_component && (p.kind || 'product') === 'product';

/**
 * يبني حاسبة لكل المنتجات (مع دعم المنتجات المدموجة داخل بعض).
 * overrides: { [materialId]: package_price } للمحاكاة.
 */
export function makeCalc(materials, products, s, overrides = {}) {
  const mats = new Map(materials.map((m) => [m.id, overrides[m.id] != null ? { ...m, package_price: overrides[m.id] } : m]));
  const prods = new Map(products.map((p) => [p.id, p]));
  const cache = new Map();

  function product(id, stack = []) {
    if (cache.has(id)) return cache.get(id);
    const p = prods.get(id);
    if (!p) return null;
    if (stack.includes(id)) return { total: 0, raw: 0, waste: 0, lines: [], issues: ['دمج دائري: المنتج يحتوي نفسه'] };

    const lines = [];
    const issues = [];
    let raw = 0;
    const piece = isPiece(p);
    if (piece) {
      // منتج جاهز: تكلفته سعر شرائه (شامل الضريبة)
      const buy = Number(p.buy_price) || 0;
      raw = s.vat_registered ? buy / vatFactor(s) : buy;
      lines.push({ type: 'buy', id: 'buy', name: 'سعر الشراء', cost: raw, baseQty: 0 });
    }
    for (const it of piece ? [] : p.items || []) {
      const qtyBase = toBase(it.qty, it.unit);
      const ub = baseOf(it.unit);
      if (!it.id) { lines.push({ ...it, name: '', cost: 0, baseQty: 0, empty: true }); continue; }
      if (it.type === 'product') {
        const sp = prods.get(it.id);
        if (!sp) { issues.push('مكوّن محذوف'); lines.push({ ...it, name: 'مكوّن محذوف', cost: 0, missing: true }); continue; }
        const sub = product(it.id, [...stack, id]);
        const yBase = toBase(sp.yield_qty || 1, sp.yield_unit || 'pcs');
        const yb = baseOf(sp.yield_unit || 'pcs');
        if (yb !== ub) issues.push(`وحدة ${sp.name} لازم تكون ${UNITS[sp.yield_unit || 'pcs'].label}`);
        const cost = yBase > 0 && yb === ub ? (sub.total / yBase) * qtyBase : 0;
        raw += cost;
        lines.push({ ...it, name: sp.name + (sp.size ? ` (${sp.size})` : ''), cost, base: yb, baseQty: qtyBase, isProduct: true });
      } else {
        const m = mats.get(it.id);
        if (!m) { issues.push('مادة محذوفة'); lines.push({ ...it, name: 'مادة محذوفة', cost: 0, missing: true }); continue; }
        const mb = materialBase(m);
        const q = toMaterialBase(it.qty, it.unit, m);
        if (Number.isNaN(q)) issues.push(`«${m.name}» تنقاس بـ${mb === 'g' ? 'الوزن' : mb === 'ml' ? 'الحجم' : 'العدد'}. لو تبي تقيسها بـ${ub === 'g' ? 'الوزن' : 'الحجم'}، حط لها كثافة في صفحة المواد`);
        const cost = Number.isNaN(q) ? 0 : costPerBase(m, s) * q;
        raw += cost;
        lines.push({ ...it, name: m.name, cost, base: mb, baseQty: Number.isNaN(q) ? 0 : q });
      }
    }
    const waste = raw * ((Number(p.waste_pct) || 0) / 100);
    const total = raw + waste;
    const { net, shelf, vat } = priceParts(p, s);
    // للعروض: كم سعرها لو انشرت كل حبة لحالها
    const itemsShelf = (p.items || []).reduce((acc, it) => {
      const sp = it.type === 'product' && prods.get(it.id);
      return sp && !sp.is_component ? acc + priceParts(sp, s).shelf * toBase(it.qty, it.unit) : acc;
    }, 0);
    const profit = net - total;
    const noRecipe = piece ? !(Number(p.buy_price) > 0) : !(p.items || []).some((it) => it.id);
    const margin = net > 0 && !noRecipe ? profit / net : null;
    const liquidMl = lines.filter((l) => l.base === 'ml').reduce((a, l) => a + l.baseQty, 0);
    const res = { id, product: p, lines, raw, waste, total, net, shelf, vat, profit, margin, liquidMl, issues, noRecipe, itemsShelf, status: p.is_component ? 'none' : noRecipe ? 'norecipe' : marginStatus(margin, s) };
    cache.set(id, res);
    return res;
  }

  const all = () => products.map((p) => product(p.id));
  return { product, all, mats };
}

/** المنتجات اللي تستخدم مادة (مباشرة أو عبر مكوّن مدموج) */
export function productsUsingMaterial(materialId, products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const uses = (p, seen = new Set()) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return (p.items || []).some((it) =>
      it.type === 'product' ? byId.get(it.id) && uses(byId.get(it.id), seen) : it.id === materialId,
    );
  };
  return products.filter((p) => uses(p));
}

/**
 * كم يستهلك المنتج الواحد من مادة (بوحدة أساس المادة)، مع الخلطات والهدر.
 */
export function materialUsage(materialId, productId, materials, products, seen = []) {
  const p = products.find((x) => x.id === productId);
  const m = materials.find((x) => x.id === materialId);
  if (!p || !m || seen.includes(productId)) return 0;
  let total = 0;
  for (const it of p.items || []) {
    if (it.type === 'product') {
      const sp = products.find((x) => x.id === it.id);
      if (!sp) continue;
      const yBase = toBase(sp.yield_qty || 1, sp.yield_unit || 'pcs');
      if (!yBase || baseOf(sp.yield_unit || 'pcs') !== baseOf(it.unit)) continue;
      total += (materialUsage(materialId, sp.id, materials, products, [...seen, productId]) / yBase) * toBase(it.qty, it.unit);
    } else if (it.id === materialId) {
      const q = toMaterialBase(it.qty, it.unit, m);
      if (!Number.isNaN(q)) total += q;
    }
  }
  return total * (1 + (Number(p.waste_pct) || 0) / 100);
}

/** كم يستهلك المنتج الواحد من كل مادة: Map(materialId → كمية بوحدة الأساس) */
export function usageMap(productId, products, materials, seen = []) {
  const out = new Map();
  const p = products.find((x) => x.id === productId);
  if (!p || seen.includes(productId)) return out;
  const w = 1 + (Number(p.waste_pct) || 0) / 100;
  for (const it of p.items || []) {
    if (!it.id) continue;
    if (it.type === 'product') {
      const sp = products.find((x) => x.id === it.id);
      if (!sp) continue;
      const yBase = toBase(sp.yield_qty || 1, sp.yield_unit || 'pcs');
      if (!yBase || baseOf(sp.yield_unit || 'pcs') !== baseOf(it.unit)) continue;
      const factor = toBase(it.qty, it.unit) / yBase;
      for (const [mid, q] of usageMap(sp.id, products, materials, [...seen, productId])) out.set(mid, (out.get(mid) || 0) + q * factor * w);
    } else {
      const m = materials.find((x) => x.id === it.id);
      if (!m) continue;
      const q = toMaterialBase(it.qty, it.unit, m);
      if (!Number.isNaN(q)) out.set(m.id, (out.get(m.id) || 0) + q * w);
    }
  }
  return out;
}

/**
 * المخزون الحالي لكل مادة (بوحدة الأساس) = اللي دخل − اللي انصرف في المبيعات.
 * المبيعات تنحسب من أول جرد/استلام للمادة وطالع.
 */
export function stockLevels(materials, products, moves, sales) {
  const start = new Map();
  const level = new Map();
  for (const mv of moves) {
    level.set(mv.material_id, (level.get(mv.material_id) || 0) + Number(mv.qty_base || 0));
    const d = String(mv.created_at || '').slice(0, 10);
    if (!start.has(mv.material_id) || d < start.get(mv.material_id)) start.set(mv.material_id, d);
  }
  const usageCache = new Map();
  const use = (pid) => {
    if (!usageCache.has(pid)) usageCache.set(pid, usageMap(pid, products, materials));
    return usageCache.get(pid);
  };
  for (const sale of sales) {
    for (const [mid, q] of use(sale.product_id)) {
      if (!start.has(mid) || sale.sale_date < start.get(mid)) continue;
      level.set(mid, (level.get(mid) || 0) - q * Number(sale.qty || 0));
    }
  }
  return { level, tracked: start, use };
}

/** إهلاك الشهر لمعدّة: السعر × العدد ÷ العمر بالأشهر */
export const assetMonthly = (a) => ((Number(a.price) || 0) * (Number(a.qty) || 1)) / Math.max(1, Number(a.life_months) || 1);

/** المعدات كمصاريف شهرية (تنضاف لقائمة المصاريف الثابتة) */
export const assetExpenses = (assets = []) =>
  assets.map((a) => ({ id: `asset:${a.id}`, name: `إهلاك ${a.name}`, category: 'معدات', amount: assetMonthly(a), period: 'month', _asset: true }));

/** المصاريف الثابتة في الشهر قبل الاحتياطي */
export function monthlyBase(expenses, s) {
  const days = Number(s.working_days) || 30;
  const f = { day: days, week: 52 / 12, month: 1, year: 1 / 12 };
  return expenses.reduce((a, e) => a + (Number(e.amount) || 0) * (f[e.period] ?? 1), 0);
}

/** المصاريف الثابتة في الشهر شاملة احتياطي الطوارئ */
export function monthlyFixed(expenses, s) {
  return monthlyBase(expenses, s) * (1 + bizOf(s).contingency / 100);
}

/** ربح الكوب المتوسط: من مبيعات آخر 30 يوم إن وجدت، وإلا متوسط المنتجات */
export function avgUnitProfit(calc, products, sales, s) {
  const v = s ? blendedVar(s) : { feeRate: 0, pack: 0 };
  const since = new Date(Date.now() + 3 * 36e5 - 30 * 864e5).toISOString().slice(0, 10);
  let qty = 0, profit = 0;
  for (const sa of sales) {
    if (sa.sale_date < since) continue;
    const c = calc.product(sa.product_id);
    if (!c || c.noRecipe) continue;
    const net = sa.unit_net != null ? Number(sa.unit_net) : c.net;
    const cost = sa.unit_cost != null ? Number(sa.unit_cost) : c.total;
    const q = Number(sa.qty);
    qty += q;
    profit += (net - cost) * q - (Number(sa.unit_price) * v.feeRate + v.pack) * q;
  }
  if (qty > 0) return { value: profit / qty, from: 'sales' };
  const list = products.filter((p) => !p.is_component && (p.kind || 'product') === 'product').map((p) => calc.product(p.id)).filter((c) => c && !c.noRecipe && c.net > 0);
  if (!list.length) return { value: null, from: 'none' };
  return { value: list.reduce((a, c) => a + c.profit - (c.shelf * v.feeRate + v.pack), 0) / list.length, from: 'products' };
}

/** نقطة التعادل */
export function breakEven(fixed, unitProfit, s) {
  if (!unitProfit || unitProfit <= 0) return null;
  const perMonth = fixed / unitProfit;
  return { perMonth, perDay: perMonth / (Number(s.working_days) || 30) };
}

/** مبلغ الخصم: d = { v, t: 'pct' | 'amt' }، ما يزيد عن المبلغ نفسه */
export function discAmount(base, d) {
  const v = Number(d?.v) || 0;
  if (v <= 0 || base <= 0) return 0;
  return Math.min(base, d.t === 'amt' ? v : (base * Math.min(v, 100)) / 100);
}

/**
 * يطبّق خصم كل منتج ثم الخصم الشامل على الطلب.
 * lines: [{ id, n, shelf }] ← يرجع لكل سطر نسبة اللي ينحسب من سعره (factor) ومبلغ خصمه.
 */
export function applyDiscounts(lines, lineDisc = {}, orderDisc = null) {
  const rows = lines.map((l) => {
    const gross = l.shelf * l.n;
    const off = discAmount(gross, lineDisc[l.id]);
    return { ...l, gross, lineOff: off, after: gross - off };
  });
  const gross = rows.reduce((a, r) => a + r.gross, 0);
  const sub = rows.reduce((a, r) => a + r.after, 0);
  const orderOff = discAmount(sub, orderDisc);
  // الخصم الشامل يتوزع على الأسطر حسب مبلغ كل سطر
  for (const r of rows) {
    r.orderOff = sub ? (orderOff * r.after) / sub : 0;
    r.final = r.after - r.orderOff;
    r.discount = r.gross - r.final;
    r.factor = r.gross ? r.final / r.gross : 1;
  }
  const lineOff = rows.reduce((a, r) => a + r.lineOff, 0);
  return { rows, gross, lineOff, orderOff, discount: lineOff + orderOff, total: gross - lineOff - orderOff };
}

/** ملخص المبيعات (يستخدم التكلفة وقت البيع لو موجودة) */
export function salesSummary(sales, calc, from, to) {
  let qty = 0, revenue = 0, net = 0, cost = 0, discount = 0;
  const byProduct = new Map();
  const byDay = new Map();
  for (const sa of sales) {
    if ((from && sa.sale_date < from) || (to && sa.sale_date > to)) continue;
    const c = calc.product(sa.product_id);
    const q = Number(sa.qty) || 0;
    const r = Number(sa.unit_price) * q;
    const n = (sa.unit_net != null ? Number(sa.unit_net) : c?.net ?? Number(sa.unit_price)) * q;
    const k = (sa.unit_cost != null ? Number(sa.unit_cost) : c?.total ?? 0) * q;
    qty += q; revenue += r; net += n; cost += k; discount += Number(sa.discount) || 0;
    const bp = byProduct.get(sa.product_id) || { id: sa.product_id, name: sa.product_name || c?.product.name || '؟', size: c?.product.size || '', qty: 0, revenue: 0, profit: 0 };
    bp.qty += q; bp.revenue += r; bp.profit += n - k;
    byProduct.set(sa.product_id, bp);
    const bd = byDay.get(sa.sale_date) || { date: sa.sale_date, qty: 0, revenue: 0, net: 0, cost: 0 };
    bd.qty += q; bd.revenue += r; bd.net += n; bd.cost += k;
    byDay.set(sa.sale_date, bd);
  }
  return { qty, revenue, net, cost, discount, profit: net - cost, byProduct: [...byProduct.values()], byDay };
}

/**
 * توزيع المصاريف الثابتة (إيجار، كهرباء…) على المنتجات.
 * - unit: كل حبة تتحمل نفس المبلغ = مصاريف الشهر ÷ عدد الحبات المباعة بالشهر.
 * - price: كل منتج يتحمل نسبة من سعره = مصاريف الشهر ÷ مبيعات الشهر.
 */
export function overheadInfo(expenses, s, sales, calc) {
  const fixed = monthlyFixed(expenses, s);
  const mode = s.overhead_mode || 'unit';
  // مبيعات آخر 30 يوم
  const since = new Date(Date.now() + 3 * 36e5 - 30 * 864e5).toISOString().slice(0, 10);
  let soldQty = 0, soldNet = 0, firstDay = null;
  for (const sa of sales) {
    if (sa.sale_date < since) continue;
    const c = calc.product(sa.product_id);
    if (c?.product.kind === 'addon') continue;
    const q = Number(sa.qty) || 0;
    soldQty += q;
    soldNet += (sa.unit_net != null ? Number(sa.unit_net) : c?.net ?? Number(sa.unit_price)) * q;
    if (!firstDay || sa.sale_date < firstDay) firstDay = sa.sale_date;
  }
  // لو المبيعات أقل من 30 يوم نكبّرها لشهر كامل
  const days = firstDay ? Math.max(1, Math.round((Date.now() - new Date(firstDay)) / 864e5) + 1) : 0;
  // أقل من أسبوع مبيعات: ما نعتمد عليها في توزيع المصاريف (تضخّم الشهر)، ونرجع للتقدير
  const scale = days >= 7 ? 30 / Math.min(days, 30) : 0;
  const salesUnits = soldQty * scale;
  const salesNet = soldNet * scale;
  const expected = Number(s.expected_units) > 0 ? Number(s.expected_units) : null;
  const units = expected ?? (salesUnits > 0 ? salesUnits : null);
  const source = expected ? 'estimate' : salesUnits > 0 ? 'sales' : 'none';
  // صافي المبيعات المتوقع (لطريقة «حسب السعر»): من المبيعات، أو التقدير × متوسط السعر
  let revenue = salesNet > 0 && !expected ? salesNet : null;
  if (!revenue && units) {
    const avg = salesUnits > 0 ? salesNet / salesUnits : (() => {
      const l = calc.all().filter((c) => c && !c.product.is_component && c.product.kind !== 'addon' && c.net > 0);
      return l.length ? l.reduce((a, c) => a + c.net, 0) / l.length : 0;
    })();
    revenue = units * avg || null;
  }
  const perUnit = fixed && units ? fixed / units : 0;
  const rate = fixed && revenue ? fixed / revenue : 0;
  const active = mode !== 'off' && fixed > 0 && (mode === 'unit' ? perUnit > 0 : rate > 0);
  return { fixed, mode, units, source, salesUnits, perUnit, rate, revenue, active };
}

/** نصيب منتج واحد من المصاريف */
export function overheadFor(c, oh) {
  if (!oh?.active || !c || c.product.is_component || c.product.kind === 'addon') return 0;
  if (oh.mode === 'price') return c.net * oh.rate;
  // العرض يتحمل نصيب كل حبة فيه
  return oh.perUnit * piecesOf(c);
}

/** كم حبة داخل المنتج (الكومبو فيه أكثر من حبة) */
export function piecesOf(c) {
  return c.product.kind === 'combo' ? (c.product.items || []).reduce((a, it) => a + (it.type === 'product' ? toBase(it.qty, it.unit) : 0), 0) || 1 : 1;
}

/** التكلفة الكاملة والربح الصافي */
export function fullCost(c, oh) {
  const share = overheadFor(c, oh);
  const total = c.total + share;
  const netProfit = c.net - total;
  return { share, total, netProfit, netMargin: c.net > 0 && !c.noRecipe ? netProfit / c.net : null };
}
