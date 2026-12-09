import { useEffect, useState } from 'react';
import { CircleCheck, Minus, Plus, Banknote, X } from 'lucide-react';
import { db } from '../lib/db.js';
import Wordmark from '../components/Wordmark.jsx';
import { AllergenWarning, NutritionNote } from '../components/Nutrition.jsx';
import { money, CUR } from '../lib/format.js';
import { Modal, Field, Seg } from '../components/ui.jsx';
import { SUGAR, HERBS, cupText } from '../lib/cupOptions.js';

/** منيو الطاولة: يفتح من الباركود، الزبون يطلب ويدفع عند الكاشير */
export default function OrderMenu({ token }) {
  const [data, setData] = useState(null);
  const [table, setTable] = useState(undefined);
  const [err, setErr] = useState('');
  const [cart, setCart] = useState([]); // [{id, sugar, herb, note, qty}]
  const [cup, setCup] = useState(null); // الكوب اللي يختار له الزبون
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const saved = `order:${token}`;
  const [done, setDone] = useState(() => { try { return JSON.parse(sessionStorage.getItem(saved)); } catch { return null; } });

  const load = () => Promise.all([db.loadMenu(), db.tableInfo(token)])
    .then(([m, t]) => { setData(m); setTable(t); })
    .catch(() => setErr('ما قدرنا نحمّل المنيو. تأكد من الإنترنت وحدّث الصفحة.'));
  useEffect(() => {
    document.title = 'اطلب من طاولتك';
    load();
  }, [token]);

  if (!data) return <div className="order-page" aria-busy={!err}>{err && <p role="alert">{err}</p>}</div>;

  const byId = new Map(data.items.map((i) => [i.id, i]));
  const lines = cart.filter((l) => byId.has(l.id)).map((l) => ({ ...l, it: byId.get(l.id) }));
  const total = lines.reduce((a, l) => a + Number(l.it.shelf_price) * l.qty, 0);
  const count = lines.reduce((a, l) => a + l.qty, 0);
  // الأكواب المتطابقة تنجمع في سطر واحد
  const keyOf = (l) => JSON.stringify([l.id, l.sugar || '', l.herb || '', l.note || '']);
  const change = (item, d) => setCart((c) => {
    const found = c.find((l) => keyOf(l) === keyOf(item));
    if (!found) return d > 0 ? [...c, { ...item, qty: d }] : c;
    return c.map((l) => (l === found ? { ...l, qty: Math.min(20, l.qty + d) } : l)).filter((l) => l.qty > 0);
  });
  const qtyOf = (id) => cart.reduce((a, l) => a + (l.id === id ? l.qty : 0), 0);
  const add = (s) => {
    if (!s.ask_sugar && !s.ask_herbs) return change({ id: s.id }, 1);
    setCup({ id: s.id, sugar: s.ask_sugar ? 'مضبوط' : '', herb: s.ask_herbs ? 'بدون' : '', note: '' });
  };

  const cats = new Map();
  for (const it of [...data.items].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))) {
    const c = it.category || 'المشروبات';
    if (!cats.has(c)) cats.set(c, new Map());
    const g = cats.get(c);
    if (!g.has(it.name)) g.set(it.name, []);
    g.get(it.name).push(it);
  }

  const send = async () => {
    setSending(true);
    setErr('');
    try {
      const res = await db.placeOrder(token, lines.map(({ it, ...l }) => l), note.trim());
      sessionStorage.setItem(saved, JSON.stringify(res));
      setDone(res);
      setCart([]);
      setNote('');
      window.scrollTo(0, 0);
    } catch (e) {
      setErr(e.message || 'ما انرسل الطلب، حاول مرة ثانية.');
      load();
    }
    setSending(false);
  };
  const again = () => { sessionStorage.removeItem(saved); setDone(null); };

  return (
    <div className="order-page">
      <header className="order-head">
        <h1><Wordmark title={data.shop.shop_name || 'مأنس'} /></h1>
        {table != null && <span className="table-badge">طاولة <b className="num">{table}</b></span>}
      </header>

      {done ? (
        <section className="order-done" role="status">
          <CircleCheck aria-hidden="true" />
          <h2>وصل طلبك للمطبخ</h2>
          <p>طلب رقم <b className="num">{done.num}</b> · طاولة <b className="num">{done.table_num}</b></p>
          <div className="pay-note"><Banknote aria-hidden="true" /><span>الدفع على الكاشير<b><span className="num">{money(Number(done.total))}</span> {CUR}</b></span></div>
          <button className="btn" onClick={again}>اطلب شي ثاني</button>
        </section>
      ) : (
        <>
          {table == null && <p className="banner" role="alert">رمز الطاولة غير صالح. تقدر تشوف المنيو وتطلب من الكاشير.</p>}
          {[...cats].map(([cat, names]) => (
            <section key={cat} className="order-cat">
              <h2>{cat}</h2>
              {[...names].map(([name, sizes]) => {
                const first = sizes.find((s) => s.image_url) || sizes[0];
                return (
                  <article className="order-item" key={name}>
                    <div className="order-item-head">
                      {first.image_url && <img src={first.image_url} alt="" loading="lazy" />}
                      <div>
                        <h3>{name}</h3>
                        {sizes[0].description && <p className="muted small">{sizes[0].description}</p>}
                        <AllergenWarning keys={[...new Set(sizes.flatMap((s) => s.allergens || []))]} />
                      </div>
                    </div>
                    {sizes.map((s) => (
                      <div className="order-size" key={s.id}>
                        <span className="order-size-name">
                          {s.size || 'السعر'}
                          {s.calories != null && <small><span className="num">{Number(s.calories)}</span> سعرة</small>}
                        </span>
                        <b><span className="num">{money(Number(s.shelf_price))}</span> <span className="muted small">{CUR}</span></b>
                        {table != null && (s.ask_sugar || s.ask_herbs || !qtyOf(s.id) ? (
                          <button className="btn sm" onClick={() => add(s)} aria-label={`أضف ${name} ${s.size || ''}`}>
                            <Plus /> أضف{qtyOf(s.id) > 0 && <span className="num">({qtyOf(s.id)})</span>}
                          </button>
                        ) : (
                          <span className="counter">
                            <button onClick={() => change({ id: s.id }, -1)} aria-label={`نقّص ${name} ${s.size || ''}`}><Minus size={16} /></button>
                            <span className="num">{qtyOf(s.id)}</span>
                            <button onClick={() => change({ id: s.id }, 1)} aria-label={`زيد ${name} ${s.size || ''}`}><Plus size={16} /></button>
                          </span>
                        ))}
                      </div>
                    ))}
                  </article>
                );
              })}
            </section>
          ))}
          <NutritionNote items={data.items} />

          {count > 0 && (
            <div className="cart-bar">
              <ul>
                {lines.map((l) => (
                  <li key={keyOf(l)}>
                    <span><span className="num">{l.qty}</span>× {l.it.name} {l.it.size}{cupText(l) && <small className="cup-opts">{cupText(l)}</small>}</span>
                    <span className="num">{money(Number(l.it.shelf_price) * l.qty)}</span>
                    <button className="btn icon ghost" onClick={() => change(l, -1)} aria-label={`شيل واحد من ${l.it.name} ${cupText(l)}`}><X size={15} /></button>
                  </li>
                ))}
              </ul>
              <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة على الطلب كله (اختياري)" aria-label="ملاحظة على الطلب كله" />
              {err && <p role="alert" style={{ color: 'var(--bad)', margin: 0 }}>{err}</p>}
              <button className="btn primary" disabled={sending} onClick={send}>
                {sending ? 'جاري الإرسال…' : <>أرسل الطلب · <span className="num">{money(total)}</span> {CUR}</>}
              </button>
              <small className="muted">الدفع على الكاشير</small>
            </div>
          )}
        </>
      )}

      {cup && byId.has(cup.id) && (
        <Modal onClose={() => setCup(null)}>
          <div className="grid">
            <h2>{byId.get(cup.id).name} {byId.get(cup.id).size}</h2>
            {byId.get(cup.id).ask_sugar && <Field label="السكر" group><Seg value={cup.sugar} onChange={(sugar) => setCup({ ...cup, sugar })} label="السكر" options={SUGAR.map((v) => [v, v])} /></Field>}
            {byId.get(cup.id).ask_herbs && <Field label="حبق أو نعناع" group><Seg value={cup.herb} onChange={(herb) => setCup({ ...cup, herb })} label="حبق أو نعناع" options={HERBS.map((v) => [v, v])} /></Field>}
            <Field label="ملاحظات على الكوب"><input className="input" value={cup.note} maxLength={100} onChange={(e) => setCup({ ...cup, note: e.target.value })} placeholder="مثلاً: حار مرة" /></Field>
            <div className="row">
              <button className="btn primary" onClick={() => { change({ ...cup, note: cup.note.trim() }, 1); setCup(null); }}>أضف للطلب</button>
              <button className="btn" onClick={() => setCup(null)}>إلغاء</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
