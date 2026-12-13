import { createClient } from '@supabase/supabase-js';
import { DEFAULT_SETTINGS } from './calc.js';
import { seedData } from './seed.js';
import { asks } from './cupOptions.js';

/** الصنف غير المتوفر ما نعرض سعراته ولا مسببات حساسيته */
export const hideNutritionIfStopped = (it) => (!['out', 'hidden'].includes(it.stock_status || 'ok') ? it : { ...it, calories: null, allergens: [] });

const URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isRemote = Boolean(URL && KEY);
export const supabase = isRemote ? createClient(URL, KEY) : null;

// اسم الجدول ← المفتاح في حالة التطبيق
export const TABLE_KEY = {
  materials: 'materials', products: 'products', price_history: 'history', expenses: 'expenses',
  sales: 'sales', stock_moves: 'moves', supplier_prices: 'offers', staff: 'staff', promos: 'promos', assets: 'assets',
};
const NEW_TABLES = ['expenses', 'sales', 'stock_moves', 'supplier_prices', 'staff', 'promos', 'assets'];

// أعمدة انضافت في تحديثات لاحقة. لو قاعدة البيانات قديمة نحذفها قبل الحفظ بدل ما يفشل
const NEW_COLS = {
  materials: ['density', 'min_stock'],
  products: ['serving_unit', 'kind', 'name_en', 'description_en', 'image_url', 'expected_units', 'buy_price', 'calories', 'allergens', 'ask_sugar', 'ask_herbs', 'stock_status', 'stock_note'],
  settings: ['working_days', 'menu_lang', 'overhead_mode', 'expected_units', 'biz', 'order_enabled', 'order_min', 'order_max_open', 'order_min_label', 'order_start'],
  sales: ['discount'],
};
export let schemaOutdated = false;
const markOutdated = () => {
  if (schemaOutdated) return;
  schemaOutdated = true;
  window.dispatchEvent(new Event('schema-outdated'));
};

/** يجيب كل الصفوف (Supabase يرجع 1000 بالحد الأقصى في الطلب الواحد) */
async function fetchAll(table, build = (q) => q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(supabase.from(table).select('*')).range(from, from + 999);
    if (error) return { error, data: out };
    out.push(...data);
    if (data.length < 1000) return { data: out };
  }
}

