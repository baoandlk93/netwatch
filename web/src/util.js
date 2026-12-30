import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export const bytes = b => {
  b = Number(b) || 0;
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < 4) {
    b /= 1024;
    i++;
  }
  return (i && b < 100 ? b.toFixed(1) : Math.round(b)).toString().replace('.', ',') + ' ' + u[i];
};

export const bps = b => {
  b = Number(b) || 0;
  const u = ['bps', 'Kbps', 'Mbps', 'Gbps'];
  let i = 0;
  while (b >= 1000 && i < 3) {
    b /= 1000;
    i++;
  }
  return (i && b < 100 ? b.toFixed(1) : Math.round(b)).toString().replace('.', ',') + ' ' + u[i];
};

export const int = n => (Number(n) || 0).toLocaleString('vi-VN');

const p2 = n => String(n).padStart(2, '0');

export const dt = t => {
  if (!t) return '–';
  const d = new Date(t);
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
};

// Mốc giờ tròn của bảng thống kê tên miền, vd. "30/12, 08:00–09:00"
export const hourSpan = t => {
  const d = new Date(t);
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}, ${p2(d.getHours())}:00–${p2((d.getHours() + 1) % 24)}:00`;
};

export const timeShort = t => {
  if (!t) return '–';
  const d = new Date(t);
  return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
};

export const relTime = t => {
  if (!t) return '–';
  const sec = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (sec < 10) return 'vừa xong';
  if (sec < 60) return `${sec} giây trước`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} phút trước`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} giờ trước`;
  const day = Math.floor(hr / 24);
  return `${day} ngày trước`;
};

export const dur = s => {
  s = Math.max(0, Math.round(Number(s) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60), rs = s % 60;
  if (m < 60) return rs ? `${m}p ${rs}s` : `${m}p`;
  const h = Math.floor(m / 60), rm = m % 60;
  return rm ? `${h}g ${rm}p` : `${h}g`;
};

export const pct = (part, total) => {
  if (!total) return '0%';
  const v = (part / total) * 100;
  return (v > 0 && v < 1 ? '<1' : Math.round(v)) + '%';
};

export const RANGE_MS = { '1h': 36e5, '6h': 216e5, '24h': 864e5, '7d': 6048e5, '30d': 2592e6 };

export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export const DIR = { in: 'Vào', out: 'Ra', internal: 'Nội bộ' };

// Người đang đăng nhập. Nút sửa chỉ hiện với quản trị; máy chủ vẫn kiểm tra lại quyền
export const AuthCtx = createContext(null);
export const useAdmin = () => useContext(AuthCtx)?.role === 'admin';

export const api = async (u, o) => {
  const r = await fetch('/api/' + u, o && {
    ...o,
    headers: o.body ? { 'Content-Type': 'application/json' } : {}
  });
  if (r.status === 401 && u !== 'login') location.reload(); // hết phiên: về trang đăng nhập
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};

export const qs = o => new URLSearchParams(
  Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')
).toString();

// Tải lại định kỳ, giữ dữ liệu cũ khi đang làm mới
export function useApi(url, every = 0) {
  const [s, set] = useState({ loading: Boolean(url), refreshing: false });
  const n = useRef(0);

  const load = useCallback(() => {
    if (!url) {
      set({ loading: false, refreshing: false });
      return;
    }
    const k = ++n.current;
    set(p => ({ ...p, loading: !p.data || p.url !== url, refreshing: Boolean(p.data && p.url === url) }));
    api(url).then(
      data => k === n.current && set({ data, url, error: undefined, loading: false, refreshing: false, updatedAt: Date.now() }),
      e => k === n.current && set(p => ({ ...p, error: e.message, loading: false, refreshing: false }))
    );
  }, [url]);

  useEffect(() => {
    load();
    if (!every || !url) return;
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, every);
    return () => clearInterval(t);
  }, [url, every, load]);

  return { ...s, reload: load };
}

const subs = new Set();
const statusSubs = new Set();
let es;
let streamOnline = false;

function ensureStream() {
  if (es) return;
  es = new EventSource('/api/stream');
  es.onopen = () => {
    streamOnline = true;
    statusSubs.forEach(fn => fn(true));
  };
  es.onerror = () => {
    streamOnline = false;
    statusSubs.forEach(fn => fn(false));
  };
  es.onmessage = e => {
    streamOnline = true;
    statusSubs.forEach(fn => fn(true));
    try {
      const m = JSON.parse(e.data);
      subs.forEach(s => s(m));
    } catch { /* ignore malformed SSE payload */ }
  };
}

export function useStream(fn) {
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => {
    ensureStream();
    const h = m => f.current?.(m);
    subs.add(h);
    return () => subs.delete(h);
  }, []);
}

export function useStreamStatus() {
  const [online, setOnline] = useState(streamOnline);
  useEffect(() => {
    ensureStream();
    setOnline(streamOnline);
    statusSubs.add(setOnline);
    return () => statusSubs.delete(setOnline);
  }, []);
  return online;
}
