import { Suspense, lazy, useEffect, useState, useSyncExternalStore } from 'react';
import { LayoutDashboard, CupSoda, Package, Calculator as CalcIcon, Settings as Gear, Tv, Info, Copy, Receipt, Boxes, Wallet, LayoutGrid, QrCode, LogOut, BookOpen, ShieldCheck, Tag, Wrench, ChefHat, Armchair, Ban } from 'lucide-react';
import SQL3 from '../supabase/updates/003_features.sql?raw';
import SQL4 from '../supabase/updates/004_overhead.sql?raw';
import SQL5 from '../supabase/updates/005_discounts.sql?raw';
import SQL6 from '../supabase/updates/006_pricing.sql?raw';
import SQL7 from '../supabase/updates/007_assets.sql?raw';
import SQL8 from '../supabase/updates/008_orders.sql?raw';
const UPDATE_SQL = `${SQL3}\n${SQL4}\n${SQL5}\n${SQL6}\n${SQL7}\n${SQL8}`;
import { StoreProvider, useStore, useAuth } from './lib/store.jsx';
import { isRemote, schemaOutdated, supabase } from './lib/db.js';
import { Link, Toasts, usePath } from './components/ui.jsx';
import Wordmark from './components/Wordmark.jsx';
import { useTheme } from './pages/Settings.jsx';
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Materials = lazy(() => import('./pages/Materials.jsx'));
const Products = lazy(() => import('./pages/Products.jsx'));
const Calculator = lazy(() => import('./pages/Calculator.jsx'));
import Settings from './pages/Settings.jsx';
const Menu = lazy(() => import('./pages/Menu.jsx'));
const Report = lazy(() => import('./pages/Report.jsx'));
import Login from './pages/Login.jsx';
const Sales = lazy(() => import('./pages/Sales.jsx'));
const Expenses = lazy(() => import('./pages/Expenses.jsx'));
const Inventory = lazy(() => import('./pages/Inventory.jsx'));
const QR = lazy(() => import('./pages/QR.jsx'));
const MenuAdmin = lazy(() => import('./pages/MenuAdmin.jsx'));
const Pricing = lazy(() => import('./pages/Pricing.jsx'));
const Offers = lazy(() => import('./pages/Offers.jsx'));
const Assets = lazy(() => import('./pages/Assets.jsx'));
const OrderMenu = lazy(() => import('./pages/OrderMenu.jsx'));
const Kitchen = lazy(() => import('./pages/Kitchen.jsx'));
const Tables = lazy(() => import('./pages/Tables.jsx'));
const Availability = lazy(() => import('./pages/Availability.jsx'));
const RawaaImport = lazy(() => import('./pages/RawaaImport.jsx'));

// [المسار، الاسم، الأيقونة، الصفحة، أدوار غير المدير اللي تشوفها، في شريط الجوال؟] (المدير يشوف كل شي)
const NAV = [
  ['/', 'الرئيسية', LayoutDashboard, Dashboard, null, true],
  ['/sales', 'المبيعات', Receipt, Sales, ['staff', 'cashier'], true],
  ['/kitchen', 'المطبخ والكاشير', ChefHat, Kitchen, ['staff', 'cashier', 'kitchen'], false],
  ['/availability', 'إيقاف الأصناف', Ban, Availability, ['cashier'], false],
  ['/tables', 'الطاولات والباركود', Armchair, Tables, null, false],
  ['/menu-admin', 'المنيو', BookOpen, MenuAdmin, null, true],
  ['/products', 'المنتجات', CupSoda, Products, null, true],
  ['/materials', 'المواد', Package, Materials, null, false],
  ['/inventory', 'المخزون', Boxes, Inventory, null, false],
  ['/expenses', 'المصاريف', Wallet, Expenses, null, false],
  ['/assets', 'المعدات والأدوات', Wrench, Assets, null, false],
  ['/pricing', 'التسعير الآمن', ShieldCheck, Pricing, null, false],
  ['/offers', 'العروض الترويجية', Tag, Offers, null, false],
  ['/calculator', 'الحاسبة', CalcIcon, Calculator, ['staff', 'cashier'], false],
  ['/settings', 'الإعدادات', Gear, Settings, null, false],
];
const EXTRA = { '/report': Report, '/qr': QR, '/more': More, '/rawaa': RawaaImport };

export default function App() {
  const path = usePath();
  useTheme();
  const session = useAuth();
  if (path === '/menu') {
    // باركود الطاولة يفتح المنيو مع الطلب
    return <Suspense fallback={<div className="login" aria-busy="true" />}><PublicMenu /></Suspense>;
  }
  if (session === undefined) return <div className="login" aria-busy="true" />;
  if (!session) return <Login />;
  return (
    <StoreProvider enabled>
      <Shell path={path} />
    </StoreProvider>
  );
}

