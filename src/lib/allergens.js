// مسببات الحساسية الشائعة: [المفتاح، عربي، إنجليزي]
export const ALLERGENS = [
  ['milk', 'حليب', 'Milk'],
  ['gluten', 'قمح (جلوتين)', 'Gluten'],
  ['eggs', 'بيض', 'Eggs'],
  ['nuts', 'مكسرات', 'Tree nuts'],
  ['peanuts', 'فول سوداني', 'Peanuts'],
  ['soy', 'صويا', 'Soy'],
  ['sesame', 'سمسم', 'Sesame'],
  ['fish', 'سمك', 'Fish'],
  ['shellfish', 'قشريات', 'Crustaceans'],
  ['molluscs', 'رخويات', 'Molluscs'],
  ['celery', 'كرفس', 'Celery'],
  ['mustard', 'خردل', 'Mustard'],
  ['lupin', 'ترمس', 'Lupin'],
  ['sulphites', 'كبريتيت', 'Sulphites'],
];

export const allergenNames = (keys, lang = 'ar') =>
  ALLERGENS.filter(([k]) => keys?.includes(k)).map(([, ar, en]) => (lang === 'en' ? en : ar)).join(lang === 'en' ? ', ' : '، ');
