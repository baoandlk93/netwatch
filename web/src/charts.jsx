import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { LineChart, BarChart, SankeyChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { bytes, bps, dt, esc, pct } from './util.js';

echarts.use([LineChart, BarChart, SankeyChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]);

export const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function hexToRgba(color, alpha) {
  const m = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return color;
  let h = m[1];
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function Chart({ option, height = 240, onClick, label }) {
  const el = useRef();
  const c = useRef();
  const cb = useRef();
  cb.current = onClick;

  useEffect(() => {
    c.current = echarts.init(el.current);
    c.current.on('click', p => cb.current?.(p));
    const ro = new ResizeObserver(() => c.current?.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      c.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (c.current && option) c.current.setOption(option, true);
  }, [option]);

  return (
    <div
      ref={el}
      style={{ height, cursor: onClick ? 'pointer' : 'default' }}
      role="img"
      aria-label={label}
    />
  );
}

const tip = () => ({
  backgroundColor: css('--card'),
  borderColor: css('--line'),
  borderWidth: 1,
  padding: [8, 12],
  textStyle: { color: css('--ink'), fontSize: 12, fontFamily: '"Segoe UI", system-ui, sans-serif' },
  extraCssText: 'border-radius: 8px; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);'
});

const hm = (t, day) => new Date(t).toLocaleString(
  'vi-VN',
  day ? { day: '2-digit', month: '2-digit' } : { hour: '2-digit', minute: '2-digit', hour12: false }
);
const full = t => dt(t).slice(0, 11);

// Bước chia trục tròn số theo đơn vị (1024 cho byte, 1000 cho bit)
const step = (mx, k) => {
  let u = 1;
  while (mx / u >= k) u *= k;
  const r = mx / u / 4;
  return u * ([0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250].find(x => x >= r) || k);
};

export function inOut(rows = [], { type = 'line', unit = 'bytes', range = '1h', clickable = false } = {}) {
  const f = unit === 'bps' ? bps : bytes;
  const day = range === '30d';
  const ink = css('--mut');
  const lineCol = css('--line');
  const inCol = css('--in');
  const outCol = css('--out');

  const mk = (name, k, col) => {
    const base = {
      name,
      type,
      data: rows.map(r => [r.t, r[k]]),
      itemStyle: {
        color: col,
        ...(type === 'bar' && { borderRadius: [4, 4, 0, 0] })
      },
      emphasis: { focus: 'series' }
    };
    if (type === 'line') {
      return {
        ...base,
        smooth: 0.25,
        showSymbol: false,
        symbolSize: 6,
        lineStyle: { width: 2.2, color: col },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: hexToRgba(col, 0.22) },
            { offset: 1, color: hexToRgba(col, 0.01) }
          ])
        }
      };
    }
    return {
      ...base,
      barMaxWidth: 16,
      barGap: '18%'
    };
  };

  const mx = Math.max(1, ...rows.flatMap(r => [r.i, r.o]));
  const iv = step(mx, unit === 'bps' ? 1000 : 1024);
  const cat = type === 'bar';
  const s = [mk('Vào', 'i', inCol), mk('Ra', 'o', outCol)];
  if (cat) {
    s[0].data = rows.map(r => r.i);
    s[1].data = rows.map(r => r.o);
  }

  return {
    animation: false,
    grid: { left: 6, right: 14, top: 34, bottom: 4, containLabel: true },
    legend: {
      top: 0,
      left: 0,
      itemWidth: 10,
      itemHeight: 10,
      itemGap: 16,
      icon: 'roundRect',
      textStyle: { color: ink, fontSize: 12 }
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: {
        type: cat ? 'shadow' : 'line',
        shadowStyle: { color: hexToRgba(inCol, 0.07) },
        lineStyle: { color: lineCol, type: 'dashed' }
      },
      ...tip(),
      formatter: params => {
        if (!params?.length) return '';
        const t = cat ? rows[params[0].dataIndex]?.t : params[0].value[0];
        const vals = params.map(x => Number(cat ? x.value : x.value[1]) || 0);
        const total = vals.reduce((a, b) => a + b, 0);
        const lines = params.map(
          (x, idx) => `<div style="display:flex;justify-content:space-between;gap:16px;margin-top:3px"><span>${x.marker}${esc(x.seriesName)}</span><b style="font-variant-numeric:tabular-nums">${f(vals[idx])}</b></div>`
        );
        const hint = clickable ? `<div style="margin-top:6px;padding-top:4px;border-top:1px solid ${lineCol};color:${ink};font-size:11px">Bấm vào cột để xem nhật ký khung giờ này</div>` : '';
        return `<div style="font-weight:600;margin-bottom:4px">${esc(full(t))}</div>${lines.join('')}<div style="display:flex;justify-content:space-between;gap:16px;margin-top:5px;padding-top:4px;border-top:1px solid ${lineCol};color:${ink}"><span>Tổng</span><b style="color:${css('--ink')};font-variant-numeric:tabular-nums">${f(total)}</b></div>${hint}`;
      }
    },
    xAxis: {
      type: cat ? 'category' : 'time',
      data: cat ? rows.map(r => (range === '7d' ? full(r.t) : hm(r.t, day))) : undefined,
      axisLabel: { color: ink, fontSize: 11, hideOverlap: true, ...(!cat && { formatter: v => hm(v) }) },
      axisLine: { lineStyle: { color: lineCol } },
      axisTick: { show: false },
      splitLine: { show: false }
    },
    yAxis: {
      type: 'value',
      min: 0,
      interval: iv,
      max: Math.ceil(mx / iv) * iv,
      axisLabel: { color: ink, fontSize: 11, formatter: f },
      splitLine: { lineStyle: { color: lineCol, type: 'dashed' } }
    },
    series: s
  };
}

