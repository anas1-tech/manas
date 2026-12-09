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

/** ملاحظة أسفل المنيو */
export function NutritionNote({ items, lang }) {
  const cal = items.some((i) => i.calories != null);
  const al = items.some((i) => i.allergens?.length);
  if (!cal && !al) return null;
  return (
    <p className="nutrition-note">
      {al && (lang === 'en' ? 'If you have a food allergy, please tell our staff before ordering. ' : 'إذا عندك حساسية من أي طعام، بلّغ الموظف قبل الطلب. ')}
      {cal && (lang === 'en' ? 'Adults need about 2000 calories a day on average.' : 'يحتاج البالغ في المتوسط 2000 سعرة حرارية يومياً.')}
    </p>
  );
}
