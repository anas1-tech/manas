// مسببات الحساسية الغذائية (القائمة المعتمدة عالمياً وفي هيئة الغذاء والدواء السعودية)
// [المفتاح، بالعربي، بالإنجليزي]
export const ALLERGENS = [
  ['gluten', 'غلوتين (قمح)', 'Gluten (wheat)'],
  ['milk', 'حليب ومشتقاته', 'Milk'],
  ['eggs', 'بيض', 'Eggs'],
  ['nuts', 'مكسرات', 'Tree nuts'],
  ['peanuts', 'فول سوداني', 'Peanuts'],
  ['soy', 'صويا', 'Soy'],
  ['sesame', 'سمسم', 'Sesame'],
  ['fish', 'سمك', 'Fish'],
  ['crustaceans', 'قشريات', 'Crustaceans'],
  ['molluscs', 'رخويات', 'Molluscs'],
  ['celery', 'كرفس', 'Celery'],
  ['mustard', 'خردل', 'Mustard'],
  ['lupin', 'ترمس', 'Lupin'],
  ['sulphites', 'كبريتيت', 'Sulphites'],
];

const BY_KEY = new Map(ALLERGENS.map(([k, ar, en]) => [k, { ar, en }]));

export const allergenLabel = (key, lang = 'ar') => BY_KEY.get(key)?.[lang === 'en' ? 'en' : 'ar'] ?? key;

/** null/undefined = ما انحدد، [] = ما فيه مسببات */
export const allergensKnown = (a) => Array.isArray(a);

/** يرتب المسببات بترتيب القائمة ويشيل المكرر والمفاتيح الغريبة */
export const normAllergens = (a) => {
  if (!Array.isArray(a)) return null;
  const set = new Set(a);
  return ALLERGENS.map(([k]) => k).filter((k) => set.has(k));
};

/** السعرات كرقم صالح أو null */
export const normCalories = (v) => {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};

/**
 * يجمع معلومات التغذية لعدة أحجام لنفس المنتج في المنيو:
 * السعرات من أقل قيمة لأعلى قيمة، والمسببات اتحاد كل الأحجام.
 * @param {{calories?: number|null, allergens?: string[]|null}[]} variants
 */
export function mergeInfo(variants) {
  const cals = variants.map((v) => normCalories(v.calories)).filter((c) => c != null);
  const known = variants.filter((v) => allergensKnown(v.allergens));
  const union = new Set(known.flatMap((v) => v.allergens));
  return {
    min: cals.length ? Math.min(...cals) : null,
    max: cals.length ? Math.max(...cals) : null,
    allergens: normAllergens([...union]) ?? [],
  };
}

/** نص السعرات للمنيو: «120 سعرة» أو «70–270 سعرة» */
export function caloriesText({ min, max }, lang = 'ar') {
  if (min == null) return '';
  const n = min === max ? `${min}` : `${min}–${max}`;
  return lang === 'en' ? `${n} kcal` : `${n} سعرة`;
}