/** باركود الطاولة ← طلب. الجوال ← منيو الجوال. الشاشة العريضة ← شاشة المحل */
function PublicMenu() {
  const table = new URLSearchParams(location.search).get('t');
  const phone = useSyncExternalStore(
    (f) => { const m = matchMedia('(max-width: 700px)'); m.addEventListener('change', f); return () => m.removeEventListener('change', f); },
    () => matchMedia('(max-width: 700px)').matches,
  );
  const tv = new URLSearchParams(location.search).get('tv') === '1';
  return table ? <OrderMenu token={table} /> : phone && !tv ? <OrderMenu token={null} /> : <Menu />;
}

function Shell({ path }) {
  const { loading, error, toasts, settings, reload, toast, isAdmin, role } = useStore();
  const [outdated, setOutdated] = useState(schemaOutdated);
  useEffect(() => {
    const h = () => setOutdated(true);
    window.addEventListener('schema-outdated', h);
    return () => window.removeEventListener('schema-outdated', h);
  }, []);
  const allowed = NAV.filter((n) => isAdmin || n[4]?.includes(role));
  const found = allowed.find(([p]) => p === path)?.[3] || (isAdmin || path === '/more' ? EXTRA[path] : null);
  const Page = found || (isAdmin ? Dashboard : allowed[0]?.[3] || Sales);
  const link = ([p, l, I]) => <Link key={p} to={p} className="nav-link" aria-current={path === p ? 'page' : undefined}><I aria-hidden="true" />{l}</Link>;
  const mobile = isAdmin ? [...NAV.filter((n) => n[5]), ['/more', 'المزيد', LayoutGrid]] : [...allowed, ['/more', 'المزيد', LayoutGrid]];
  return (
    <div className="app">
      <aside className="side">
        <Link to="/" className="brand"><Wordmark title={settings.shop_name} /><span>حاسبة التكاليف</span></Link>
        {allowed.map(link)}
        <div className="side-foot">
          <Link to="/menu" className="nav-link" target="_blank"><Tv aria-hidden="true" />شاشة المنيو</Link>
          {isRemote && <button className="nav-link" onClick={() => supabase.auth.signOut()}><LogOut aria-hidden="true" />خروج</button>}
        </div>
      </aside>
      <main className="main">
        {!isRemote && <div className="banner no-print"><Info />وضع تجريبي: البيانات محفوظة في هذا المتصفح بس. بعد ربط Supabase بتتزامن بين كل الأجهزة.</div>}
        {outdated && isAdmin && (
          <div className="banner no-print">
            <Info />
            <span style={{ flex: 1 }}>قاعدة البيانات تحتاج تحديث عشان تشتغل <b>المبيعات والمخزون والمصاريف والموردين والموظفين والصور والتسعير والعروض والطاولات والطلبات</b>. انسخ الكود والصقه في Supabase ← SQL Editor ← Run، وبعدها حدّث الصفحة.</span>
            <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(UPDATE_SQL); toast('اننسخ كود التحديث'); }}><Copy size={16} /> انسخ الكود</button>
          </div>
        )}
        {error && <div className="banner no-print" style={{ background: 'var(--bad-soft)' }}><Info />ما قدرنا نحمّل البيانات: {error} <button className="btn sm" onClick={reload}>حاول مرة ثانية</button></div>}
        {loading ? <p className="muted">جاري التحميل…</p> : !isAdmin && role === 'none' ? (
          <div className="card" style={{ maxWidth: 420, margin: '40px auto', textAlign: 'center' }}>
            <h2>حسابك ما له صلاحية</h2>
            <p className="muted">سجّلت دخول لكن حسابك مو مضاف في قائمة الموظفين. اطلب من المدير يضيفك من الإعدادات.</p>
            {isRemote && <button className="btn" onClick={() => supabase.auth.signOut()}>خروج</button>}
          </div>
        ) : <Suspense fallback={<p className="muted">جاري التحميل…</p>}><Page /></Suspense>}
      </main>
      <nav className="tabbar" aria-label="التنقل" style={{ gridTemplateColumns: `repeat(${mobile.length}, 1fr)` }}>{mobile.map(link)}</nav>
      <Toasts toasts={toasts} />
    </div>
  );
}

/** صفحة «المزيد» للجوال */
function More() {
  const { isAdmin, role } = useStore();
  const items = [
    ...NAV.filter((n) => isAdmin || n[4]?.includes(role)).map(([p, l, I]) => [p, l, I]),
    ...(isAdmin ? [['/qr', 'طلب من الكاشير', QrCode], ['/report', 'تقرير التكاليف', Info]] : []),
  ];
  return (
    <>
      <div className="page-head"><div><h1>المزيد</h1></div></div>
      <div className="more-grid">
        {items.map(([p, l, I]) => <Link key={p} to={p} className="more-tile"><I aria-hidden="true" />{l}</Link>)}
        <Link to="/menu" className="more-tile" target="_blank"><Tv aria-hidden="true" />شاشة المنيو</Link>
        {isRemote && <button className="more-tile" onClick={() => supabase.auth.signOut()}><LogOut aria-hidden="true" />تسجيل خروج</button>}
      </div>
    </>
  );
}
