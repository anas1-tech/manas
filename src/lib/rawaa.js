// استيراد مبيعات «رواء» من ملف «حركة المنتجات» (Excel)
// ربط الأسماء: يخمّن المنتج من اسم رواء، والمدير يصحح اللي ما انربط.

/** تاريخ الرياض (UTC+3) من وقت رواء. رواء يصدّر الوقت UTC بدون Z */
export const riyadhDay = (iso) => new Date(new Date(`${iso}Z`).getTime() + 3 * 3600e3).toISOString().slice(0, 10);

const cupSize = (t) => {
  const big = /كبير|large|L-|\bL\b/i.test(t);
  const small = /صغير|small|S-|\bS\b/i.test(t);
  const mid = /وسط|medium|M-|\bM\b/i.test(t);
  const kind = /براد|teapot/i.test(t) ? 'براد' : /زجاج|glass/i.test(t) ? 'زجاج' : /ورق|paper/i.test(t) || /كاسة/.test(t) ? 'ورق' : '';
  const sz = mid && !big && !small ? 'وسط' : big ? 'كبير' : small ? 'صغير' : mid ? 'وسط' : '';
  return kind && sz ? `${kind} ${sz}` : null;
};

const TEA = ['شاهي أحمر مدخن', 'شاهي أحمر', 'شاهي أخضر', 'شاهي حليب', 'شاهي كرك', 'شاهي عراقي', 'نعناع طائفي', 'خلطة مأنس'];
const PLAIN = ['فصفص مدخن', 'ماء', 'بودينج', 'تراميسو', 'دوار الشمس', 'شابورة', 'فصفص', 'كرانشي', 'مكسرات ياباني', 'مكسرات مدخن', 'مكسرات مشكل', 'كروسان', 'كيك دخن'];

/** يخمّن [اسم المنتج، الحجم] من اسم رواء. null = ما عرفت. */
export function guess(raw) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const head = s.split('|')[0].trim();
  for (const t of TEA) {
    if (head.startsWith(t) && !(t === 'شاهي أحمر' && head.startsWith('شاهي أحمر مدخن'))) {
      const rest = s.slice(s.indexOf(t) + t.length).replace(/-(خفيف|وسط|زيادة|زياده|مضبوط)\s*$/, (m) => (/براد|كاسة|cup|teapot/i.test(s) ? '' : m));
      const size = cupSize(rest);
      return size ? [t, size] : null;
    }
  }
  if (/v60/i.test(s)) return [/حار/.test(s) ? 'v60 حار' : 'v60 بارد', 'ورق كبير'];
  if (/قهوة اليوم/.test(s)) return /حار/.test(s) ? ['قهوة اليوم حار', 'ورق صغير'] : ['قهوة اليوم بارد', 'ورق كبير'];
  if (/القهوة السعودية/.test(s)) return ['القهوة السعودية', /دلة/.test(s) ? (/كبير/.test(s) ? 'دلة كبيرة' : 'دلة صغيرة') : 'ورق صغير'];
  if (/قهوة تركي/.test(s)) return ['قهوة تركي', 'ورق صغير'];
  if (/ايس تي|آيس تي|الآيس|Iced Tea/i.test(s)) return ['آيس تي', 'كاسة'];
  if (/كركديه/.test(s)) return /حار/.test(s) ? ['كركديه الفخم حار', 'ورق كبير'] : ['كركديه الفخم بارد', 'كاسة كبيرة'];
  if (/موهيتو سفن|7UP/i.test(s)) return ['موهيتو سفن', 'كاسة'];
  if (/موهيتو كود|Code Red/i.test(s)) return ['موهيتو كودرد', 'كاسة'];
  if (/اعادة التعبئه/.test(s)) return ['اعادة تعبئه', /لتر/.test(s) ? 'براد كبير' : 'زجاج كبير'];
  if (/كيندر/.test(s)) return ['كوكيز كيندر', ''];
  if (/كوكيز كلاسيك/.test(s)) return ['كوكيز كلاسيك', ''];
  if (/تشيز كيك/.test(s)) return ['تشيز كيك شوكليت', ''];
  if (PLAIN.includes(head)) return [head, ''];
  return null;
}

