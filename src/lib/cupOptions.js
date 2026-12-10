// خيارات الكوب في طلب الطاولة (نفس القيم في دالة place_order بقاعدة البيانات)
/** رقم 0 = طلب من الكاشير (بدون طاولة) */
export const placeText = (n) => (Number(n) === 0 ? 'الكاشير' : `طاولة ${n}`);

export const SUGAR = ['بدون', 'خفيف', 'مضبوط', 'زيادة'];
export const HERBS = ['بدون', 'حبق', 'نعناع', 'مخلوط'];

/** key = ask_sugar أو ask_herbs. لو ما تحدد: المشروبات اللي لها وصفة */
export const asks = (p, key) => p[key] ?? (p.buy_price == null && (p.kind || 'product') === 'product');

/** وصف اختيارات الكوب للزبون والمطبخ */
export const cupText = (l) => [
  l.sugar && (l.sugar === 'بدون' ? 'بدون سكر' : `سكر ${l.sugar}`),
  l.herb && l.herb !== 'بدون' && (l.herb === 'مخلوط' ? 'حبق ونعناع' : l.herb),
  l.note,
].filter(Boolean).join('، ');
