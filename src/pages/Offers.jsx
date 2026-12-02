import { useState } from 'react';
import { Plus, Trash2, Undo2, CircleCheck, TriangleAlert, OctagonAlert } from 'lucide-react';
import { useStore } from '../lib/store.jsx';
import { usePricing } from '../lib/usePricing.js';
import { OFFER_TYPES, offerAnalysis, offerActual, offerPhase, addDays, todayISO, ceilHalf } from '../lib/pricing.js';
import { money, num, pct, CUR } from '../lib/format.js';
import { Field, NumInput, Sheet, Select, Seg, Switch, Empty, useConfirm } from '../components/ui.jsx';
import Alerts from '../components/Alerts.jsx';

const TYPE_LABEL = Object.fromEntries(OFFER_TYPES);
const VERDICT = {
  safe: ['good', 'آمن', CircleCheck],
  needsVolume: ['warn', 'يربح بشرط الكمية', TriangleAlert],
  lossEach: ['bad', 'يخسّر على كل حبة', OctagonAlert],
  empty: ['', 'ناقص بيانات', null],
};
const PHASE = { upcoming: 'قادم', active: 'شغّال', ended: 'منتهي', nodates: 'بدون تاريخ' };

const blank = () => ({
  id: crypto.randomUUID(), name: '', type: 'pct', value: 10, value_kind: 'pct',
  items: [{ id: '', units: '', base: '', waste: '', qty: 1 }], units: '', base: '',
  date_from: todayISO(), date_to: addDays(todayISO(), 6), expense: '', max_units: '', near_expiry: false, restored: false, notes: '',
});

const clean = (o) => ({
  ...o,
  name: o.name.trim(),
  value: Number(o.value) || 0,
  units: Number(o.units) || 0,
  base: Number(o.base) || 0,
  expense: Number(o.expense) || 0,
  max_units: o.max_units === '' || o.max_units == null ? null : Number(o.max_units),
  date_from: o.date_from || null,
  date_to: o.date_to || null,
  items: (o.items || []).filter((it) => it.id).map((it) => ({ id: it.id, qty: Number(it.qty) || 1, units: Number(it.units) || 0, base: Number(it.base) || 0, waste: Number(it.waste) || 0 })),
});

