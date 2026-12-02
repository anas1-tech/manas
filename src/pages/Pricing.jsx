import { useState } from 'react';
import { Trophy, TrendingDown, SlidersHorizontal } from 'lucide-react';
import { useStore } from '../lib/store.jsx';
import { usePricing } from '../lib/usePricing.js';
import { ceilHalf } from '../lib/pricing.js';
import { bizOf } from '../lib/calc.js';
import { money, num, pct, CUR } from '../lib/format.js';
import { Field, NumInput, Sheet, Seg, Empty } from '../components/ui.jsx';
import Alerts from '../components/Alerts.jsx';

const STATUS_UI = {
  good: ['good', 'رابح'],
  near: ['warn', 'قريب من التعادل'],
  below: ['bad', 'خسران بعد المصاريف'],
  loss: ['bad', 'يخسّرك على كل حبة'],
  norecipe: ['', 'بدون وصفة'],
  noprice: ['', 'بدون سعر'],
};
const ORDER = { loss: 0, below: 1, near: 2, good: 3, noprice: 4, norecipe: 5 };

/** حقل رقم يحفظ في إعدادات التسعير (biz) لما تطلع منه */
function BizNum({ k, label, hint, suffix }) {
  const { settings, saveSettings } = useStore();
  const current = bizOf(settings)[k];
  const [v, setV] = useState(current);
  const commit = () => {
    const n = Number(v) || 0;
    setV(n);
    if (n !== current) saveSettings({ biz: { ...(settings.biz || {}), [k]: n } });
  };
  return (
    <Field label={label} hint={hint}>
      <NumInput value={v} onChange={setV} suffix={suffix} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    </Field>
  );
}

