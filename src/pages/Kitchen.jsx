import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, X, Bell, BellOff, Banknote, Undo2, Plus } from 'lucide-react';
import { db } from '../lib/db.js';
import { useStore } from '../lib/store.jsx';
import { Seg, Empty, useConfirm } from '../components/ui.jsx';
import { money, CUR } from '../lib/format.js';
import { cupText, placeText } from '../lib/cupOptions.js';
import StaffOrder from '../components/StaffOrder.jsx';

const minutes = (o) => Math.max(0, Math.round((Date.now() - new Date(o.created_at)) / 60000));

/** شاشة المطبخ (وش أحضّر) والكاشير (مين ما دفع) */
export default function Kitchen() {
  const { toast, reload, role } = useStore();
  const canPay = role !== 'kitchen';
  const [orders, setOrders] = useState(null);
  const [err, setErr] = useState('');
  const [tabState, setTab] = useState('kitchen');
  const tab = canPay ? tabState : 'kitchen';
  const [sound, setSound] = useState(false);
  const [adding, setAdding] = useState(false);
  const canAdd = role === 'admin' || role === 'cashier';
  const audio = useRef(null);
  const seen = useRef(null);
  const [confirm, confirmUi] = useConfirm();

  const load = useCallback(() => db.listOrders()
    .then((list) => { setOrders(list); setErr(''); })
    .catch((e) => setErr(e.message)), []);

  useEffect(() => {
    load();
    const off = db.subscribeOrders(load);
    const t = setInterval(load, 15_000); // احتياط لو انقطع التحديث المباشر
    return () => { off(); clearInterval(t); };
  }, [load]);

  // جرس لما يوصل طلب جديد
  useEffect(() => {
    if (!orders) return;
    const fresh = seen.current && orders.some((o) => !seen.current.has(o.id));
    seen.current = new Set(orders.map((o) => o.id));
    if (fresh && sound && audio.current) beep(audio.current);
  }, [orders, sound]);

  const toggleSound = () => {
    if (!sound) {
      audio.current ||= new AudioContext();
      audio.current.resume();
      beep(audio.current);
    }
    setSound(!sound);
  };

  const act = async (fn, ok) => {
    try {
      await fn();
      if (ok) toast(ok);
    } catch (e) {
      toast(`ما انحفظ: ${e.message}`, 'err');
    }
    await load();
  };

  const active = (orders || []).filter((o) => o.status !== 'cancelled');
  const cooking = active.filter((o) => o.status === 'new');
  const unpaid = active.filter((o) => !o.paid_at);
  const list = tab === 'kitchen' ? cooking : unpaid;

  const cancel = async (o) => {
    if (await confirm(`تلغي طلب ${placeText(o.table_num)}؟`, 'ألغِ الطلب')) act(() => db.setOrderStatus(o.id, 'cancelled'), 'انلغى الطلب');
  };
  const pay = async (o) => {
    if (!(await confirm(`استلمت ${money(Number(o.total))} ${CUR} من ${placeText(o.table_num)}؟`, 'استلمت المبلغ'))) return;
    await act(() => db.payOrder(o.id), 'انسجل الدفع في المبيعات');
    reload();
  };

  return (
    <>
      <div className="page-head">
        <div><h1>{tab === 'kitchen' ? 'المطبخ' : 'الكاشير'}</h1><p>{tab === 'kitchen' ? 'الطلبات توصل هنا برقم الطاولة.' : 'بعد استلام المبلغ ينسجل الطلب في المبيعات.'}</p></div>
        <div className="row">
          {canPay && <Seg value={tab} onChange={setTab} label="الشاشة" options={[['kitchen', `المطبخ (${cooking.length})`], ['cashier', `الكاشير (${unpaid.length})`]]} />}
          {canAdd && <button className="btn primary" onClick={() => setAdding(true)}><Plus /> طلب جديد</button>}
          <button className="btn" aria-pressed={sound} onClick={toggleSound}>{sound ? <Bell /> : <BellOff />} {sound ? 'الجرس شغال' : 'شغّل الجرس'}</button>
        </div>
      </div>

      {err && <p className="banner" role="alert">ما قدرنا نجيب الطلبات: {err}</p>}
      {!orders ? !err && <p className="muted">جاري التحميل…</p> : !list.length ? (
        <Empty title={tab === 'kitchen' ? 'ما فيه طلبات للتحضير' : 'كل الطلبات مدفوعة'}>الطلبات الجديدة تطلع هنا من نفسها.</Empty>
      ) : (
        <div className="tickets">
          {list.map((o) => (
            <article className={`ticket${tab === 'kitchen' && minutes(o) >= 10 ? ' late' : ''}`} key={o.id}>
              <header>
                <div className="ticket-table">{o.table_num === 0 ? <><span>من</span><b>الكاشير</b></> : <><span>طاولة</span><b className="num">{o.table_num}</b></>}</div>
                <div className="ticket-meta">
                  <span>طلب <span className="num">{o.ticket ?? o.num}</span></span>
                  <span>قبل <span className="num">{minutes(o)}</span> د</span>
                  {o.paid_at ? <span className="chip good">مدفوع</span> : tab === 'cashier' && <span className="chip">{o.status === 'ready' ? 'جاهز' : 'يتحضّر'}</span>}
                </div>
              </header>
              <ul>
                {o.items.map((l, i) => <li key={i}><b className="num">{l.qty}×</b><span>{l.name} {l.size && <span className="size-tag">{l.size}</span>}{cupText(l) && <small className="cup-opts">{cupText(l)}</small>}{l.stock && <small className="cup-opts">⚠ {l.stock}</small>}</span></li>)}
              </ul>
              {o.note && <p className="ticket-note">{o.note}</p>}
              {tab === 'cashier' && <div className="receipt-total final"><span>المطلوب</span><b><span className="num">{money(Number(o.total))}</span> {CUR}</b></div>}
              <footer>
                {tab === 'kitchen'
                  ? <button className="btn primary" onClick={() => act(() => db.setOrderStatus(o.id, 'ready'), `${placeText(o.table_num)} جاهز`)}><Check /> جاهز</button>
                  : <button className="btn primary" onClick={() => pay(o)}><Banknote /> تم الدفع</button>}
                {!o.paid_at && <button className="btn ghost danger" onClick={() => cancel(o)}><X /> إلغاء</button>}
              </footer>
            </article>
          ))}
        </div>
      )}

      {tab === 'kitchen' && active.some((o) => o.status === 'ready') && (
        <section style={{ marginTop: 24 }}>
          <h3 style={{ marginBottom: 8 }}>جهزت مؤخراً</h3>
          <div className="chips">
            {active.filter((o) => o.status === 'ready').slice(-8).reverse().map((o) => (
              <button key={o.id} className="filter-chip" onClick={() => act(() => db.setOrderStatus(o.id, 'new'))} title="رجّعه للتحضير">
                <Undo2 size={13} /> {placeText(o.table_num)} · طلب <span className="num">{o.ticket ?? o.num}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {adding && <StaffOrder toast={toast} onClose={() => setAdding(false)} onDone={(r) => { setAdding(false); toast(`انسجل الطلب رقم ${r.num}`); load(); }} />}
      {confirmUi}
    </>
  );
}

function beep(ctx) {
  for (const [i, f] of [880, 1175].entries()) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const t = ctx.currentTime + i * 0.18;
    o.frequency.value = f;
    g.gain.setValueAtTime(0.3, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.36);
  }
}