export default function Offers() {
  const { promos, saveRows, deleteRow } = useStore();
  const { ctx, offers, alerts } = usePricing();
  const [edit, setEdit] = useState(null);
  const [confirm, confirmUi] = useConfirm();

  const ranked = [...offers].sort((a, z) => z.an.delta - a.an.delta);
  const started = offers.map(({ o, an }) => ({ o, an, act: offerActual(o, ctx, an) })).filter((x) => x.act);

  return (
    <>
      <div className="page-head">
        <div><h1>العروض الترويجية</h1><p>اعرف قبل ما تطلق العرض: يربحك أو يخسّرك، وكم لازم تبيع.</p></div>
        <button className="btn primary" onClick={() => setEdit(blank())}><Plus /> عرض جديد</button>
      </div>

      <Alerts items={alerts.filter((a) => a.to === '/offers')} title="تنبيهات العروض" max={5} />

      {!promos.length ? (
        <Empty title="ما فيه عروض" action={<button className="btn primary" onClick={() => setEdit(blank())}><Plus /> سوّ أول عرض</button>}>
          خصم نسبة، اشترِ 1 وخذ 1، باقة، كوبون… جرّبه هنا بالأرقام قبل ما تعلنه.
        </Empty>
      ) : (
        <section className="panel">
          <div className="panel-head"><h2>ترتيب العروض حسب الربحية</h2></div>
          <div className="table-wrap">
            <table className="table wide">
              <thead>
                <tr><th>#</th><th>العرض</th><th>النوع</th><th>المدة</th><th className="n">الخصم</th><th>الحكم</th><th className="n" title="ربح العرض ناقص ربح نفس المدة بدون عرض">الفرق عن بدون عرض</th><th /></tr>
              </thead>
              <tbody>
                {ranked.map(({ o, an }, i) => {
                  const [cls, label] = VERDICT[an.status];
                  return (
                    <tr key={o.id} className="clickable" onClick={() => setEdit(toDraft(o))}>
                      <td className="num">{i + 1}</td>
                      <td><b>{o.name || 'بدون اسم'}</b></td>
                      <td>{TYPE_LABEL[o.type]}</td>
                      <td><span className={`chip ${an.phase === 'active' ? 'good' : ''}`}>{PHASE[an.phase]}</span> {an.phase === 'active' && <span className="muted small">باقي <span className="num">{an.left}</span> يوم</span>}</td>
                      <td className="n num">{pct(an.discount)}</td>
                      <td><span className={`chip ${cls}`}>{label}</span></td>
                      <td className="n num" style={{ color: an.status === 'empty' ? undefined : an.delta < 0 ? 'var(--bad)' : 'var(--good)' }}>{an.status === 'empty' ? '—' : `${an.delta > 0 ? '+' : ''}${money(an.delta)}`}</td>
                      <td className="n" onClick={(e) => e.stopPropagation()}>
                        {an.phase === 'ended' && (
                          <button className={`btn sm ${o.restored ? 'ghost' : ''}`} onClick={() => saveRows('promos', [{ ...o, restored: !o.restored }])}>
                            {o.restored ? <><Undo2 /> تم الرجوع</> : 'رجّعت السعر؟'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {started.length > 0 && (
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="panel-head"><h2>بعد العرض: المتوقع والفعلي</h2></div>
          <p className="muted small" style={{ marginTop: 0 }}>الفعلي من المبيعات المسجلة في صفحة المبيعات للمنتجات اللي في العرض، مقابل نفس المدة قبل العرض.</p>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
            {started.map(({ o, an, act }) => <Report key={o.id} o={o} an={an} act={act} onOpen={() => setEdit(toDraft(o))} />)}
          </div>
        </section>
      )}

      {edit && (
        <Editor
          draft={edit} setDraft={setEdit} ctx={ctx} exists={promos.some((p) => p.id === edit.id)}
          onClose={() => setEdit(null)}
          onSave={() => { saveRows('promos', [clean(edit)], 'انحفظ العرض'); setEdit(null); }}
          onDelete={async () => { if (await confirm(`تحذف عرض «${edit.name}»؟`)) { deleteRow('promos', edit.id, 'انحذف العرض'); setEdit(null); } }}
        />
      )}
      {confirmUi}
    </>
  );
}

const toDraft = (o) => ({ ...blank(), ...o, items: (o.items?.length ? o.items : blank().items).map((it) => ({ qty: 1, units: '', base: '', waste: '', ...it })), max_units: o.max_units ?? '', expense: o.expense || '', units: o.units || '', base: o.base || '' });

const VERDICT_TEXT = {
  repeat: ['good', 'يستاهل يتكرر: ربحك الفعلي أعلى من نفس المدة بدون عرض.'],
  adjust: ['warn', 'قريب من بدون عرض. قلّل الخصم أو حط سقف للكمية قبل ما تكرره.'],
  stop: ['bad', 'ما يستاهل يتكرر بهالشكل: ربحك أقل من نفس المدة بدون عرض.'],
  nobase: ['', 'ما فيه مبيعات قبل العرض للمقارنة.'],
  nodata: ['', 'ما سجلت مبيعات لمنتجات العرض.'],
};

function Report({ o, an, act, onOpen }) {
  const [cls, text] = VERDICT_TEXT[act.verdict];
  return (
    <div className="stat" style={{ cursor: 'pointer' }} onClick={onOpen}>
      <span>{o.name} · {act.ended ? 'انتهى' : `جاري (يوم ${act.elapsed} من ${act.days})`}</span>
      <table className="table" style={{ marginTop: 8 }}>
        <thead><tr><th /><th className="n">المتوقع</th><th className="n">الفعلي</th></tr></thead>
        <tbody>
          <tr><td>الحبات</td><td className="n num">{num(an.unitsTotal, 0)}</td><td className="n num">{num(act.during.qty, 0)}</td></tr>
          <tr><td>ربح العرض</td><td className="n num">{money(an.withProfit)}</td><td className="n num">{money(act.profit)}</td></tr>
          <tr><td>بدون عرض</td><td className="n num">{money(an.withoutProfit)}</td><td className="n num">{money(act.before.contribution)}</td></tr>
          <tr><td style={{ fontWeight: 700 }}>الفرق</td><td className="n num" style={{ color: an.delta < 0 ? 'var(--bad)' : 'var(--good)' }}>{money(an.delta)}</td><td className="n num" style={{ color: act.delta < 0 ? 'var(--bad)' : 'var(--good)', fontWeight: 700 }}>{money(act.delta)}</td></tr>
        </tbody>
      </table>
      <p className={`chip ${cls}`} style={{ marginTop: 8, whiteSpace: 'normal' }}>{text}</p>
    </div>
  );
}

function Editor({ draft: o, setDraft, ctx, exists, onClose, onSave, onDelete }) {
  const { products } = useStore();
  const sellables = products.filter((p) => !p.is_component && (p.kind || 'product') !== 'addon');
  const label = (p) => `${p.name}${p.size ? ` ${p.size}` : ''}`;
  const set = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }));
  const bundle = o.type === 'bundle';
  const an = offerAnalysis(clean(o), ctx);
  const act = exists ? offerActual(clean(o), ctx, an) : null;
  const ph = offerPhase(clean(o));
  const [cls, verdict, VI] = VERDICT[an.status];
  const setItem = (i, patch) => setDraft((d) => ({ ...d, items: d.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  const used = new Set(o.items.map((it) => it.id));
  const valid = o.name.trim() && an.rows.length > 0;

  return (
    <Sheet
      title={exists ? o.name || 'عرض' : 'عرض جديد'}
      onClose={onClose}
      footer={
        <>
          <button className="btn primary" disabled={!valid} onClick={onSave}>حفظ</button>
          <button className="btn" onClick={onClose}>إلغاء</button>
          <span className="spacer" style={{ flex: 1 }} />
          {exists && <button className="btn ghost danger" onClick={onDelete}><Trash2 /> حذف</button>}
        </>
      }
    >
      <div className="grid">
        <Field label="اسم العرض"><input className="input" value={o.name} onChange={(e) => set('name')(e.target.value)} placeholder="مثال: عرض الجمعة" /></Field>
        <div className="grid g2">
          <Field label="نوع العرض">
            <Select className="select input" value={o.type} onChange={(e) => setDraft((d) => ({ ...d, type: e.target.value, items: [{ id: '', units: '', base: '', waste: '', qty: 1 }] }))}>
              {OFFER_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
          </Field>
          {o.type === 'pct' && <Field label="نسبة الخصم"><NumInput value={o.value} onChange={set('value')} suffix="%" /></Field>}
          {o.type === 'amt' && <Field label="مبلغ الخصم عن الحبة"><NumInput value={o.value} onChange={set('value')} suffix={CUR} /></Field>}
          {bundle && <Field label="سعر الباقة (شامل الضريبة)"><NumInput value={o.value} onChange={set('value')} suffix={CUR} /></Field>}
          {o.type === 'coupon' && (
            <Field label="قيمة الكوبون" group>
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <Seg value={o.value_kind || 'pct'} onChange={set('value_kind')} label="نوع الكوبون" options={[['pct', '%'], ['amt', CUR]]} />
                <NumInput value={o.value} onChange={set('value')} />
              </div>
            </Field>
          )}
        </div>
        {(o.type === 'bogo' || o.type === 'b3p2') && <p className="muted small" style={{ margin: 0 }}>{o.type === 'bogo' ? 'تدفع حبة وتاخذ حبتين، يعني خصم 50% على كل حبة.' : 'تدفع حبتين وتاخذ ثلاث، يعني خصم 33% على كل حبة.'} اكتب الحبات المتوقعة بعد المجانية.</p>}

        <h3 style={{ margin: '4px 0 0' }}>{bundle ? 'وش في الباقة' : 'المنتجات المشمولة'}</h3>
        <div className="item-rows">
          {o.items.map((it, i) => (
            <div key={i} className={`item-row ${bundle ? 'b' : ''}`}>
              <Field label="المنتج">
                <Select className="select input" value={it.id} onChange={(e) => setItem(i, { id: e.target.value })}>
                  <option value="">اختر منتج</option>
                  {sellables.map((p) => <option key={p.id} value={p.id} disabled={used.has(p.id) && it.id !== p.id}>{label(p)}</option>)}
                </Select>
              </Field>
              {bundle ? (
                <Field label="العدد في الباقة"><NumInput value={it.qty} onChange={(v) => setItem(i, { qty: v })} /></Field>
              ) : (
                <>
                  <Field label="تبيع في العرض" hint="حبات متوقعة"><NumInput value={it.units} onChange={(v) => setItem(i, { units: v })} /></Field>
                  <Field label="تبيع عادةً" hint="بنفس المدة بدون عرض"><NumInput value={it.base} onChange={(v) => setItem(i, { base: v })} /></Field>
                  {o.near_expiry ? <Field label="كانت بتنرمي" hint="حبات"><NumInput value={it.waste} onChange={(v) => setItem(i, { waste: v })} /></Field> : <span />}
                </>
              )}
              <button className="btn icon ghost" aria-label="حذف المنتج" disabled={o.items.length === 1} onClick={() => setDraft((d) => ({ ...d, items: d.items.filter((_, j) => j !== i) }))}><Trash2 /></button>
            </div>
          ))}
          <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => setDraft((d) => ({ ...d, items: [...d.items, { id: '', units: '', base: '', waste: '', qty: 1 }] }))}><Plus /> منتج ثاني</button>
        </div>
        {bundle && (
          <div className="grid g2">
            <Field label="باقات متوقع تبيعها"><NumInput value={o.units} onChange={set('units')} /></Field>
            <Field label="باقات تبيعها عادةً" hint="كم طلب تبيع بنفس المدة بدون عرض"><NumInput value={o.base} onChange={set('base')} /></Field>
          </div>
        )}

        <div className="grid g2">
          <Field label="من"><input type="date" className="input" value={o.date_from || ''} onChange={(e) => set('date_from')(e.target.value)} /></Field>
          <Field label="إلى"><input type="date" className="input" value={o.date_to || ''} onChange={(e) => set('date_to')(e.target.value)} /></Field>
          <Field label="سقف الكمية" hint="أقصى عدد حبات (أو باقات) في العرض"><NumInput value={o.max_units} onChange={set('max_units')} /></Field>
          <Field label="مصاريف العرض" hint="إعلان، عمولات خاصة بالعرض"><NumInput value={o.expense} onChange={set('expense')} suffix={CUR} /></Field>
        </div>
        <Switch checked={o.near_expiry} onChange={set('near_expiry')} label="عرض لمنتج قريب من الانتهاء" hint="الهدر اللي تتفاداه يحسب كربح" />

        <section className="formula">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3 style={{ margin: 0 }}>حساب العرض</h3>
            <span className={`chip ${cls}`}>{VI && <VI />} {verdict}</span>
          </div>
          {an.status === 'empty' ? <p className="muted small" style={{ margin: 0 }}>اختر المنتجات واكتب الحبات المتوقعة عشان نحسب.</p> : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>المنتج</th><th className="n">السعر</th><th className="n">بعد العرض</th><th className="n">ربح الحبة قبل</th><th className="n">بعد</th><th className="n" title="أقصى خصم قبل ما تخسر على الحبة">أقصى خصم آمن</th></tr></thead>
                  <tbody>
                    {an.rows.map((r) => (
                      <tr key={r.id}>
                        <td>{r.name}</td>
                        <td className="n num">{money(r.p)}</td>
                        <td className="n num"><b>{money(r.p2)}</b></td>
                        <td className="n num">{money(r.was.contribution)}</td>
                        <td className="n num" style={{ color: r.now.contribution < 0 ? 'var(--bad)' : undefined }}>{money(r.now.contribution)}</td>
                        <td className="n num"><span title={`بعد نصيب المصاريف: ${pct(r.maxDisc1)}`}>{pct(r.maxDisc0)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="calc-lines">
                <div className="calc-line"><span>الخصم الفعلي</span><b className="num">{pct(an.discount)}</b></div>
                <div className="calc-line"><span>ربح العرض <small>(بعد مصاريفه)</small></span><b className="num">{money(an.withProfit)} {CUR}</b></div>
                <div className="calc-line"><span>ربح نفس المدة بدون عرض{an.wasteGain > 0 && <small> (بعد خسارة هدر {money(an.wasteGain)})</small>}</span><b className="num">{money(an.withoutProfit)} {CUR}</b></div>
                <div className="calc-line total"><span>الفرق</span><b className="num" style={{ color: an.delta < 0 ? 'var(--bad)' : 'var(--good)' }}>{an.delta > 0 ? '+' : ''}{money(an.delta)} {CUR}</b></div>
                {an.status !== 'lossEach' && Number.isFinite(an.requiredUnits) && (
                  <div className="calc-line"><span>لازم تبيع <small>عشان ما تكون أسوأ من بدون عرض</small></span><b className="num">{num(Math.ceil(an.requiredUnits), 0)} {bundle ? 'باقة' : 'حبة'} {an.extraNeeded > 0 && <small>(+{num(Math.ceil(an.extraNeeded), 0)} عن المعتاد)</small>}</b></div>
                )}
                <div className="calc-line"><span>أقصى خصم آمن <small>قبل ما تخسر على الحبة / بعد نصيب المصاريف</small></span><b className="num">{pct(an.maxDisc0)} / {pct(an.maxDisc1)}</b></div>
                {an.rows.length === 1 && <div className="calc-line"><span>أقل سعر للحبة <small>ما تخسر فيه</small></span><b className="num">{money(ceilHalf(an.rows[0].direct))} {CUR}</b></div>}
              </div>
              {an.warnings.map((w, i) => <p key={i} className="chip warn" style={{ whiteSpace: 'normal', margin: 0 }}>{w}</p>)}
            </>
          )}
        </section>

        {act && (
          <section className="formula">
            <h3 style={{ margin: 0 }}>النتيجة الفعلية</h3>
            <div className="calc-lines">
              <div className="calc-line"><span>حبات بيعت في العرض</span><b className="num">{num(act.during.qty, 0)} <small>(قبله {num(act.before.qty, 0)})</small></b></div>
              <div className="calc-line"><span>ربح العرض الفعلي</span><b className="num">{money(act.profit)} {CUR}</b></div>
              <div className="calc-line"><span>ربح نفس المدة قبله</span><b className="num">{money(act.before.contribution)} {CUR}</b></div>
              <div className="calc-line total"><span>الفرق</span><b className="num" style={{ color: act.delta < 0 ? 'var(--bad)' : 'var(--good)' }}>{act.delta > 0 ? '+' : ''}{money(act.delta)} {CUR}</b></div>
            </div>
            <p className={`chip ${VERDICT_TEXT[act.verdict][0]}`} style={{ whiteSpace: 'normal', margin: 0 }}>{VERDICT_TEXT[act.verdict][1]}</p>
          </section>
        )}
        {ph.phase === 'ended' && exists && (
          <Switch checked={o.restored} onChange={set('restored')} label="رجّعت الأسعار الأصلية" hint="يطفي تنبيه التذكير" />
        )}
        <Field label="ملاحظات"><input className="input" value={o.notes || ''} onChange={(e) => set('notes')(e.target.value)} /></Field>
      </div>
    </Sheet>
  );
}