export default function Pricing() {
  const { products, saveRows } = useStore();
  const { ctx, rows, shop, alerts } = usePricing();
  const [open, setOpen] = useState(null);
  const [sort, setSort] = useState('status');
  const [panel, setPanel] = useState(false);
  const b = ctx.b;

  const list = [...rows].sort((a, z) =>
    sort === 'status' ? (ORDER[a.status] - ORDER[z.status]) || a.name.localeCompare(z.name, 'ar')
      : sort === 'profit' ? (z.econ.profit - a.econ.profit)
        : a.name.localeCompare(z.name, 'ar'));

  const ranked = rows.filter((r) => r.kind !== 'addon' && !['norecipe', 'noprice'].includes(r.status))
    .sort((a, z) => (z.monthlyContribution ?? z.econ.profit) - (a.monthlyContribution ?? a.econ.profit));
  const best = ranked[0], worst = ranked.length > 1 ? ranked.at(-1) : null;

  const setUnits = (r, v) => {
    const p = products.find((x) => x.id === r.id);
    if (p) saveRows('products', [{ ...p, expected_units: v === '' ? null : Number(v) }]);
  };

  if (!rows.length) {
    return (
      <>
        <div className="page-head"><div><h1>التسعير الآمن</h1><p>سعرك مقابل أقل سعر ما تخسر فيه.</p></div></div>
        <Empty title="ما فيه منتجات">أضف منتجات ووصفاتها أول، وبعدها نحسب لك أقل سعر آمن لكل منتج.</Empty>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div><h1>التسعير الآمن</h1><p>سعرك مقابل أقل سعر ما تخسر فيه، بعد المواد والمصاريف والرسوم.</p></div>
        <button className="btn" onClick={() => setPanel((v) => !v)}><SlidersHorizontal /> الرسوم والقنوات</button>
      </div>

      <Alerts items={alerts.filter((a) => a.to === '/pricing' || a.to === '/expenses')} title="تنبيهات التسعير" empty="كل أسعارك آمنة وما فيه تنبيهات." max={5} />

      <Hero shop={shop} ctx={ctx} />

      {panel && (
        <section className="panel grid" style={{ marginBottom: 16 }}>
          <h2>الرسوم والقنوات</h2>
          <p className="muted small" style={{ margin: 0 }}>هذي الأرقام تدخل في كل حساب. خذها من عقد نقطة البيع وتطبيقات التوصيل. الرسوم تنحسب من السعر الشامل للضريبة.</p>
          <div className="grid g2">
            <BizNum k="card_share" label="طلبات تُدفع بالبطاقة" suffix="%" hint="مدى / فيزا من كل الطلبات" />
            <BizNum k="card_fee" label="رسوم البطاقة" suffix="%" hint="متوسط مدى وفيزا" />
            <BizNum k="takeaway_share" label="طلبات سفري" suffix="%" hint="من كل الطلبات" />
            <BizNum k="pack_takeaway" label="تغليف إضافي للسفري" suffix={CUR} hint="كيس، حامل، غطاء، لكل حبة" />
            <BizNum k="delivery_share" label="تطبيقات التوصيل (اختياري)" suffix="%" hint="اتركه 0 لو ما تستخدم تطبيق" />
            {ctx.mix.delivery > 0 && <>
              <BizNum k="delivery_commission" label="عمولة التطبيق" suffix="%" />
              <BizNum k="pack_delivery" label="تغليف إضافي للتوصيل" suffix={CUR} hint="لكل حبة" />
              <BizNum k="delivery_markup" label="زيادة سعر التطبيق عن المحل" suffix="%" />
            </>}
            <BizNum k="net_margin" label="هامش الربح الصافي المطلوب" suffix="%" hint="بعد كل المصاريف. يطلع منه السعر المقترح" />
            <BizNum k="near_margin" label="«قريب من التعادل» تحت" suffix="%" hint="الهامش الصافي أقل من هالنسبة" />
          </div>
          <p className="muted small" style={{ margin: 0 }}>المحلي <b className="num">{Math.round(ctx.mix.dine * 100)}%</b> · سفري <b className="num">{Math.round(ctx.mix.take * 100)}%</b>{ctx.mix.delivery > 0 && <> · توصيل <b className="num">{Math.round(ctx.mix.delivery * 100)}%</b></>}</p>
        </section>
      )}

      {(best || worst) && (
        <div className="stats" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginBottom: 16 }}>
          {best && <div className="stat"><span><Trophy size={14} style={{ verticalAlign: -2 }} /> الأعلى ربحاً</span><b>{best.name} {best.size}</b><small>ربح الحبة <span className="num">{money(best.econ.profit)}</span> {CUR}{best.monthlyContribution ? <> · مساهمته بالشهر <span className="num">{num(best.monthlyContribution, 0)}</span></> : ''}</small></div>}
          {worst && <div className="stat"><span><TrendingDown size={14} style={{ verticalAlign: -2 }} /> الأضعف ربحاً</span><b>{worst.name} {worst.size}</b><small>ربح الحبة <span className="num">{money(worst.econ.profit)}</span> {CUR}{worst.monthlyContribution ? <> · مساهمته بالشهر <span className="num">{num(worst.monthlyContribution, 0)}</span></> : ''}</small></div>}
        </div>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2>كل منتج: سعرك مقابل السعر الآمن</h2>
          <Seg value={sort} onChange={setSort} label="ترتيب" options={[['status', 'الأخطر أول'], ['profit', 'بالربح'], ['name', 'بالاسم']]} />
        </div>
        <div className="table-wrap">
          <table className="table wide">
            <thead>
              <tr>
                <th>المنتج</th><th className="n">المواد</th><th className="n">سعرك</th>
                <th className="n" title="تحته تخسر على كل حبة">لا تنزل عن</th><th className="n" title="يغطي المواد والرسوم ونصيبه من المصاريف">السعر الآمن</th><th className="n" title={`يعطي هامش صافي ${b.net_margin}%`}>المقترح</th>
                <th className="n">ربح الحبة</th><th>الحالة</th>
                <th className="n" title="كم تبيع منه بالشهر. اكتب تقديرك أو اتركه فاضي ويحسب من مبيعاتك">تبيع بالشهر</th><th className="n">للتعادل / يوم</th><th className="n">هامش الأمان</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => {
                const [cls, label] = STATUS_UI[r.status];
                const ready = !['norecipe', 'noprice'].includes(r.status);
                const priceCls = !ready ? '' : r.shelf >= ceilHalf(r.safe) - 1e-9 ? 'price-ok' : r.shelf >= r.direct ? 'price-warn' : 'price-bad';
                return (
                  <tr key={r.id} className="clickable" onClick={() => setOpen(r.id)}>
                    <td>{r.name} <span className="muted">{r.size}</span>{r.kind !== 'product' && <span className="chip" style={{ marginInlineStart: 6 }}>{r.kind === 'addon' ? 'إضافة' : 'عرض'}</span>}</td>
                    <td className="n num">{money(r.cost)}</td>
                    <td className={`n num ${priceCls}`}>{money(r.shelf)}</td>
                    <td className="n num">{ready ? money(ceilHalf(r.direct)) : '—'}</td>
                    <td className="n num"><b>{ready ? money(ceilHalf(r.safe)) : '—'}</b></td>
                    <td className="n num">{ready ? money(ceilHalf(r.suggested)) : '—'}</td>
                    <td className="n num" style={{ color: ready ? (r.econ.profit < 0 ? 'var(--bad)' : 'var(--good)') : undefined }}>{ready ? money(r.econ.profit) : '—'}</td>
                    <td><span className={`chip ${cls}`}>{label}</span></td>
                    <td className="n" onClick={(e) => e.stopPropagation()}>
                      <div className="units-in" style={{ marginInlineStart: 'auto' }}>
                        <NumInput key={`${r.id}-${r.unitsSource}`} value={products.find((p) => p.id === r.id)?.expected_units ?? ''} placeholder={r.units ? String(Math.round(r.units)) : '—'} onChange={() => {}} onBlur={(e) => {
                          const v = e.target.value.trim();
                          const cur = products.find((p) => p.id === r.id)?.expected_units;
                          if (String(cur ?? '') !== v) setUnits(r, v);
                        }} />
                      </div>
                    </td>
                    <td className="n num">{r.bePerDay != null ? num(Math.ceil(r.bePerDay), 0) : '—'}</td>
                    <td className="n num">{r.safety != null ? <span className={r.safety >= 0.2 ? 'price-ok' : r.safety >= 0.05 ? 'price-warn' : 'price-bad'}>{pct(r.safety)}</span> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small" style={{ marginBottom: 0 }}>
          «لا تنزل عن» = أقل سعر ما تخسر فيه على الحبة (المواد والرسوم). «السعر الآمن» = نفسه مع نصيب الحبة من الإيجار والرواتب. «المقترح» = يعطي ربح صافي {b.net_margin}%.
          اضغط على أي منتج تشوف كيف انحسب وأسعار المحلي والسفري والتوصيل.
        </p>
      </section>

      {open && <Detail r={rows.find((x) => x.id === open)} ctx={ctx} onClose={() => setOpen(null)} />}
    </>
  );
}

function Hero({ shop, ctx }) {
  const b = ctx.b;
  if (!shop.ready) return null;
  const fixedNote = b.contingency > 0 ? `منها احتياطي طوارئ ${b.contingency}%` : 'بدون احتياطي';
  return (
    <div className="hero">
      <div className="hero-main">
        <h2>نقطة التعادل للمحل</h2>
        {shop.beUnits ? (
          <>
            <div className="big"><span className="num">{num(Math.ceil(shop.bePerDay), 0)}</span> <span style={{ fontSize: '0.4em' }}>حبة يومياً</span></div>
            <p>
              يعني <span className="num">{num(Math.ceil(shop.beUnits), 0)}</span> حبة بالشهر، مبيعات تقريباً <span className="num">{num(Math.ceil(shop.beSar), 0)}</span> {CUR}. كل حبة تساهم بمتوسط <span className="num">{money(shop.contribution)}</span> {CUR} بعد المواد والرسوم، وتحتاج تغطي <span className="num">{num(shop.fixed, 0)}</span> {CUR} مصاريف ثابتة ({fixedNote}).
              {shop.estimated && ' الأرقام بمتوسط بسيط لأنك ما حددت كم تبيع من كل منتج.'}
            </p>
          </>
        ) : (
          <>
            <div className="big">—</div>
            <p>ما فيه ربح على الحبة بعد الرسوم، فنقطة التعادل ما تنحسب. ارفع الأسعار أو خفّض التكلفة.</p>
          </>
        )}
      </div>
      <div className="stats">
        <div className="stat">
          <span>هامش الأمان</span>
          <b className="num" style={{ color: shop.safety == null ? undefined : shop.safety >= 0.2 ? 'var(--good)' : shop.safety >= 0.05 ? 'var(--warn)' : 'var(--bad)' }}>{shop.safety == null ? '—' : pct(shop.safety)}</b>
          <small>{shop.safety == null ? 'حدد كم تبيع بالشهر' : shop.safety >= 0 ? 'مبيعاتك تنزل بهالنسبة قبل ما تخسر' : 'مبيعاتك المتوقعة تحت التعادل'}</small>
        </div>
        <div className="stat">
          <span>ربحك المتوقع بالشهر</span>
          <b className="num" style={{ color: shop.monthlyProfit == null ? undefined : shop.monthlyProfit >= 0 ? 'var(--good)' : 'var(--bad)' }}>{shop.monthlyProfit == null ? '—' : num(shop.monthlyProfit, 0)}</b>
          <small>{shop.expected ? <>على <span className="num">{num(shop.expected, 0)}</span> حبة، بعد راتبك ومصاريفك</> : 'حدد كم تبيع بالشهر'}</small>
        </div>
        <div className="stat" style={{ gridColumn: '1 / -1' }}>
          <BizNum k="profit_target" label="هدف ربحك بالشهر" suffix={CUR} />
          {shop.target > 0 && shop.needUnits && <small style={{ marginTop: 6 }}>تحتاج <span className="num" style={{ fontWeight: 700 }}>{num(Math.ceil(shop.needUnits), 0)}</span> حبة بالشهر (<span className="num" style={{ fontWeight: 700 }}>{num(Math.ceil(shop.needPerDay), 0)}</span> باليوم)، مبيعات <span className="num" style={{ fontWeight: 700 }}>{num(Math.ceil(shop.needSar), 0)}</span> {CUR}.</small>}
        </div>
      </div>
    </div>
  );
}

function Detail({ r, ctx, onClose }) {
  if (!r) return null;
  const e = r.econ;
  const vat = ctx.f > 1;
  const line = (label, value, { total, hint, color } = {}) => (
    <div className={`calc-line ${total ? 'total' : ''}`}><span>{label}{hint && <small> {hint}</small>}</span><b className="num" style={{ color }}>{value}</b></div>
  );
  return (
    <Sheet title={`${r.name} ${r.size}`.trim()} onClose={onClose}>
      <div className="grid">
        <div className="formula">
          <h3 style={{ margin: 0 }}>كيف حسبناها (حبة وحدة، متوسط القنوات)</h3>
          <div className="calc-lines">
            {line('سعر البيع (شامل الضريبة)', money(e.price))}
            {vat && line(`الصافي بعد الضريبة`, money(e.net), { hint: `÷ ${ctx.f.toFixed(2)}` })}
            {line('رسوم الدفع والعمولة', `-${money(e.fee)}`)}
            {e.pack > 0 && line('تغليف إضافي', `-${money(e.pack)}`)}
            {line('تكلفة المواد', `-${money(e.cost)}`, { hint: '(مع الهدر)' })}
            {line('المساهمة (قبل المصاريف الثابتة)', money(e.contribution), { total: true, color: e.contribution < 0 ? 'var(--bad)' : undefined })}
            {line('نصيب الحبة من الإيجار والرواتب', `-${money(e.fixed)}`, { hint: ctx.oh.mode === 'price' ? '(نسبة من السعر)' : `(${num(ctx.fixed, 0)} ÷ ${num(Math.round(ctx.oh.units || 0), 0)} حبة)` })}
            {line('ربح الحبة الصافي', `${money(e.profit)} ${CUR}`, { total: true, color: e.profit < 0 ? 'var(--bad)' : 'var(--good)' })}
          </div>
          {e.margin != null && <p className="muted small" style={{ margin: 0 }}>هامش الربح الصافي <b className="num">{pct(e.margin)}</b>. الهدف {ctx.b.net_margin}%.</p>}
        </div>

        <div className="formula">
          <h3 style={{ margin: 0 }}>الأسعار الآمنة</h3>
          <div className="calc-lines">
            {line('لا تنزل عن', money(ceilHalf(r.direct)), { hint: 'تحته تخسر على كل حبة' })}
            {line('السعر الآمن', money(ceilHalf(r.safe)), { hint: 'يغطي كل شي، ربحك صفر' })}
            {line(`السعر المقترح (${ctx.b.net_margin}% ربح)`, money(ceilHalf(r.suggested)), { total: true })}
            {line('سعرك الحالي', money(r.shelf), { color: r.shelf < r.direct ? 'var(--bad)' : r.shelf < r.safe ? 'var(--warn)' : 'var(--good)' })}
          </div>
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>القناة</th><th className="n">نسبة الطلبات</th><th className="n">سعر القناة</th><th className="n">لا تنزل عن</th><th className="n">الآمن</th><th className="n">ربح الحبة</th></tr></thead>
            <tbody>
              {Object.entries(r.channels).filter(([k, ch]) => k !== 'delivery' || ch.weight > 0).map(([k, ch]) => (
                <tr key={k}>
                  <td>{ch.label}</td>
                  <td className="n num">{Math.round(ch.weight * 100)}%</td>
                  <td className="n num">{money(ch.econ.price)}</td>
                  <td className="n num">{money(ceilHalf(ch.direct))}</td>
                  <td className="n num"><b>{money(ceilHalf(ch.safe))}</b></td>
                  <td className="n num" style={{ color: ch.econ.profit < 0 ? 'var(--bad)' : 'var(--good)' }}>{money(ch.econ.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {r.beUnits != null ? (
          <div className="formula">
            <h3 style={{ margin: 0 }}>نقطة التعادل لهذا المنتج</h3>
            <div className="calc-lines">
              {line('تبيع بالشهر', num(r.units, 0), { hint: r.unitsSource === 'estimate' ? '(تقديرك)' : '(من مبيعاتك)' })}
              {line('يتحمل من المصاريف', money((r.fp.unit + r.fp.rate * e.net) * r.units), { hint: 'بالشهر' })}
              {line('تعادله', `${num(Math.ceil(r.beUnits), 0)} حبة بالشهر (${num(Math.ceil(r.bePerDay), 0)} باليوم)`, { total: true })}
              {line('مبيعات التعادل', `${num(Math.ceil(r.beSar), 0)} ${CUR}`)}
              {line('هامش الأمان', pct(r.safety), { hint: 'كم تنزل مبيعاته قبل ما يخسر' })}
            </div>
          </div>
        ) : <p className="muted small">اكتب كم تبيع منه بالشهر في الجدول عشان تطلع نقطة تعادله وهامش الأمان.</p>}
      </div>
    </Sheet>
  );
}
