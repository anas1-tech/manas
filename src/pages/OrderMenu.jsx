import { useEffect, useRef, useState } from 'react';
import { CircleCheck, Minus, Plus, Banknote, ShoppingBag } from 'lucide-react';
import { db } from '../lib/db.js';
import Wordmark from '../components/Wordmark.jsx';
import { AllergenWarning, AllergyAlert, NutritionNote } from '../components/Nutrition.jsx';
import { money, CUR } from '../lib/format.js';
import { Modal, Field, Seg } from '../components/ui.jsx';
import { SUGAR, HERBS, cupText } from '../lib/cupOptions.js';

const price = (v) => (Number.isInteger(Number(v)) ? String(Number(v)) : money(Number(v)));

/**
 * منيو الجوال. مع باركود الطاولة (token) الزبون يطلب ويدفع عند الكاشير،
 * وبدونه (من يفتح رابط المنيو بجواله) يتصفح الأسعار بس.
 */
export default function OrderMenu({ token }) {
  const [data, setData] = useState(null);
  const [table, setTable] = useState(null);
  const [err, setErr] = useState('');
  const [cart, setCart] = useState([]); // [{id, sugar, herb, note, qty}]
  const [cup, setCup] = useState(null); // الكوب اللي يختار له الزبون
  const [open, setOpen] = useState(false); // سلة الطلب
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [active, setActive] = useState('');
  const tabs = useRef(null);
  const saved = `order:${token}`;
  const sendLock = useRef(false);
  // شاشة «وصل طلبك» تنمسح بعد 3 ساعات (ما تبقى لليوم الثاني)
  const [done, setDone] = useState(() => { try { const r = token && JSON.parse(sessionStorage.getItem(saved)); return r && Date.now() - (r.at || 0) < 3 * 36e5 ? r : null; } catch { return null; } });

  const load = () => Promise.all([db.loadMenu(), token ? db.tableInfo(token) : null])
    .then(([m, t]) => { setData(m); setTable(t); setErr(''); })
    .catch(() => setErr('ما قدرنا نحمّل المنيو. تأكد من الإنترنت وحدّث الصفحة.'));
  useEffect(() => {
    document.title = token ? 'اطلب' : 'المنيو';
    load();
    const t = setInterval(load, 60_000); // عشان «نفد» يتحدث
    return () => clearInterval(t);
  }, [token]);

  // القسم اللي على الشاشة يتلوّن في الشريط
  useEffect(() => {
    if (!data) return undefined;
    const secs = [...document.querySelectorAll('[data-cat]')];
    const io = new IntersectionObserver((es) => {
      const hit = es.find((e) => e.isIntersecting);
      if (hit) setActive(hit.target.dataset.cat);
    }, { rootMargin: '-150px 0px -65% 0px' });
    secs.forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, [data]);
  useEffect(() => {
    tabs.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [active]);

  // Escape يقفل نافذة السلة أو اختيار الكوب
  useEffect(() => {
    if (!open && !cup) return undefined;
    const h = (e) => { if (e.key === 'Escape') { setCup(null); setOpen(false); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, cup]);

  if (!data) return <div className="order-page" aria-busy={!err}>{err && <p role="alert">{err}</p>}</div>;

  const paused = data.shop.order_enabled === false;
  const min = Number(data.shop.order_min) || 0;
  const label = data.shop.order_min_label || 'جلسة مباراة';
  const canOrder = table != null && !paused;
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const lines = cart.filter((l) => byId.has(l.id) && byId.get(l.id).stock_status !== 'out').map((l) => ({ ...l, it: byId.get(l.id) }));
  const total = lines.reduce((a, l) => a + Number(l.it.shelf_price) * l.qty, 0);
  const count = lines.reduce((a, l) => a + l.qty, 0);
  const dropped = cart.length - lines.length; // أصناف في السلة صارت غير متوفرة

  // الأكواب المتطابقة تنجمع في سطر واحد
  const keyOf = (l) => JSON.stringify([l.id, l.sugar || '', l.herb || '', l.note || '']);
  const change = (item, d) => setCart((c) => {
    const found = c.find((l) => keyOf(l) === keyOf(item));
    if (!found) return d > 0 ? [...c, { ...item, qty: d }] : c;
    return c.map((l) => (l === found ? { ...l, qty: Math.min(20, l.qty + d) } : l)).filter((l) => l.qty > 0);
  });
  const qtyOf = (id) => lines.reduce((a, l) => a + (l.id === id ? l.qty : 0), 0);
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
  const goTo = (cat) => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(`cat-${[...cats.keys()].indexOf(cat)}`)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  };

  const send = async () => {
    if (sendLock.current) return; // ضغطتين متتاليتين = طلب واحد
    sendLock.current = true;
    setSending(true);
    setErr('');
    try {
      const res = await db.placeOrder(token, lines.map(({ it, ...l }) => l), note.trim());
      sessionStorage.setItem(saved, JSON.stringify({ ...res, at: Date.now() }));
      setDone(res);
      setCart([]);
      setNote('');
      setOpen(false);
      window.scrollTo(0, 0);
    } catch (e) {
      setErr(e.message || 'ما انرسل الطلب، حاول مرة ثانية.');
      load();
    }
    sendLock.current = false;
    setSending(false);
  };

  return (
    <div className="order-page">
      <div className="order-top">
        <header className="order-head">
          <h1><Wordmark title={data.shop.shop_name || 'مأنس'} /></h1>
          {canOrder && <span className="table-badge">{table === 0 ? <b>اطلب من الكاشير</b> : <>طاولة <b className="num">{table}</b></>}</span>}
        </header>
        {!done && cats.size > 1 && (
          <nav className="cat-tabs" ref={tabs} aria-label="أقسام المنيو">
            {[...cats.keys()].map((c) => <button key={c} aria-current={active === c} onClick={() => goTo(c)}>{c}</button>)}
          </nav>
        )}
      </div>

      {done ? (
        <section className="order-done" role="status">
          <CircleCheck aria-hidden="true" />
          <h2>وصل طلبك للمطبخ</h2>
          <p className="order-no"><span>رقم طلبك</span><b className="num">{done.num}</b></p>
          <p>{done.table_num !== 0 ? <>طاولة <b className="num">{done.table_num}</b></> : 'استلم طلبك من الكاشير لما ينادى رقمك'}</p>
          <div className="pay-note"><Banknote aria-hidden="true" /><span>الدفع على الكاشير<b><span className="num">{money(Number(done.total))}</span> {CUR}</b></span></div>
          <button className="btn" onClick={() => { sessionStorage.removeItem(saved); setDone(null); }}>اطلب شي ثاني</button>
        </section>
      ) : (
        <>
          {dropped > 0 && <p className="banner" role="alert">صنف في سلتك صار غير متوفر وانشال من الطلب.</p>}
          {paused && <p className="banner" role="status">الطلب من الجوال متوقف حالياً. تقدر تشوف المنيو وتطلب من الكاشير.</p>}
          {token && !paused && table == null && <p className="banner" role="alert">بطاقة الطاولة هذي ما تشتغل (قديمة أو ملغية). اسأل الكاشير، وتقدر تشوف المنيو.</p>}
          {canOrder && min > 0 && <p className="min-note" role="note">الحد الأدنى للطلب (<b className="num">{price(min)}</b> {CUR}). في حال عدم الوصول للحد سيتم إضافة {label} لتكملة السعر.</p>}
          {data.items.some((i) => i.allergens?.length) && <AllergyAlert />}
          {[...cats].map(([cat, names], ci) => (
            <section key={cat} id={`cat-${ci}`} data-cat={cat} className="order-cat">
              <h2>{cat}</h2>
              {[...names].map(([name, sizes]) => {
                const pic = sizes.find((s) => s.image_url);
                const desc = sizes.find((s) => s.description)?.description;
                const noted = sizes.filter((s) => s.stock_note && s.stock_status !== 'ok');
                const notes = [...new Set(noted.map((s) => (sizes.length > 1 && s.size ? `${s.size}: ${s.stock_note}` : s.stock_note)))];
                const outNotes = new Set(noted.filter((s) => s.stock_status === 'out').map((s) => (sizes.length > 1 && s.size ? `${s.size}: ${s.stock_note}` : s.stock_note)));
                return (
                  <article className="order-item" key={name}>
                    <div className="order-item-head">
                      <div>
                        <h3>{name}</h3>
                        {desc && <p>{desc}</p>}
                        <AllergenWarning keys={[...new Set(sizes.flatMap((s) => s.allergens || []))]} />
                        {notes.map((n) => <small className={`stock-note${outNotes.has(n) ? ' out' : ''}`} key={n}>{n}</small>)}
                      </div>
                      {pic && <img src={pic.image_url} alt="" loading="lazy" />}
                    </div>
                    <div className="pills">
                      {sizes.map((s) => {
                        const out = s.stock_status === 'out';
                        const body = (
                          <>
                            <span className="pill-size">{s.size || 'السعر'}</span>
                            <b className="num">{price(s.shelf_price)}</b>
                            {out ? <span className="pill-out">غير متوفر</span> : s.calories != null && <span className="pill-cal"><span className="num">{Number(s.calories)}</span> سعرة</span>}
                            {qtyOf(s.id) > 0 && <span className="pill-badge num">{qtyOf(s.id)}</span>}
                          </>
                        );
                        return canOrder && !out
                          ? <button key={s.id} className="pill" onClick={() => add(s)} aria-label={`أضف ${name} ${s.size || ''} بـ ${price(s.shelf_price)}`}>{body}</button>
                          : <div key={s.id} className={`pill static${out ? ' out' : ''}`}>{body}</div>;
                      })}
                    </div>
                  </article>
                );
              })}
            </section>
          ))}
          <NutritionNote items={data.items} noAlert />
          <footer className="order-foot">
            {data.shop.menu_note && <p>{data.shop.menu_note}</p>}
            <p>الأسعار بالريال{data.shop.vat_registered ? ' وشاملة الضريبة' : ''}.{!canOrder && ' للطلب تواصل مع الكاشير.'}</p>
          </footer>

          {count > 0 && canOrder && (
            <div className="cartbar">
              <button onClick={() => setOpen(true)}>
                <span className="cartbar-count"><ShoppingBag aria-hidden="true" /><b className="num">{count}</b></span>
                <span>راجع طلبك</span>
                <b className="num">{money(total)} {CUR}</b>
              </button>
            </div>
          )}
        </>
      )}

      {open && !done && (
        <>
          <div className="sheet-back" onClick={() => setOpen(false)} />
          <div className="order-sheet" role="dialog" aria-modal="true" aria-label="طلبك">
            <h2>طلبك{table !== 0 && <> · طاولة <span className="num">{table}</span></>}</h2>
            <ul className="cart-lines">
              {lines.map((l) => (
                <li key={keyOf(l)}>
                  <span>
                    {l.it.name} {l.it.size}
                    {cupText(l) && <small className="cup-opts">{cupText(l)}</small>}
                    {l.it.stock_status === 'note' && l.it.stock_note && <small className="cup-opts">{l.it.stock_note}</small>}
                    <small className="muted num">{money(Number(l.it.shelf_price) * l.qty)}</small>
                  </span>
                  <span className="counter">
                    <button onClick={() => change(l, -1)} aria-label={`نقّص ${l.it.name} ${cupText(l)}`}><Minus size={16} /></button>
                    <span className="num">{l.qty}</span>
                    <button onClick={() => change(l, 1)} aria-label={`زيد ${l.it.name} ${cupText(l)}`}><Plus size={16} /></button>
                  </span>
                </li>
              ))}
              {total < min && (
                <li className="min-fill"><span>{label}<small className="muted">لتكملة الحد الأدنى ({price(min)} {CUR})</small></span><b className="num">{money(min - total)}</b></li>
              )}
            </ul>
            <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة على الطلب كله (اختياري)" aria-label="ملاحظة على الطلب كله" />
            {err && <p role="alert" style={{ color: 'var(--bad)', margin: 0 }}>{err}</p>}
            <button className="btn primary big" disabled={sending || !count} onClick={send}>
              {sending ? 'جاري الإرسال…' : <>أرسل الطلب · <span className="num">{money(Math.max(total, min))}</span> {CUR}</>}
            </button>
            <small className="muted" style={{ textAlign: 'center' }}>الدفع على الكاشير</small>
          </div>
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
