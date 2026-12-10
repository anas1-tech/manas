import { useMemo, useState } from 'react';
import { PackageX } from 'lucide-react';
import { db } from '../lib/db.js';
import { useStore } from '../lib/store.jsx';
import { Empty, Field, Modal, Seg } from '../components/ui.jsx';

const STATES = [['ok', 'متوفر'], ['out', 'غير متوفر'], ['hidden', 'مخفي'], ['note', 'يُباع مع تعديل']];
const HINT = {
  ok: 'يرجع يظهر وينطلب عادي.',
  out: 'يظهر في المنيو «غير متوفر» والزبون ما يقدر يطلبه، وتكتب له السبب لو تبي.',
  hidden: 'يختفي من المنيو كأنه مو موجود.',
  note: 'يظهر وينطلب، وتطلع الملاحظة أو التعديل للزبون وللمطبخ (مثل: بدون ثلج، أو بديل).',
};
const REASONS = { out: ['يرجع بعد العصر', 'يرجع بكرة', 'خلصت الكمية'], note: ['التحضير يتأخر 15 دقيقة', 'كمية محدودة', 'بدون ثلج', 'بدون حليب، بديل نباتي', 'بديل متوفر، اسأل الكاشير'] };
const status = (p) => p.stock_status || 'ok';

/** إيقاف الأصناف: حجم كامل (مثل «براد صغير») أو صنف أو حجم معين */
export default function Availability() {
  const { products, reload, toast } = useStore();
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null); // { title, list }

  const items = useMemo(() => products.filter((p) => !p.is_component && p.on_menu && Number(p.sell_price) > 0)
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)), [products]);

  const sizes = useMemo(() => {
    const m = new Map();
    for (const p of items) if (p.size) m.set(p.size, [...(m.get(p.size) || []), p]);
    return [...m];
  }, [items]);

  const cats = useMemo(() => {
    const c = new Map();
    for (const p of items) {
      const k = p.category || 'بدون تصنيف';
      if (!c.has(k)) c.set(k, new Map());
      const g = c.get(k);
      g.set(p.name, [...(g.get(p.name) || []), p]);
    }
    return [...c];
  }, [items]);

  const save = async (list, st, note) => {
    setBusy(true);
    try {
      await db.setStock(list.map((p) => p.id), st, note);
      toast('انحفظ');
    } catch (e) {
      toast(`ما انحفظ: ${e.message}`, 'err');
    }
    await reload();
    setBusy(false);
    setEdit(null);
  };

  if (!items.length) return <Empty title="ما فيه أصناف في المنيو">أضف أصناف للمنيو وتظهر هنا.</Empty>;
  const off = items.filter((p) => status(p) !== 'ok').length;
  const summary = (list) => {
    const s = [...new Set(list.map(status))];
    return s.length === 1 ? s[0] : 'mixed';
  };
  const label = (st) => ({ out: 'غير متوفر', hidden: 'مخفي', note: 'تعديل' })[st];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>إيقاف الأصناف</h1>
          <p>لما يخلص شي: وقّفه أو اخفه، أو خله ينباع مع ملاحظة للزبون.</p>
        </div>
        {off > 0 && <span className="chip bad"><PackageX /> فيه <span className="num">{off}</span> مو متوفر</span>}
      </div>

      {sizes.length > 0 && (
        <section className="panel">
          <h2 style={{ marginBottom: 4 }}>حجم كامل</h2>
          <p className="muted small" style={{ marginTop: 0 }}>مثلاً خلص البراد الصغير: غيّر حالته مرة وحدة لكل الأنواع.</p>
          <div className="chips">
            {sizes.map(([size, list]) => {
              const st = summary(list);
              return (
                <button key={size} className="stock-chip" data-s={st} disabled={busy} onClick={() => setEdit({ title: `كل «${size}»`, list })}>
                  <span>{size}</span><small>{st === 'mixed' ? `${list.filter((p) => status(p) !== 'ok').length} من ${list.length}` : label(st)}</small>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {cats.map(([cat, names]) => (
        <section className="list-group" key={cat}>
          <h3>{cat}</h3>
          <div className="list">
            {[...names].map(([name, list]) => (
              <div className="item" key={name} style={{ cursor: 'default' }}>
                <span className="item-title">{name}</span>
                <span className="item-sub chips" style={{ marginTop: 4 }}>
                  {list.map((p) => (
                    <button key={p.id} className="stock-chip" data-s={status(p)} disabled={busy} title={p.stock_note || undefined}
                      onClick={() => setEdit({ title: `${name} ${p.size || ''}`.trim(), list: [p] })}>
                      <span>{p.size || 'متوفر'}</span>{status(p) !== 'ok' && <small>{label(status(p))}</small>}
                    </button>
                  ))}
                </span>
                {list.length > 1 && (
                  <span className="item-end"><button className="btn sm" disabled={busy} onClick={() => setEdit({ title: `${name} (كل الأحجام)`, list })}>كل الأحجام</button></span>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}

      {edit && <StockDialog key={edit.title} {...edit} busy={busy} onClose={() => setEdit(null)} onSave={save} />}
    </>
  );
}

function StockDialog({ title, list, busy, onClose, onSave }) {
  const same = list.every((p) => status(p) === status(list[0]));
  const [st, setSt] = useState(same ? status(list[0]) : 'out');
  const [note, setNote] = useState(same ? list[0].stock_note || '' : '');
  return (
    <Modal onClose={onClose}>
      <div className="grid">
        <h2>{title}</h2>
        {list.length > 1 && <p className="muted small" style={{ margin: 0 }}>{list.length} أصناف</p>}
        <Field label="الحالة" group><Seg value={st} onChange={setSt} label="الحالة" options={STATES} /></Field>
        <p className="muted small" style={{ margin: 0 }}>{HINT[st]}</p>
        {(st === 'out' || st === 'note') && (
          <Field label={st === 'note' ? 'التعديل أو الملاحظة للزبون' : 'السبب (اختياري)'}>
            <input className="input" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder={st === 'note' ? 'مثلاً: بدون ثلج' : 'مثلاً: يرجع بعد العصر'} autoFocus />
            <div className="reasons">{REASONS[st].map((r) => <button type="button" key={r} className="filter-chip" onClick={() => setNote(r)}>{r}</button>)}</div>
          </Field>
        )}
        <div className="row">
          <button className="btn primary" disabled={busy || (st === 'note' && !note.trim())} onClick={() => onSave(list, st, note.trim())}>حفظ</button>
          <button className="btn" onClick={onClose}>إلغاء</button>
        </div>
      </div>
    </Modal>
  );
}
