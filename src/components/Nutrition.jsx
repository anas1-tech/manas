import { TriangleAlert } from 'lucide-react';
import { ALLERGENS, allergenNames } from '../lib/allergens.js';

export function AllergenPicker({ value = [], onChange }) {
  const toggle = (k) => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k]);
  return (
    <div className="chips">
      {ALLERGENS.map(([k, l]) => <button type="button" key={k} className="filter-chip" aria-pressed={value.includes(k)} onClick={() => toggle(k)}>{l}</button>)}
    </div>
  );
}

/** تنبيه الحساسية تحت اسم الصنف في المنيو */
export function AllergenWarning({ keys, lang }) {
  if (!keys?.length) return null;
  return (
    <span className="allergen">
      <TriangleAlert aria-hidden="true" />
      {lang === 'en' ? 'Contains: ' : 'يحتوي على: '}{allergenNames(keys, lang)}
    </span>
  );
}

/** تنبيه كبير وواضح: بلّغ الموظف لو عندك حساسية. lang: ar | en | both */
export function AllergyAlert({ lang = 'ar' }) {
  return (
    <div className="allergy-alert" role="note">
      <TriangleAlert aria-hidden="true" />
      <div>
        {lang !== 'en' && <strong>إذا عندك حساسية من أي طعام، بلّغ الموظف قبل الطلب.</strong>}
        {lang !== 'ar' && <strong dir="ltr">If you have a food allergy, tell our staff before you order.</strong>}
      </div>
    </div>
  );
}

/** ملاحظة أسفل المنيو. noAlert: التنبيه معروض فوق (منيو الجوال) */
export function NutritionNote({ items, lang, noAlert = false }) {
  const cal = items.some((i) => i.calories != null);
  const al = items.some((i) => i.allergens?.length);
  if (!cal && !al) return null;
  return (
    <>
      {al && !noAlert && <AllergyAlert lang={lang} />}
      {cal && <p className="nutrition-note">{lang === 'en' ? 'Adults need about 2000 calories a day on average.' : 'يحتاج البالغ في المتوسط 2000 سعرة حرارية يومياً.'}</p>}
    </>
  );
}
