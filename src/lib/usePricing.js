import { useMemo } from 'react';
import { useStore } from './store.jsx';
import { makeContext, analyzeAll, shopSummary, offerAnalysis, buildAlerts } from './pricing.js';

/** كل أرقام التسعير والعروض والتنبيهات، تتحدث لما تتغير البيانات */
export function usePricing() {
  const { settings, expenses, sales, products, materials, history, calc, promos } = useStore();
  return useMemo(() => {
    const ctx = makeContext({ settings, expenses, sales, products, calc });
    const rows = analyzeAll(ctx);
    const shop = shopSummary(rows, ctx);
    const offers = promos.map((o) => ({ o, an: offerAnalysis(o, ctx) }));
    const alerts = buildAlerts({ ctx, rows, shop, offers: promos, history, materials, sales, expenses });
    return { ctx, rows, shop, offers, alerts };
  }, [settings, expenses, sales, products, materials, history, calc, promos]);
}
