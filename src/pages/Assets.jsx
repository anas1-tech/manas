import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store.jsx';
import { assetMonthly } from '../lib/calc.js';
import { money, num, CUR } from '../lib/format.js';
import { Field, NumInput, Modal, Empty, useConfirm, Combo } from '../components/ui.jsx';

const CATS = ['أدوات التحضير', 'أجهزة', 'أدوات التقديم', 'أثاث وديكور', 'نظافة وأخرى'];
const SUGGEST = ['براد شاي', 'دلة قهوة', 'ترمس', 'غلاية', 'ماكينة قهوة', 'مطحنة', 'ثلاجة', 'فريزر', 'جهاز كاشير', 'أكواب زجاج وفناجين', 'صواني', 'طاولات وكراسي'];

const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const monthsSince = (iso) => (iso ? Math.max(0, (Date.now() - Date.parse(iso)) / (30.44 * 864e5)) : 0);
const blank = () => ({ id: crypto.randomUUID(), name: '', category: 'أدوات التحضير', price: '', qty: 1, life_months: 24, bought_at: todayISO(), notes: '' });

/** أشياء تشتريها ولا تبيعها. إهلاكها الشهري (السعر ÷ العمر) يدخل تلقائياً في المصاريف الثابتة */
export default function Assets() {
  const { assets, saveRows, deleteRow } = useStore();
  const [edit, setEdit] = useState(null);
  const [confirm, confirmUi] = useConfirm();

  const total = assets.reduce((a, x) => a + (Number(x.price) || 0) * (Number(x.qty) || 1), 0);
  const monthly = assets.reduce((a, x) => a + assetMonthly(x), 0);
  const cats = [...new Set([...CATS, ...assets.map((a) => a.category).filter(Boolean)])].filter((c) => assets.some((a) => (a.category || 'أخرى') === c));
  const worn = assets.filter((a) => a.bought_at && monthsSince(a.bought_at) >= Number(a.life_months));

  return (
    <>
      <div className="page-head">
        <div><h1>المعدات والأدوات</h1><p>أشياء تشتريها ولا تبيعها: براد، دلة، أجهزة. نوزّع سعرها على عمرها وتدخل في مصاريفك الشهرية.</p></div>
        <button className="btn primary" onClick={() => setEdit(blank())}><Plus /> إضافة</button>
      </div>

      {assets.length > 0 && (
        <div className="stats" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginBottom: 16 }}>
          <div className="stat"><span>إجمالي اللي دفعته</span><b className="num">{money(total)}</b><small>{CUR} على <span className="num">{assets.length}</span> صنف</small></div>
          <div className="stat"><span>إهلاك الشهر</span><b className="num">{money(monthly)}</b><small>{CUR} تنضاف للمصاريف الثابتة</small></div>
          {worn.length > 0 && <div className="stat"><span>انتهى عمرها</span><b className="num" style={{ color: 'var(--warn)' }}>{worn.length}</b><small>ينفع تغيّرها قريب</small></div>}
        </div>
      )}

      {!assets.length ? (
        <Empty title="ما فيه معدات" action={<button className="btn primary" onClick={() => setEdit(blank())}><Plus /> أضف أول معدّة</button>}>
          البراد التباسي، الدلة، الثلاجة، ماكينة القهوة… اكتب سعرها وكم تتوقع تشتغل، ونحسب كم تكلّفك بالشهر.
        </Empty>
      ) : cats.map((c) => (
        <section key={c} style={{ marginBottom: 16 }}>
          <h3 style={{ margin: '0 0 8px' }}>{c}</h3>
          <div className="list">
            {assets.filter((a) => (a.category || 'أخرى') === c).map((a) => {
              const done = a.bought_at && monthsSince(a.bought_at) >= Number(a.life_months);
              return (
                <button className="item" key={a.id} onClick={() => setEdit({ ...a, bought_at: a.bought_at || '' })}>
                  <span className="item-title">{a.name}{Number(a.qty) > 1 && <span className="muted"> ×{num(a.qty, 0)}</span>} {done && <span className="chip warn">انتهى عمره</span>}</span>
                  <span className="item-sub"><span className="num">{money(Number(a.price))}</span> {CUR} للحبة · عمره <span className="num">{num(Number(a.life_months), 0)}</span> شهر</span>
                  <span className="item-end"><b className="num">{money(assetMonthly(a))}</b><span className="muted small">بالشهر</span></span>
                </button>
              );
            })}
          </div>
        </section>
      ))}

      {edit && (
        <Modal onClose={() => setEdit(null)}>
          <div className="grid">
            <h2>{assets.some((x) => x.id === edit.id) ? 'تعديل' : 'معدّة جديدة'}</h2>
            <Field label="الاسم"><Combo value={edit.name} onChange={(v) => setEdit({ ...edit, name: v })} options={SUGGEST} placeholder="اختر أو اكتب" label="الاسم" /></Field>
            <Field label="التصنيف"><Combo value={edit.category} onChange={(v) => setEdit({ ...edit, category: v })} options={CATS} label="التصنيف" /></Field>
            <div className="grid g2">
              <Field label="سعر الحبة"><NumInput value={edit.price} onChange={(v) => setEdit({ ...edit, price: v })} suffix={CUR} /></Field>
              <Field label="العدد"><NumInput value={edit.qty} onChange={(v) => setEdit({ ...edit, qty: v })} /></Field>
              <Field label="العمر المتوقع" hint="براد وأدوات 12-24 شهر، أجهزة 36-60"><NumInput value={edit.life_months} onChange={(v) => setEdit({ ...edit, life_months: v })} suffix="شهر" /></Field>
              <Field label="تاريخ الشراء"><input type="date" className="input" value={edit.bought_at || ''} onChange={(e) => setEdit({ ...edit, bought_at: e.target.value })} /></Field>
            </div>
            {Number(edit.price) > 0 && Number(edit.life_months) > 0 && (
              <div className="formula"><div className="formula-line">{money(Number(edit.price) * (Number(edit.qty) || 1))} ÷ <b className="num">{num(Number(edit.life_months), 0)}</b> شهر = <b className="num">{money(assetMonthly(edit))}</b> {CUR} بالشهر</div></div>
            )}
            <div className="row">
              <button className="btn primary" disabled={!edit.name.trim() || !(Number(edit.price) > 0) || !(Number(edit.life_months) > 0)} onClick={() => {
                saveRows('assets', [{ ...edit, name: edit.name.trim(), price: Number(edit.price), qty: Number(edit.qty) || 1, life_months: Number(edit.life_months), bought_at: edit.bought_at || null }], 'انحفظت');
                setEdit(null);
              }}>حفظ</button>
              <button className="btn" onClick={() => setEdit(null)}>إلغاء</button>
              <span className="spacer" />
              {assets.some((x) => x.id === edit.id) && <button className="btn ghost danger" onClick={async () => { if (await confirm(`تحذف «${edit.name}»؟`)) { deleteRow('assets', edit.id, 'انحذفت'); setEdit(null); } }}><Trash2 /> حذف</button>}
            </div>
          </div>
        </Modal>
      )}
      {confirmUi}
    </>
  );
}