export function sankey(links, dir, dark = false) {
  const ids = [...new Set(links.flatMap(l => [l.s, l.t]))];
  const tot = {};
  let grand = 0;
  links.forEach(l => {
    if (l.s[0] === 'v') {
      tot[l.s] = (tot[l.s] || 0) + l.v;
      tot[l.t] = (tot[l.t] || 0) + l.v;
      grand += l.v;
    } else {
      tot[l.t] = (tot[l.t] || 0) + l.v;
    }
  });

  const nodeColor = id => {
    if (id.startsWith('v:')) return dark ? '#60a5fa' : '#2563eb';
    if (id.startsWith('a:')) return dark ? '#2dd4bf' : '#0d9488';
    return dark ? '#fb923c' : '#ea580c';
  };
  const edgeCol = css(dir === 'in' ? '--in' : '--out');

  return {
    animation: false,
    tooltip: {
      ...tip(),
      formatter: p => {
        if (p.dataType === 'edge') {
          return `<div style="font-weight:600;margin-bottom:3px">${esc(p.data.source.slice(2))} → ${esc(p.data.target.slice(2))}</div><b>${bytes(p.value)}</b> <span style="color:${css('--mut')}">(${pct(p.value, grand)})</span>`;
        }
        return `<div style="font-weight:600;margin-bottom:3px">${esc(p.name.slice(2))}</div><b>${bytes(tot[p.name])}</b> <span style="color:${css('--mut')}">(${pct(tot[p.name], grand)})</span>`;
      }
    },
    series: [
      {
        type: 'sankey',
        left: 8,
        right: 175,
        top: 8,
        bottom: 8,
        nodeWidth: 12,
        nodeGap: 14,
        draggable: false,
        emphasis: { focus: 'adjacency' },
        data: ids.map(name => ({
          name,
          itemStyle: { color: nodeColor(name), borderWidth: 0, borderRadius: 3 }
        })),
        links: links.map(l => ({ source: l.s, target: l.t, value: l.v })),
        lineStyle: { color: edgeCol, opacity: dark ? 0.34 : 0.26, curveness: 0.5 },
        label: {
          color: css('--ink'),
          fontSize: 12,
          formatter: p => `${p.name.slice(2)}  ${bytes(tot[p.name])}`
        }
      }
    ]
  };
}
