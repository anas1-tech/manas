import { OctagonAlert, CircleAlert, Info, ShieldCheck } from 'lucide-react';
import { Link } from './ui.jsx';

const ICON = { bad: OctagonAlert, warn: CircleAlert, info: Info };

/** قائمة التنبيهات الذكية (الأحمر أول). empty: رسالة لما ما يكون فيه شي */
export default function Alerts({ items, max = 6, title = 'تنبيهات', empty }) {
  if (!items.length) {
    return empty ? <div className="banner"><ShieldCheck />{empty}</div> : null;
  }
  const shown = items.slice(0, max);
  return (
    <section className="panel alerts" style={{ marginBottom: 16 }} aria-label={title}>
      <div className="panel-head"><h2>{title}</h2><span className="chip">{items.length}</span></div>
      <div className="alert-list">
        {shown.map((a, i) => {
          const I = ICON[a.level];
          return (
            <div key={i} className={`alert ${a.level}`}>
              <I aria-hidden="true" />
              <div><b>{a.title}</b><span>{a.text}</span></div>
              {a.to && <Link to={a.to} className="btn sm">افتح</Link>}
            </div>
          );
        })}
      </div>
      {items.length > max && <p className="muted small" style={{ margin: '8px 0 0' }}>و{items.length - max} تنبيه ثاني.</p>}
    </section>
  );
}
