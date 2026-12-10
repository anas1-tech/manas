import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, Download, ArrowRight } from 'lucide-react';
import { db } from '../lib/db.js';
import { useStore } from '../lib/store.jsx';
import { href, navigate } from '../components/ui.jsx';
import Wordmark from '../components/Wordmark.jsx';
import { BRAND_EN } from '../lib/brand.js';

const COLORS = { dark: '#1c2620', light: '#ffffff' };

/** «طلب من الكاشير»: باركود واحد بدون طاولة. الزبون يصوّره ويطلب، والطلب يوصل المطبخ، والدفع عند الكاشير */
export default function QR() {
  const { settings, toast } = useStore();
  const [url, setUrl] = useState('');
  const [svg, setSvg] = useState('');
  const [problem, setProblem] = useState('');
  const [failed, setFailed] = useState('');
  useEffect(() => {
    db.counterTable().then(async (t) => {
      setUrl(`${location.origin}${href('/menu')}?t=${t.token}`);
      // فحص: هل قاعدة البيانات محدّثة؟ (بدونه الطلب يطلع «للعرض فقط» وخيارات السكر ما تظهر)
      try {
        const [num, menu] = await Promise.all([db.tableInfo(t.token), db.loadMenu()]);
        if (num == null) setProblem('قاعدة البيانات ما تعرف هذا الرمز، فالزبون يشوف المنيو بدون طلب.');
        else if (menu.items.length && !('ask_sugar' in menu.items[0])) setProblem('قاعدة البيانات ما انحدّثت لآخر نسخة، فخيارات السكر والحبق والنعناع ما تظهر للزبون.');
      } catch (e) { setProblem(`ما قدرنا نفحص الطلب: ${e.message}`); }
    }).catch((e) => { setFailed(e.message || 'خطأ غير معروف'); toast(`ما قدرنا نجهز الباركود: ${e.message}`, 'err'); });
  }, []);
  useEffect(() => { if (url) QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: COLORS }).then(setSvg); }, [url]);
  const download = async () => {
    const data = await QRCode.toDataURL(url, { width: 1200, margin: 2, color: COLORS });
    Object.assign(document.createElement('a'), { href: data, download: 'طلب-من-الكاشير-QR.png' }).click();
  };
  if (failed) return (
    <div role="alert" style={{ padding: 16, border: '1px solid #c9a227', borderRadius: 8, background: '#fff8e1', color: '#4a3b00' }}>
      <b>ما قدرنا نجهز الباركود: </b>{failed}
      <div className="small">غالبًا قاعدة البيانات تحتاج تحديث: شغّل <span dir="ltr">supabase/updates/008_orders.sql</span> في Supabase ← SQL Editor (زر «انسخ الكود» في الإعدادات)، وتأكد أنك داخل بحساب مدير، ثم حدّث الصفحة.</div>
    </div>
  );
  if (!url) return <p className="muted">جاري التحضير…</p>;
  return (
    <>
      <div className="page-head no-print">
        <div><h1>طلب من الكاشير</h1><p>الزبون يصوّر الرمز ويطلب من جواله، والطلب يوصل المطبخ والدفع عند الكاشير. للطلب برقم الطاولة استخدم «الطاولات والباركود».</p></div>
        <div className="row">
          <button className="btn" onClick={() => navigate('/settings')}><ArrowRight /> رجوع</button>
          <button className="btn" onClick={download}><Download /> تنزيل صورة</button>
          <button className="btn primary" onClick={() => window.print()}><Printer /> اطبع البطاقة</button>
        </div>
      </div>
      {problem && (
        <div className="notice warn no-print" role="alert" style={{ margin: '0 0 12px', padding: 12, border: '1px solid #c9a227', borderRadius: 8, background: '#fff8e1', color: '#4a3b00' }}>
          <b>الطلب بالباركود ما راح يشتغل صح: </b>{problem}
          <div className="small">الحل: افتح Supabase ← SQL Editor، وشغّل ملف <span dir="ltr">supabase/updates/008_orders.sql</span> (زر «انسخ الكود» في الإعدادات)، ثم حدّث هذي الصفحة. وأي باركود انطبع قبل اليوم من المنيو القديم يحتاج يتطبع من جديد من هنا.</div>
        </div>
      )}
      <div className="qr-sheet">
        {[0, 1, 2, 3].map((i) => (
          <div className="qr-card" key={i}>
            <Wordmark className="qr-logo" title={settings.shop_name} />
            <div className="qr-code" dangerouslySetInnerHTML={{ __html: svg }} />
            <div style={{ fontWeight: 600, fontSize: 18 }}>صوّر الرمز واطلب</div>
            <div className="muted small">الدفع على الكاشير</div>
            <div className="muted small" dir="ltr">{BRAND_EN} · Scan to order</div>
          </div>
        ))}
      </div>
      <p className="muted small no-print" dir="ltr" style={{ textAlign: 'right' }}>{url}</p>
    </>
  );
}
