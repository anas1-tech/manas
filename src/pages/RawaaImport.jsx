import { useMemo, useRef, useState } from 'react';
import { Upload, ArrowRight } from 'lucide-react';
import { useStore } from '../lib/store.jsx';
import { navigate, useConfirm } from '../components/ui.jsx';
import { money, num } from '../lib/format.js';
import { parseRawaa, compareDays, autoChoice, MIN_FILL, OTHER, SKIP } from '../lib/rawaa.js';

const MEM = 'rawaa-map';
const loadMap = () => { try { return JSON.parse(localStorage.getItem(MEM)) || {}; } catch { return {}; } };
const STATE = {
  new: ['ما انضاف', 'good'],
  partial: ['ناقص عندك', 'warn'],
  covered: ['مضاف عندك (غالباً)', 'warn'],
  done: ['مستورد من قبل', ''],
};

/** استيراد مبيعات رواء: ربط الأسماء، ومقارنة كل يوم بمبيعات الموقع، وإضافة الناقص فقط */
export default function RawaaImport() {
  const { products, sales, settings, calc, saveRows, deleteRow, toast, isAdmin } = useStore();
  const [confirm, confirmUi] = useConfirm();
  const fileRef = useRef(null);
  const [file, setFile] = useState('');
  const [lines, setLines] = useState(null);
  const [map, setMap] = useState(loadMap);
  const [days, setDays] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [showAuto, setShowAuto] = useState(false);

  const list = useMemo(() => products.filter((p) => !p.is_component).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)), [products]);
  const label = (p) => `${p.name}${p.size ? ` ${p.size}` : ''}`;
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const read = async (f) => {
    if (!f) return;
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await f.arrayBuffer());
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
      const parsed = parseRawaa(rows);
      if (!parsed.length) throw new Error('ما لقيت مبيعات في الملف.');
      setLines(parsed);
      setFile(f.name);
      const cmp = compareDays(parsed, sales);
      setDays(new Set(cmp.filter((d) => d.state === 'new').map((d) => d.day)));
    } catch (e) {
      toast(`ما قدرنا نقرأ الملف: ${e.message}`, 'err');
    }
    fileRef.current.value = '';
  };

  const names = useMemo(() => {
    const m = new Map();
    for (const l of lines || []) {
      const x = m.get(l.raw) || { raw: l.raw, n: 0, qty: 0 };
      x.n++; x.qty += l.qty;
      m.set(l.raw, x);
    }
    return [...m.values()].sort((a, b) => b.qty - a.qty);
  }, [lines]);
  const choiceOf = (raw) => map[raw] ?? autoChoice(raw, products);
  const setChoice = (raw, v) => setMap((m) => {
    const n = { ...m, [raw]: v };
    localStorage.setItem(MEM, JSON.stringify(n));
    return n;
  });

  const cmp = useMemo(() => (lines ? compareDays(lines, sales) : []), [lines, sales]);
  const unresolved = names.filter((x) => !choiceOf(x.raw) && lines?.some((l) => l.raw === x.raw && days.has(l.day)));
  const have = useMemo(() => new Set(sales.map((s) => s.id)), [sales]);
  const vat = settings.vat_registered ? 1 + (Number(settings.vat_rate) || 0) / 100 : 1;

  const rows = useMemo(() => {
    const out = [];
    for (const l of lines || []) {
      if (!days.has(l.day) || have.has(l.id)) continue;
      const ch = choiceOf(l.raw);
      if (!ch || ch === SKIP) continue;
      const price = +(l.total / l.qty).toFixed(4);
      let pid = 'rawaa-other'; let pname = l.raw.split('|')[0].trim(); let cost = null;
      if (ch === MIN_FILL) { pid = 'min-fill'; pname = settings.order_min_label || 'جلسة مباراة'; }
      else if (ch !== OTHER) {
        const p = byId.get(ch);
        if (!p) continue;
        pid = p.id; pname = label(p);
        const c = calc.product(p.id);
        cost = c && !c.noRecipe ? +c.total.toFixed(4) : null;
      }
      out.push({ id: l.id, sale_date: l.day, product_id: pid, product_name: pname, qty: l.qty, unit_price: price, unit_net: +(price / vat).toFixed(4), unit_cost: cost, created_at: new Date().toISOString() });
    }
    return out;
  }, [lines, days, map, products, sales]); // eslint-disable-line react-hooks/exhaustive-deps

  // يوم فيه مبيعات مسجلة يدوياً وحددته: نضيف مبيعات رواء ثم نحذف المسجل يدوياً لذلك اليوم (ما يتكرر شي)
  // أيام فيها سطر ما راح ينضاف (تخطي/منتج محذوف): ما نحذف مسجلها اليدوي أبداً
  const unresolvedDays = new Set((lines || []).filter((l) => days.has(l.day) && !have.has(l.id) && (!choiceOf(l.raw) || choiceOf(l.raw) === SKIP || (![OTHER, MIN_FILL].includes(choiceOf(l.raw)) && !byId.get(choiceOf(l.raw))))).map((l) => l.day));
  const replaceDays = new Set(cmp.filter((d) => days.has(d.day) && !unresolvedDays.has(d.day) && (d.state === 'partial' || d.state === 'covered')).map((d) => d.day));
  const manual = sales.filter((s) => replaceDays.has(s.sale_date) && !String(s.id).startsWith('rawaa-'));

  const go = async () => {
    if (manual.length) {
      const q = manual.reduce((a, s) => a + (Number(s.qty) || 0), 0);
      const t = manual.reduce((a, s) => a + (Number(s.qty) || 0) * (Number(s.unit_price) || 0), 0);
      const ok = await confirm(`بعد إضافة مبيعات رواء، راح تنحذف ${manual.length} سطر مسجل عندك يدوياً في ${replaceDays.size} يوم (${num(q, 0)} قطعة، ${money(t)} ريال) لأنها تتكرر مع رواء (وتشمل مبيعات طلبات الموقع المدفوعة لو كانت بنفس الأيام). نكمل؟`, 'أضف واستبدل');
      if (!ok) return;
    }
    setBusy(true);
    try {
      for (let i = 0; i < rows.length; i += 200) {
        const last = i + 200 >= rows.length;
        const ok = await saveRows('sales', rows.slice(i, i + 200), last ? `انضافت ${rows.length} سطر من رواء` : undefined);
        if (ok === false) throw new Error('توقف الحفظ');
      }
      for (const s of manual) if ((await deleteRow('sales', s.id)) === false) throw new Error('فشل حذف بعض المسجل يدوياً (انضافت مبيعات رواء)');
      setLines(null);
      setFile('');
    } catch (e) {
      toast(`ما اكتمل الإدخال: ${e.message}. تقدر تعيد المحاولة، وما يتكرر اللي انضاف.`, 'err');
    }
    setBusy(false);
  };

  if (!isAdmin) return <p className="muted">هذي الصفحة للمدير فقط.</p>;
  const total = rows.reduce((a, r) => a + r.qty * r.unit_price, 0);
  const autoNames = names.filter((x) => map[x.raw] === undefined && choiceOf(x.raw));
  const todo = names.filter((x) => !autoNames.includes(x));

  const picker = (x) => (
    <select value={choiceOf(x.raw) || ''} onChange={(e) => setChoice(x.raw, e.target.value)} aria-label={`منتج ${x.raw}`}>
      {!choiceOf(x.raw) && <option value="">اختر…</option>}
      <option value={SKIP}>تخطي (ما أضيفه)</option>
      <option value={OTHER}>سجّله باسمه بدون منتج</option>
      <option value={MIN_FILL}>جلسة مباراة (الحد الأدنى)</option>
      <optgroup label="المنتجات">{list.map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}</optgroup>
    </select>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>استيراد مبيعات رواء</h1>
          <p>ارفع ملف «حركة المنتجات» من رواء، والموقع يربط الأسماء ويضيف الأيام الناقصة فقط. لو رفعت نفس الملف مرتين ما يتكرر شي.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => navigate('/settings')}><ArrowRight /> رجوع</button>
          <button className="btn primary" onClick={() => fileRef.current.click()}><Upload /> {lines ? 'ملف ثاني' : 'رفع ملف رواء'}</button>
          <input ref={fileRef} type="file" accept=".xlsx,.xls" hidden onChange={(e) => read(e.target.files[0])} />
        </div>
      </div>

      {!lines && <section className="panel"><p className="muted">من رواء: التقارير ← حركة المنتجات ← حدد الفترة ← تصدير Excel. بعدها ارفعه هنا.</p></section>}

      {lines && (
        <>
          <section className="panel">
            <div className="panel-head"><h2>١. ربط الأسماء</h2><span className="muted small">{file} · {num(lines.length, 0)} سطر · {names.length} اسم</span></div>
            <p className="muted small">الأسماء اللي ربطتها بنفسك تنحفظ، فالملفات الجاية ما تحتاج تعيد الربط.</p>
            {todo.length > 0 ? (
              <div className="table-wrap"><table className="table">
                <thead><tr><th>الاسم في رواء</th><th className="n">المرات</th><th>المنتج في الموقع</th></tr></thead>
                <tbody>{todo.map((x) => <tr key={x.raw}><td>{x.raw}</td><td className="n num">{x.n}</td><td>{picker(x)}</td></tr>)}</tbody>
              </table></div>
            ) : <p className="muted">كل الأسماء انربطت تلقائياً.</p>}
            {autoNames.length > 0 && (
              <>
                <button className="btn" style={{ marginTop: 10 }} onClick={() => setShowAuto((v) => !v)}>{showAuto ? 'أخفِ' : 'راجع'} المربوط تلقائياً ({autoNames.length})</button>
                {showAuto && <div className="table-wrap"><table className="table">
                  <tbody>{autoNames.map((x) => <tr key={x.raw}><td>{x.raw}</td><td className="n num">{x.n}</td><td>{picker(x)}</td></tr>)}</tbody>
                </table></div>}
              </>
            )}
          </section>

          <section className="panel">
            <div className="panel-head"><h2>٢. الأيام</h2><span className="muted small">الأيام اللي «ما انضاف» محددة تلقائياً</span></div>
            <div className="table-wrap"><table className="table">
              <thead><tr><th /><th>اليوم</th><th className="n">رواء: قطع</th><th className="n">رواء: ريال</th><th className="n">عندك: قطع</th><th>الحالة</th></tr></thead>
              <tbody>{cmp.map((d) => (
                <tr key={d.day}>
                  <td><input type="checkbox" checked={days.has(d.day)} disabled={d.state === 'done'} aria-label={`إضافة ${d.day}`}
                    onChange={(e) => setDays((s) => { const n = new Set(s); if (e.target.checked) n.add(d.day); else n.delete(d.day); return n; })} /></td>
                  <td className="num">{d.day}</td>
                  <td className="n num">{num(d.qty, 0)}</td>
                  <td className="n num">{money(d.total)}</td>
                  <td className="n num">{num(d.mine, 0)}</td>
                  <td><span className={`chip ${STATE[d.state][1]}`}>{STATE[d.state][0]}</span></td>
                </tr>
              ))}</tbody>
            </table></div>
            {manual.length > 0 && (
              <p className="small" style={{ color: 'var(--warn)' }}>تنبيه: الأيام المحددة اللي حالتها «ناقص عندك» أو «مضاف عندك (غالباً)» فيها مبيعات مسجلة يدوياً ({manual.length} سطر). لو أضفتها تنحذف هذي الأسطر وتنحط مبيعات رواء مكانها، عشان ما تتكرر. تطلب منك تأكيد قبل الحذف.</p>
            )}
          </section>

          <section className="panel">
            {unresolved.length > 0
              ? <p role="alert" style={{ color: 'var(--bad)' }}>فيه {unresolved.length} اسم ما انربط في الأيام المحددة. اختر له منتج أو «تخطي» فوق.</p>
              : <p>راح تنضاف <b className="num">{num(rows.length, 0)}</b> سطر بإجمالي <b className="num">{money(total)}</b> ريال.</p>}
            <button className="btn primary" disabled={busy || !rows.length || unresolved.length > 0} onClick={go}>{busy ? 'جاري الإضافة…' : 'أضف للمبيعات'}</button>
          </section>
        </>
      )}
      {confirmUi}
    </>
  );
}