// ───────── Supabase ─────────
const remoteDb = {
  async loadAll() {
    const since = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
    // الدور أول: غير المدير يقرأ من عروض (_safe) ما فيها سعر الشراء ولا التكاليف. لو العروض ما انعملت (012) نرجع للجدول.
    const st = await fetchAll('staff', (q) => q.order('email'));
    const email = (await supabase.auth.getUser()).data.user?.email?.toLowerCase();
    const me = (st.data || []).find((x) => x.email.toLowerCase() === email);
    const role = st.error ? 'none' : me?.role || 'none';
    const safe = async (table, build) => {
      if (role === 'admin') return fetchAll(table, build);
      const r = await fetchAll(`${table}_safe`, build);
      return r.error ? fetchAll(table, build) : r;
    };
    const settingsRow = async () => {
      if (role !== 'admin') {
        const r = await supabase.from('settings_safe').select('*').eq('id', 1).maybeSingle();
        if (!r.error) return r;
      }
      return supabase.from('settings').select('*').eq('id', 1).maybeSingle();
    };
    const [s, m, p, h, e, sa, mv, of, , pr, as] = await Promise.all([
      settingsRow(),
      fetchAll('materials', (q) => q.order('name').order('id')),
      safe('products', (q) => q.order('sort').order('name').order('id')),
      fetchAll('price_history', (q) => q.order('recorded_at').order('id')),
      fetchAll('expenses', (q) => q.order('name').order('id')),
      safe('sales', (q) => q.gte('sale_date', since).order('sale_date').order('id')),
      fetchAll('stock_moves', (q) => q.order('created_at').order('id')),
      fetchAll('supplier_prices', (q) => q.order('supplier')),
      fetchAll('promos', (q) => q.order('date_from', { ascending: false })),
      fetchAll('assets', (q) => q.order('name')),
    ]);
    for (const r of [s, m, p, h]) if (r.error) throw r.error;
    if ([e, sa, mv, of, st, pr, as].some((r) => r.error)) markOutdated();
    const probe = await supabase.from('products').select('kind,serving_unit').limit(1);
    const probe2 = await supabase.from('settings').select('overhead_mode,expected_units').limit(1);
    const probe3 = await supabase.from('sales').select('discount').limit(1);
    const probe4 = await supabase.from('settings').select('biz,order_enabled,order_min,order_max_open,order_min_label,order_start').limit(1);
    const probe5 = await supabase.from('products').select('expected_units').limit(1);
    const probe6 = await supabase.from('products').select('buy_price,calories,allergens,ask_sugar,ask_herbs,stock_status,stock_note').limit(1);
    const probe7 = await supabase.from('orders').select('id').limit(1);
    if ([probe, probe2, probe3, probe4, probe5, probe6, probe7].some((r) => r.error)) markOutdated();
    return {
      settings: { ...DEFAULT_SETTINGS, ...(s.data || {}) }, materials: m.data, products: p.data, history: h.data,
      expenses: e.data || [], sales: sa.data || [], moves: mv.data || [], offers: of.data || [], staff: st.data || [], promos: pr.data || [], assets: as.data || [],
      role, email,
    };
  },
  async upsert(table, rows) {
    const list = Array.isArray(rows) ? rows : [rows];
    if (!list.length) return;
    let rows2 = list.map(clean);
    // هالبيانات ما ينفع تنحذف بصمت لو قاعدة البيانات قديمة
    const needsUpdate = table === 'products' && list.some((r) => r.buy_price != null || r.calories != null || r.allergens?.length || r.ask_sugar != null || r.ask_herbs != null);
    const blocked = () => new Error('سعر الشراء والسعرات والحساسية تحتاج تحديث قاعدة البيانات (شوف التنبيه فوق)');
    if (schemaOutdated && needsUpdate) throw blocked();
    if (schemaOutdated && NEW_COLS[table]) rows2 = rows2.map((r) => strip(r, NEW_COLS[table]));
    let { error } = await supabase.from(table).upsert(rows2);
    if (error && NEW_COLS[table] && /column/i.test(error.message)) {
      markOutdated();
      if (needsUpdate) throw blocked();
      ({ error } = await supabase.from(table).upsert(rows2.map((r) => strip(r, NEW_COLS[table]))));
    }
    if (error && NEW_TABLES.includes(table) && /relation|schema cache|does not exist/i.test(error.message)) {
      markOutdated();
      throw new Error('هالميزة تحتاج تحديث قاعدة البيانات (شوف التنبيه فوق)');
    }
    if (error) throw error;
  },
  async remove(table, id, key = 'id') {
    const { error } = await supabase.from(table).delete().eq(key, id);
    if (error) throw error;
  },
  async saveSettings(s) {
    let row = { ...clean(s), id: 1 };
    if (schemaOutdated) row = strip(row, NEW_COLS.settings);
    const { error } = await supabase.from('settings').upsert(row);
    if (error) throw error;
  },
  async uploadImage(file) {
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
    const path = `${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from('menu').upload(path, file, { cacheControl: '31536000', contentType: file.type });
    if (error) throw error;
    return supabase.storage.from('menu').getPublicUrl(path).data.publicUrl;
  },
  async loadMenu() {
    const [menu, shop] = await Promise.all([
      supabase.from('public_menu').select('*'),
      supabase.from('public_shop').select('*').maybeSingle(),
    ]);
    if (menu.error) throw menu.error;
    return { items: menu.data.map(hideNutritionIfStopped), shop: shop.data || {} };
  },
  // ───── الطاولات والطلبات ─────
  async listTables() {
    const { data, error } = await supabase.from('cafe_tables').select('*').order('num');
    if (error) throw error;
    return data;
  },
  async addTables(nums) {
    const { error } = await supabase.from('cafe_tables').insert(nums.map((num) => ({ num })));
    if (error) throw error;
  },
  async removeTable(id) {
    const { error } = await supabase.from('cafe_tables').delete().eq('id', id);
    if (error) throw error;
  },
  async counterTable() {
    const find = async () => (await this.listTables()).find((x) => x.num === 0);
    return (await find()) || (await this.addTables([0]), await find());
  },
  async tableInfo(token) {
    const { data, error } = await supabase.rpc('table_info', { p_token: token });
    if (error) throw error;
    return data;
  },
  async staffOrder(table, items, note) {
    const { data, error } = await supabase.rpc('staff_order', { p_table: table, p_items: items, p_note: note });
    if (error) throw error;
    return data;
  },
  async placeOrder(token, items, note) {
    const { data, error } = await supabase.rpc('place_order', { p_token: token, p_items: items, p_note: note });
    if (error) throw error;
    return data;
  },
  async listOrders() {
    const since = new Date(Date.now() - 2 * 864e5).toISOString();
    const { data, error } = await supabase.from('orders').select('*').gte('created_at', since).order('created_at');
    if (error) throw error;
    return data;
  },
  async setOrderStatus(id, status) {
    const { error } = await supabase.from('orders').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) throw error;
  },
  async payOrder(id) {
    const { error } = await supabase.rpc('pay_order', { p_id: id });
    if (error) throw error;
  },
  async setStock(ids, status, note = '') {
    const { error } = await supabase.rpc('set_stock', { p_ids: ids, p_status: status, p_note: note });
    if (error) throw error;
  },
  subscribeOrders(onChange) {
    const ch = supabase.channel('orders-live').on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, onChange);
    ch.subscribe();
    return () => supabase.removeChannel(ch);
  },
  subscribe(onChange) {
    const ch = supabase.channel('all-changes');
    for (const t of [...Object.keys(TABLE_KEY), 'settings']) ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, onChange);
    ch.subscribe();
    return () => supabase.removeChannel(ch);
  },
};

function strip(row, cols) {
  const o = { ...row };
  for (const c of cols) delete o[c];
  return o;
}

function clean(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) if (!k.startsWith('_')) out[k] = v;
  out.updated_at = new Date().toISOString();
  return out;
}

// ───────── تخزين محلي (وضع التجربة بدون Supabase) ─────────
const LS = 'mans-cost-v1';
const EMPTY = { expenses: [], sales: [], moves: [], offers: [], staff: [], promos: [], assets: [], tables: [], orders: [] };
function readLocal() {
  try {
    const raw = localStorage.getItem(LS);
    if (raw) return { ...EMPTY, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  const seed = { settings: { ...DEFAULT_SETTINGS }, ...EMPTY, ...seedData() };
  writeLocal(seed);
  return seed;
}
function writeLocal(d) {
  try { localStorage.setItem(LS, JSON.stringify(d)); } catch { /* ignore */ }
}
const localDb = {
  async loadAll() { return { ...readLocal(), role: 'admin', email: 'demo' }; },
  async upsert(table, rows) {
    const d = readLocal();
    const list = (Array.isArray(rows) ? rows : [rows]).map(clean);
    const k = TABLE_KEY[table];
    const idKey = table === 'staff' ? 'email' : 'id';
    d[k] = d[k] || [];
    for (const r of list) {
      const i = d[k].findIndex((x) => x[idKey] === r[idKey]);
      if (i >= 0) d[k][i] = { ...d[k][i], ...r }; else d[k].push(r);
    }
    writeLocal(d);
  },
  async remove(table, id, key = 'id') {
    const d = readLocal();
    const k = TABLE_KEY[table];
    d[k] = (d[k] || []).filter((x) => x[key] !== id);
    if (table === 'materials') {
      d.history = d.history.filter((h) => h.material_id !== id);
      d.moves = d.moves.filter((h) => h.material_id !== id);
      d.offers = d.offers.filter((h) => h.material_id !== id);
    }
    writeLocal(d);
  },
  async saveSettings(s) { const d = readLocal(); d.settings = { ...d.settings, ...s }; writeLocal(d); },
  async uploadImage(file) {
    // في الوضع التجريبي نحفظ الصورة مصغرة داخل المتصفح
    return await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(file);
    });
  },
  async loadMenu() {
    const d = readLocal();
    const s = d.settings;
    const f = 1 + (Number(s.vat_rate) || 0) / 100;
    const items = d.products.filter((p) => p.on_menu && !p.is_component && Number(p.sell_price) > 0 && p.stock_status !== 'hidden').map((p) => ({
      id: p.id, name: p.name, size: p.size, category: p.category, description: p.description, serving_ml: p.serving_ml, sort: p.sort,
      kind: p.kind || 'product', name_en: p.name_en, description_en: p.description_en, image_url: p.image_url,
      calories: p.calories, allergens: p.allergens, stock_status: p.stock_status || 'ok', stock_note: p.stock_note || '',
      ask_sugar: asks(p, 'ask_sugar'), ask_herbs: asks(p, 'ask_herbs'),
      shelf_price: s.vat_registered && !p.price_includes_vat ? +(p.sell_price * f).toFixed(2) : p.sell_price,
    }));
    return { items: items.map(hideNutritionIfStopped), shop: { shop_name: s.shop_name, menu_note: s.menu_note, vat_registered: s.vat_registered, menu_lang: s.menu_lang, order_enabled: s.order_enabled !== false, order_min: Number(s.order_min) || 0, order_min_label: s.order_min_label || 'جلسة مباراة' } };
  },
  // نفس منطق دوال قاعدة البيانات، للتجربة على جهاز واحد
  async listTables() { return [...readLocal().tables].sort((a, b) => a.num - b.num); },
  async addTables(nums) {
    const d = readLocal();
    d.tables.push(...nums.map((num) => ({ id: crypto.randomUUID(), num, token: crypto.randomUUID().replaceAll('-', '') })));
    writeLocal(d);
  },
  async removeTable(id) { const d = readLocal(); d.tables = d.tables.filter((t) => t.id !== id); writeLocal(d); },
  async counterTable() {
    const find = async () => (await this.listTables()).find((x) => x.num === 0);
    return (await find()) || (await this.addTables([0]), await find());
  },
  async tableInfo(token) { return readLocal().tables.find((t) => t.token === token)?.num ?? null; },
  async placeOrder(token, items, note) {
    const menu = (await this.loadMenu()).items;
    const d = readLocal();
    const table = d.tables.find((t) => t.token === token);
    if (!table) throw new Error('رمز الطاولة غير صالح');
    if (d.settings.order_enabled === false) throw new Error('الطلب من الجوال متوقف حالياً، تفضل عند الكاشير');
    const open = d.orders.filter((o) => o.table_num === table.num && !o.paid_at && o.status !== 'cancelled').length;
    if (open >= (table.num === 0 ? 40 : Number(d.settings.order_max_open) || 5)) throw new Error('فيه طلبات كثيرة، تفضل عند الكاشير');
    return this._build(d, menu, table.num, items, note, true);
  },
  async staffOrder(table, items, note) {
    return this._build(readLocal(), (await this.loadMenu()).items, Number(table) || 0, items, note, false);
  },
  _build(d, menu, tableNum, items, note, fill) {
    if (!items.length || items.length > 30) throw new Error('عدد الأصناف غير صحيح');
    const lines = items.map(({ id, qty, sugar, herb, note: cupNote }) => {
      if (!Number.isInteger(qty) || qty < 1 || qty > 20) throw new Error('الكمية غير صحيحة');
      const m = menu.find((x) => x.id === id);
      if (!m) throw new Error('فيه صنف ما عاد متوفر، حدّث الصفحة');
      if (m.stock_status === 'out') throw new Error(`غير متوفر: ${m.name} ${m.size || ''}`.trim());
      return {
        id, name: m.name, size: m.size || '', qty, price: Number(m.shelf_price),
        stock: m.stock_status === 'note' ? m.stock_note : '',
        sugar: m.ask_sugar ? sugar || 'مضبوط' : '', herb: m.ask_herbs ? herb || 'بدون' : '', note: String(cupNote || '').slice(0, 100),
      };
    });
    const sum = lines.reduce((a, l) => a + l.price * l.qty, 0);
    const min = Number(d.settings.order_min) || 0;
    if (fill && sum < min) lines.push({ id: 'min-fill', name: d.settings.order_min_label || 'جلسة مباراة', size: '', qty: 1, price: +(min - sum).toFixed(2), sugar: '', herb: '', note: '', stock: '' });
    const day = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' });
    const today = day(new Date().toISOString());
    const last = d.orders.filter((o) => day(o.created_at) === today && o.status !== 'cancelled').reduce((a, o) => Math.max(a, o.ticket ?? o.num), 0);
    const start = Math.max(1, Math.floor(Number(d.settings.order_start) || 1));
    const ticket = last ? Math.max(start, last + 1) : start;
    const order = {
      id: crypto.randomUUID(), num: d.orders.reduce((a, o) => Math.max(a, o.num), 0) + 1, ticket, table_num: tableNum,
      items: lines, total: fill ? Math.max(sum, min) : sum, note: String(note || '').slice(0, 200),
      status: 'new', paid_at: null, created_at: new Date().toISOString(),
    };
    d.orders.push(order);
    writeLocal(d);
    return { num: order.ticket, table_num: order.table_num, total: order.total };
  },
  async listOrders() {
    const since = new Date(Date.now() - 2 * 864e5).toISOString();
    return readLocal().orders.filter((o) => o.created_at >= since);
  },
  async setOrderStatus(id, status) {
    const d = readLocal();
    d.orders = d.orders.map((o) => (o.id === id ? { ...o, status } : o));
    writeLocal(d);
  },
  async payOrder(id) {
    const d = readLocal();
    const o = d.orders.find((x) => x.id === id);
    if (!o || o.paid_at || o.status === 'cancelled') throw new Error('الطلب انلغى أو انسجل دفعه من قبل، حدّث الشاشة');
    o.paid_at = new Date().toISOString();
    const s = d.settings;
    const day = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    d.sales.push(...o.items.map((l) => ({
      id: crypto.randomUUID(), sale_date: day, product_id: l.id, product_name: `${l.name} ${l.size}`.trim(), qty: l.qty,
      unit_price: l.price, unit_net: s.vat_registered ? l.price / (1 + s.vat_rate / 100) : l.price, created_by: 'demo', created_at: o.paid_at,
    })));
    writeLocal(d);
  },
  async setStock(ids, status, note = '') {
    const d = readLocal();
    d.products = d.products.map((p) => (ids.includes(p.id) ? { ...p, stock_status: status, stock_note: status === 'ok' ? '' : note } : p));
    writeLocal(d);
  },
  subscribeOrders(onChange) { return this.subscribe(onChange); },
  subscribe(onChange) {
    const h = (e) => { if (e.key === LS) onChange(); };
    window.addEventListener('storage', h);
    return () => window.removeEventListener('storage', h);
  },
};

export const db = isRemote ? remoteDb : localDb;
