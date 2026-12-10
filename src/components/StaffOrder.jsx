import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { db } from '../lib/db.js';
import { money, CUR } from '../lib/format.js';
import { Modal, Field, Seg } from './ui.jsx';
import { SUGAR, HERBS, cupText } from '../lib/cupOptions.js';

const price = (v) => (Number.isInteger(Number(v)) ? String(Number(v)) : money(Number(v)));

/** إدخال طلب يدوي من الكاشير أو المدير (زبون ما استخدم الباركود). ياخذ رقم الطلب التالي نفسه */
export default function StaffOrder({ onClose, onDone, toast }) {
  const [menu, setMenu] = useState(null);
  const [q, setQ] = useState('');
  const [table, setTable] = useState('');
  const [note, setNote] = useState('');
  const [cart, setCart] = useState([]); // [{id, sugar, herb, note, qty}]
  const [pick, setPick] = useState(null); // صنف ينتظر اختيار السكر/الإضافات
  const [busy, setBusy] = useState(false);

  useEffect(() => { db.loadMenu().then((m) => setMenu(m.items)).catch((e) => toast(e.message, 'err')); }, []);
  const byId = useMemo(() => new Map((menu || []).map((i) => [i.id, i])), [menu]);

  const groups = useMemo(() => {
    const g = new Map();
    for (const it of [...(menu || [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))) {
      if (q && !`${it.name} ${it.name_en || ''}`.toLowerCase().includes(q.trim().toLowerCase())) continue;
      if (!g.has(it.name)) g.set(it.name, []);
      g.get(it.name).push(it);
    }
    return [...g];
  }, [menu, q]);

  const keyOf = (l) => JSON.stringify([l.id, l.sugar || '', l.herb || '', l.note || '']);
  const change = (item, d) => setCart((c) => {
    const found = c.find((l) => keyOf(l) === keyOf(item));
    if (!found) return d > 0 ? [...c, { ...item, qty: d }] : c;
    return c.map((l) => (l === found ? { ...l, qty: Math.min(20, l.qty + d) } : l)).filter((l) => l.qty > 0);
  });
  const add = (s) => {
    if (s.stock_status === 'out') return;
    if (!s.ask_sugar && !s.ask_herbs) return change({ id: s.id }, 1);
    setPick({ id: s.id, sugar: s.ask_sugar ? 'مضبوط' : '', herb: s.ask_herbs ? 'بدون' : '', note: '' });
  };

  const lines = cart.filter((l) => byId.has(l.id)).map((l) => ({ ...l, it: byId.get(l.id) }));
  const total = lines.reduce((a, l) => a + Number(l.it.shelf_price) * l.qty, 0);

  const send = async () => {
    setBusy(true);
    try {
      const res = await db.staffOrder(table === '' ? 0 : Math.floor(Number(table)), lines.map(({ it, ...l }) => l), note.trim());
      onDone(res);
    } catch (e) {
      toast(`ما انرسل الطلب: ${e.message}`, 'err');
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <div className="grid">
        <h2>طلب جديد من الكاشير</h2>
        <p className="muted small" style={{ margin: 0 }}>لزبون ما استخدم الباركود. ياخذ رقم الطلب التالي ويوصل المطبخ، والأسعار من المنيو.</p>
        {!menu ? <p className="muted">جاري التحميل…</p> : (
          <>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث عن صنف" aria-label="ابحث عن صنف" />
            <div className="staff-items">
              {groups.map(([name, sizes]) => (
                <div className="staff-item" key={name}>
                  <b>{name}</b>
                  <span className="pills">
                    {sizes.map((s) => (
                      <button key={s.id} className={`pill${s.stock_status === 'out' ? ' out' : ''}`} disabled={s.stock_status === 'out'} onClick={() => add(s)}>
                        <span className="pill-size">{s.size || 'السعر'}</span><b className="num">{price(s.shelf_price)}</b>
                        {s.stock_status === 'out' && <span className="pill-out">غير متوفر</span>}
                      </button>
                    ))}
                  </span>
                </div>
              ))}
              {!groups.length && <p className="muted">ما فيه نتائج.</p>}
            </div>

            {pick && byId.has(pick.id) && (
              <div className="staff-pick">
                <b>{byId.get(pick.id).name} {byId.get(pick.id).size}</b>
                {byId.get(pick.id).ask_sugar && <Field label="السكر" group><Seg value={pick.sugar} onChange={(sugar) => setPick({ ...pick, sugar })} label="السكر" options={SUGAR.map((v) => [v, v])} /></Field>}
                {byId.get(pick.id).ask_herbs && <Field label="حبق أو نعناع" group><Seg value={pick.herb} onChange={(herb) => setPick({ ...pick, herb })} label="حبق أو نعناع" options={HERBS.map((v) => [v, v])} /></Field>}
                <input className="input" value={pick.note} maxLength={100} onChange={(e) => setPick({ ...pick, note: e.target.value })} placeholder="ملاحظة على الكوب (اختياري)" aria-label="ملاحظة على الكوب" />
                <div className="row">
                  <button className="btn primary" onClick={() => { change({ ...pick, note: pick.note.trim() }, 1); setPick(null); }}>أضف</button>
                  <button className="btn" onClick={() => setPick(null)}>إلغاء</button>
                </div>
              </div>
            )}

            {lines.length > 0 && (
              <ul className="cart-lines">
                {lines.map((l) => (
                  <li key={keyOf(l)}>
                    <span>{l.it.name} {l.it.size}{cupText(l) && <small className="cup-opts">{cupText(l)}</small>}<small className="muted num">{money(Number(l.it.shelf_price) * l.qty)}</small></span>
                    <span className="counter">
                      <button onClick={() => change(l, -1)} aria-label={`نقّص ${l.it.name}`}><Minus size={16} /></button>
                      <span className="num">{l.qty}</span>
                      <button onClick={() => change(l, 1)} aria-label={`زيد ${l.it.name}`}><Plus size={16} /></button>
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <div className="grid g2">
              <Field label="رقم الطاولة" hint="فاضي = من الكاشير"><input className="input" type="number" inputMode="numeric" min="0" max="999" value={table} onChange={(e) => setTable(e.target.value)} /></Field>
              <Field label="ملاحظة على الطلب"><input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field>
            </div>
            <div className="row">
              <button className="btn primary" disabled={busy || !lines.length} onClick={send}>أرسل للمطبخ · <span className="num">{money(total)}</span> {CUR}</button>
              <button className="btn" onClick={onClose}>إلغاء</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
