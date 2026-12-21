import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { isRealIncome, isSpending, isSaving } from './categories';

const sumOf = (list) => list.reduce((s, t) => s + Number(t.amount || 0), 0);
const pad = (n) => String(n).padStart(2, '0');
export const shortRp = (v) => {
  const n = Math.abs(Number(v) || 0), sign = v < 0 ? '−' : '';
  if (n >= 1e9) return `${sign}Rp ${(n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 })} M`;
  if (n >= 1e6) return `${sign}Rp ${(n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
  if (n >= 1e3) return `${sign}Rp ${(n / 1e3).toLocaleString('id-ID', { maximumFractionDigits: 1 })} rb`;
  return `${sign}Rp ${Math.round(n).toLocaleString('id-ID')}`;
};

function useWidth(fallback = 600) {
  const ref = useRef(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((e) => setW(Math.max(260, Math.floor(e[0].contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const FLOW_COLORS = {
  src: ['#4b7f78', '#6fb4aa', '#2f4752', '#c9b98a', '#9fb7b0'],
  Kebutuhan: '#db6132', Keinginan: '#e9a15f', Ditabung: '#4b7f78', 'Left over': '#c9b98a', 'From balance': '#a8462a'
};

/* Sankey sederhana: sumber pemasukan → total → Kebutuhan / Keinginan / Ditabung / sisa. */
export function MoneyFlow({ ownedTx, from, to, hidden, periodLabel }) {
  const [ref, W] = useWidth();
  const data = useMemo(() => {
    const w = ownedTx.filter((t) => t.occurred_on >= from && t.occurred_on <= to);
    const incomeRows = w.filter(isRealIncome);
    const bySrc = {};
    incomeRows.forEach((t) => { const k = t.subcategory || t.category || 'Income'; bySrc[k] = (bySrc[k] || 0) + Number(t.amount || 0); });
    let sources = Object.entries(bySrc).map(([name, v]) => ({ name, v })).sort((a, b) => b.v - a.v);
    if (sources.length > 4) { const rest = sources.slice(3); sources = [...sources.slice(0, 3), { name: 'Other', v: rest.reduce((s, x) => s + x.v, 0) }]; }
    const keb = sumOf(w.filter((t) => isSpending(t) && t.category === 'Kebutuhan'));
    const kei = sumOf(w.filter((t) => isSpending(t) && t.category !== 'Kebutuhan'));
    const sav = sumOf(w.filter(isSaving));
    const income = sources.reduce((s, x) => s + x.v, 0);
    const out = keb + kei + sav;
    if (out > income) sources.push({ name: 'From balance', v: out - income, deficit: true });
    const outs = [{ name: 'Kebutuhan', v: keb }, { name: 'Keinginan', v: kei }, { name: 'Ditabung', v: sav }];
    if (income > out) outs.push({ name: 'Left over', v: income - out });
    const total = Math.max(income, out);
    return { sources: sources.filter((s) => s.v > 0), outs: outs.filter((o) => o.v > 0), total, income, out };
  }, [ownedTx, from, to]);

  const H = 300, top = 12, bottom = 44, gap = 10, barW = 12;
  const narrow = W < 520;
  const xL = 0, xM = Math.round(W * (narrow ? 0.34 : 0.4)), xR = Math.round(W * (narrow ? 0.56 : 0.62));
  const avail = H - top - bottom;
  const nMax = Math.max(data.sources.length, data.outs.length, 1);
  const scale = data.total ? (avail - gap * (nMax - 1)) / data.total : 0;
  const layout = (items) => {
    let y = top;
    return items.map((it) => { const h = Math.max(3, it.v * scale); const r = { ...it, y, h }; y += h + gap; return r; });
  };
  const left = layout(data.sources), right = layout(data.outs);
  const midScale = scale;
  // Pita kiri → tengah dan tengah → kanan, ditumpuk berurutan di batang tengah.
  let yl = top, yr = top;
  const band = (x0, y0a, y0b, x1, y1a, y1b) => {
    const cx = (x0 + x1) / 2;
    return `M${x0},${y0a} C${cx},${y0a} ${cx},${y1a} ${x1},${y1a} L${x1},${y1b} C${cx},${y1b} ${cx},${y0b} ${x0},${y0b} Z`;
  };
  const pct = (v) => data.income ? Math.round((v / data.income) * 100) : 0;
  const colorOut = (n) => FLOW_COLORS[n] || '#9fb7b0';
  const colorSrc = (s, i) => (s.deficit ? FLOW_COLORS['From balance'] : FLOW_COLORS.src[i % FLOW_COLORS.src.length]);
  const lbl = (v) => (hidden ? 'Rp •••' : shortRp(v));

  return <section className="surface flow-card" id="money-flow">
    <div className="panel-heading"><div><span className="eyebrow">MONEY FLOW · {periodLabel}</span><h3>Where the money went this period</h3><p className="muted flow-sub">Left: where income came from. Right: needs, wants and savings.</p></div></div>
    <div ref={ref} className="flow-wrap">
      {data.total === 0 ? <p className="muted">No income or spending recorded in this period yet.</p> :
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Money flow diagram from income sources to spending groups and savings">
        {left.map((s, i) => { const h = s.v * midScale; const p = band(xL + barW, s.y, s.y + s.h, xM, yl, yl + h); yl += h; return <path key={'l' + i} d={p} fill={colorSrc(s, i)} opacity="0.22" />; })}
        {right.map((o, i) => { const h = o.v * midScale; const p = band(xM + barW, yr, yr + h, xR, o.y, o.y + o.h); yr += h; return <path key={'r' + i} d={p} fill={colorOut(o.name)} opacity="0.22" />; })}
        {left.map((s, i) => <g key={'ls' + i}><rect x={xL} y={s.y} width={barW} height={s.h} rx="5" fill={colorSrc(s, i)} />
          {s.h >= 26 && <text x={xL + barW + 8} y={s.y + s.h / 2 - 2} className="flow-name">{s.name}</text>}
          {s.h >= 26 && <text x={xL + barW + 8} y={s.y + s.h / 2 + 14} className="flow-val">{lbl(s.v)}</text>}</g>)}
        <rect x={xM} y={top} width={barW} height={data.total * midScale} rx="5" fill="#2f4752" />
        <text x={xM + barW / 2} y={H - 22} textAnchor="middle" className="flow-name">Total in</text>
        <text x={xM + barW / 2} y={H - 6} textAnchor="middle" className="flow-val">{lbl(data.income)}</text>
        {right.map((o, i) => <g key={'rs' + i}><rect x={xR} y={o.y} width={barW} height={o.h} rx="5" fill={colorOut(o.name)} />
          <text x={xR + barW + 10} y={o.y + o.h / 2 - 2} className="flow-name">{o.name}</text>
          <text x={xR + barW + 10} y={o.y + o.h / 2 + 14} className="flow-val">{lbl(o.v)}{data.income ? ` · ${pct(o.v)}%` : ''}</text></g>)}
      </svg>}
      {left.some((s) => s.h < 26) && data.total > 0 && <div className="flow-legend">{left.map((s, i) => <span key={i}><i style={{ background: colorSrc(s, i) }} />{s.name} {lbl(s.v)}</span>)}</div>}
    </div>
  </section>;
}

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LEVELS = ['#f6e3da', '#eec3ae', '#e09a7c', '#c96a4a', '#a8462a'];
const ym = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

/* Kalender belanja: makin gelap = makin banyak belanja di hari itu. */
export function SpendingCalendar({ ownedTx, hidden, today, labelFor }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState(null);
  const shift = (k) => { const [y, m] = month.split('-').map(Number); setMonth(ym(new Date(y, m - 1 + k, 1))); setDay(null); };
  const info = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    const spend = ownedTx.filter((t) => isSpending(t) && t.occurred_on.startsWith(month));
    const byDay = Array.from({ length: days }, () => 0);
    spend.forEach((t) => { byDay[Number(t.occurred_on.slice(8, 10)) - 1] += Number(t.amount || 0); });
    const total = byDay.reduce((a, b) => a + b, 0);
    const elapsed = month < today.slice(0, 7) ? days : month === today.slice(0, 7) ? Number(today.slice(8, 10)) : 0;
    const max = Math.max(0, ...byDay);
    const maxDay = max > 0 ? byDay.indexOf(max) + 1 : null;
    const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    return { days, byDay, total, elapsed, max, maxDay, offset, spend };
  }, [ownedTx, month, today]);
  const level = (v) => { if (!v || !info.max) return -1; const r = v / info.max; return r > 0.8 ? 4 : r > 0.55 ? 3 : r > 0.3 ? 2 : r > 0.12 ? 1 : 0; };
  const monthName = new Date(`${month}-01T12:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  const money = (v) => (hidden ? 'Rp •••' : shortRp(v));
  const dayTx = day ? info.spend.filter((t) => Number(t.occurred_on.slice(8, 10)) === day).sort((a, b) => b.amount - a.amount) : [];
  return <section className="surface cal-card" id="spending-calendar">
    <div className="panel-heading"><div><span className="eyebrow">SPENDING CALENDAR</span><h3>Which days cost the most</h3><p className="muted flow-sub">Darker = more spending (Kebutuhan + Keinginan). Tap a date to see it.</p></div></div>
    <div className="cal-nav"><button type="button" className="cal-arrow" aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft size={18} /></button><strong>{monthName}</strong><button type="button" className="cal-arrow" aria-label="Next month" onClick={() => shift(1)} disabled={month >= today.slice(0, 7)}><ChevronRight size={18} /></button></div>
    <div className="cal-stats">
      <div><span>Total spent</span><strong>{money(info.total)}</strong><small>{info.days} days</small></div>
      <div><span>Average / day</span><strong>{money(info.elapsed ? info.total / info.elapsed : 0)}</strong><small>{info.elapsed ? `over ${info.elapsed} days` : '—'}</small></div>
      <div><span>Biggest day</span><strong className="cal-bad">{info.maxDay ? money(info.max) : '—'}</strong><small>{info.maxDay ? new Date(`${month}-${pad(info.maxDay)}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—'}</small></div>
    </div>
    <div className="cal-grid" role="grid" aria-label={`Spending per day, ${monthName}`}>
      {DOW.map((d) => <div key={d} className="cal-dow">{d}</div>)}
      {Array.from({ length: info.offset }, (_, i) => <div key={'e' + i} />)}
      {info.byDay.map((v, i) => { const l = level(v); const d = i + 1; const isToday = `${month}-${pad(d)}` === today; const future = `${month}-${pad(d)}` > today;
        return <button type="button" key={d} disabled={future} className={`cal-day${isToday ? ' today' : ''}${day === d ? ' picked' : ''}${l >= 3 ? ' dark' : ''}`} style={l >= 0 ? { background: LEVELS[l] } : undefined}
          aria-label={`${d} ${monthName}: ${hidden ? 'hidden' : shortRp(v)}`} onClick={() => setDay(day === d ? null : d)}>{d}</button>; })}
    </div>
    <div className="cal-legend"><span>less</span>{LEVELS.map((c) => <i key={c} style={{ background: c }} />)}<span>more</span></div>
    {day && <div className="cal-detail"><div className="cal-detail-head"><strong>{new Date(`${month}-${pad(day)}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</strong><span>{money(info.byDay[day - 1])}</span><button type="button" className="cal-arrow small" aria-label="Close day" onClick={() => setDay(null)}><X size={14} /></button></div>
      {dayTx.length ? dayTx.map((t) => <div className="cal-tx" key={t.id}><span>{t.note || (labelFor ? labelFor(t) : t.subcategory)}<small>{t.subcategory || t.category}</small></span><strong>{hidden ? '•••' : shortRp(t.amount)}</strong></div>) : <p className="muted">No spending on this day.</p>}
    </div>}
  </section>;
}
