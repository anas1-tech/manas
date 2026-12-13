import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Plus, Printer, Trash2, Download, Info } from 'lucide-react';
import { db, isRemote } from '../lib/db.js';
import { useStore } from '../lib/store.jsx';
import { href, Empty, NumInput, useConfirm } from '../components/ui.jsx';
import Wordmark from '../components/Wordmark.jsx';

const COLORS = { dark: '#1c2620', light: '#ffffff' };
const urlOf = (t) => `${location.origin}${href('/menu')}?t=${t.token}`;

/** الطاولات: لكل طاولة باركود خاص يفتح المنيو ويطلب برقمها */
export default function Tables() {
  const { settings, toast } = useStore();
  const [tables, setTables] = useState(null);
  const [count, setCount] = useState(1);
  const [confirm, confirmUi] = useConfirm();

  const load = () => db.listTables().then((l) => setTables(l.filter((x) => x.num > 0))).catch((e) => { setTables([]); toast(`ما قدرنا نجيب الطاولات: ${e.message}`, 'err'); });
  useEffect(() => { load(); }, []);

  const act = async (fn, ok) => {
    try {
      await fn();
      toast(ok);
    } catch (e) {
      toast(`ما انحفظ: ${e.message}`, 'err');
    }
    await load();
  };
  const add = () => {
    const n = Math.min(50, Math.max(1, Math.floor(Number(count) || 1)));
    const start = Math.max(0, ...tables.map((t) => t.num));
    act(() => db.addTables(Array.from({ length: n }, (_, i) => start + i + 1)), n === 1 ? 'انضافت الطاولة' : 'انضافت الطاولات');
  };

  if (!tables) return <p className="muted">جاري التحميل…</p>;

  return (
    <>
      <div className="page-head no-print">
        <div><h1>الطاولات والباركود</h1><p>اطبع البطاقات وحط كل وحدة على طاولتها. الطلب يوصل المطبخ برقمها.</p></div>
        <div className="row">
          <div style={{ width: 90 }}><NumInput value={count} onChange={setCount} aria-label="كم طاولة تضيف" /></div>
          <button className="btn" onClick={add}><Plus /> أضف طاولات</button>
          {tables.length > 0 && <button className="btn primary" onClick={() => window.print()}><Printer /> اطبع الكل</button>}
        </div>
      </div>

      {!isRemote && <div className="banner no-print"><Info />في الوضع التجريبي الباركود يشتغل على هذا الجهاز بس. اطبعه من الموقع المنشور بعد ربط قاعدة البيانات.</div>}

      {!tables.length ? <Empty title="ما فيه طاولات">اكتب عدد طاولاتك واضغط «أضف طاولات».</Empty> : (
        <div className="qr-sheet tables">
          {tables.map((t) => (
            <TableCard key={t.id} table={t} shop={settings.shop_name} onRemove={async () => {
              if (await confirm(`تحذف طاولة ${t.num}؟ الباركود المطبوع لها بيتوقف.`)) act(() => db.removeTable(t.id), 'انحذفت الطاولة');
            }} />
          ))}
        </div>
      )}
      {confirmUi}
    </>
  );
}

function TableCard({ table, shop, onRemove }) {
  const url = urlOf(table);
  const [svg, setSvg] = useState('');
  useEffect(() => { QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: COLORS }).then(setSvg); }, [url]);
  const download = async () => {
    const data = await QRCode.toDataURL(url, { width: 1200, margin: 2, color: COLORS });
    Object.assign(document.createElement('a'), { href: data, download: `طاولة-${table.num}.png` }).click();
  };
  return (
    <div className="qr-card">
      <Wordmark className="qr-logo" title={shop} />
      <div className="qr-table">طاولة <b className="num">{table.num}</b></div>
      <div className="qr-code" dangerouslySetInnerHTML={{ __html: svg }} />
      <div style={{ fontWeight: 600 }}>صوّر الرمز واطلب من مكانك</div>
      <div className="muted small">الدفع على الكاشير</div>
      <div className="row no-print">
        <a className="btn sm" href={url} target="_blank" rel="noreferrer" title="تنبيه: الطلب التجريبي يوصل للمطبخ مثل الحقيقي، ألغه بعدها" onClick={(e) => { if (!window.confirm("الطلب التجريبي يوصل للمطبخ مثل الحقيقي. تكمل؟")) e.preventDefault(); }}>جرّبه</a>
        <button className="btn sm" onClick={download} aria-label={`تنزيل باركود طاولة ${table.num}`}><Download /> صورة</button>
        <button className="btn sm ghost danger" onClick={onRemove} aria-label={`احذف طاولة ${table.num}`}><Trash2 /></button>
      </div>
    </div>
  );
}