// الشاهي المكتوب بدون حجم في رواء: نحدد الحجم من سعر الحبة بأسعار المدخن
const SMOKED_BY_PRICE = { 4: 'ورق صغير', 6: 'ورق كبير', 7: 'زجاج كبير', 8: 'براد صغير', 12: 'براد وسط', 15: 'براد كبير' };
export function withSize(raw, unitPrice) {
  const head = String(raw).split('|')[0].trim();
  if (!TEA.includes(head) || guess(raw)) return raw;
  const size = SMOKED_BY_PRICE[Math.round(unitPrice)];
  return size ? `${head}-كاسة ${size}`.replace('كاسة براد', 'براد') : raw;
}

export const MIN_FILL = '__minfill__';
export const OTHER = '__other__';
export const SKIP = '__skip__';

/** يلقى المنتج من الاسم والحجم. أول واحد بالترتيب. */
export function findProduct(products, [name, size]) {
  return products.find((p) => !p.is_component && p.name === name && (p.size || '') === size) || null;
}

/** تخمين تلقائي لكل اسم: id المنتج، أو MIN_FILL، أو null */
export function autoChoice(raw, products) {
  if (/جلسة مباراة/.test(raw)) return MIN_FILL;
  const g = guess(raw);
  return g ? findProduct(products, g)?.id ?? null : null;
}

/**
 * يقرأ صفوف ملف رواء (مصفوفة صفوف، أولها العناوين).
 * يرجع أسطر البيع والمرتجع فقط. qty سالب للمرتجع. السعر total شامل الضريبة.
 */
export function parseRawaa(rows) {
  const head = rows[0] || [];
  const col = (label) => head.findIndex((h) => String(h).includes(label));
  const c = { name: col('اسم المنتج'), type: col('نوع العملية'), ref: col('مرجع العملية'), at: col('تاريخ العملية'), qty: col('الكمية لكل عملية'), total: col('سعر التجزئة') };
  if (Object.values(c).some((i) => i < 0)) throw new Error('هذا مو ملف «حركة المنتجات» من رواء (ناقص بعض الأعمدة).');
  const seq = new Map();
  const lines = [];
  for (const r of rows.slice(1)) {
    const type = String(r[c.type]);
    if (type !== 'POSSale' && type !== 'POSReturn') continue;
    const q = Math.abs(Number(r[c.qty]));
    const total = Math.abs(Number(r[c.total]));
    if (!q || !Number.isFinite(total)) continue;
    const ref = String(r[c.ref]);
    const n = (seq.get(ref) || 0) + 1;
    seq.set(ref, n);
    const sign = type === 'POSReturn' ? -1 : 1;
    lines.push({ id: `rawaa-${ref}-${n}`, ref, day: riyadhDay(String(r[c.at])), raw: withSize(String(r[c.name]).trim(), total / q), qty: sign * q, total: sign * total });
  }
  return lines;
}

/** مقارنة كل يوم برواء بمبيعات الموقع (غير المستوردة من رواء) */
export function compareDays(lines, sales) {
  const days = new Map();
  for (const l of lines) {
    const d = days.get(l.day) || { day: l.day, qty: 0, total: 0, lines: 0, known: 0, mine: 0 };
    d.qty += l.qty; d.total += l.total; d.lines++;
    days.set(l.day, d);
  }
  const ids = new Set(sales.map((s) => s.id));
  for (const l of lines) if (ids.has(l.id)) days.get(l.day).known++;
  for (const s of sales) {
    const d = days.get(s.sale_date);
    if (d && !String(s.id).startsWith('rawaa-')) d.mine += Number(s.qty) || 0;
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day)).map((d) => ({
    ...d,
    state: d.known === d.lines ? 'done' : d.mine <= 0 ? 'new' : d.mine >= d.qty * 0.95 ? 'covered' : 'partial',
  }));
}
