import Fastify from 'fastify'; import fstatic from '@fastify/static';
import path from 'node:path'; import fs from 'node:fs'; import { parentPort } from 'node:worker_threads';
import { openDb, tx } from './db.js'; import { isIp } from './lib.js'; import { makeAuth } from './auth.js'; import { startLan, lanNames } from './lan.js'; import { ownerOf } from './domains.js'; import { blockRoutes } from './blocks.js';
const RANGE = { '1h': [36e5, 6e4], '6h': [216e5, 3e5], '24h': [864e5, 36e5], '7d': [6048e5, 216e5], '30d': [2592e6, 864e5] };
export async function startApi({ dbFile, root, demo, cfg }) {
  const db = openDb(dbFile), port = cfg.web?.port || 3000, app = Fastify({ logger: false, bodyLimit: 2_000_000 });
  const cache = new Map(), P = s => { let q = cache.get(s); if (!q) cache.set(s, q = db.prepare(s)); return q; };
  const okHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]), lan = !demo && cfg.web?.lan === true, lanHost = cfg.syslog?.bind;
  if (lan) for (const h of [lanHost, ...lanNames()]) okHosts.add(`${h}:${port}`);
  // Chỉ nhận yêu cầu từ chính trang này (chặn DNS rebinding và CSRF)
  app.addHook('onRequest', async (q, r) => {
    if (!okHosts.has(q.headers.host)) return r.code(403).send({ error: 'Host không được phép' });
    const o = q.headers.origin; if (o && !okHosts.has(o.replace(/^https?:\/\//, ''))) return r.code(403).send({ error: 'Origin không được phép' });
    r.headers({ 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'" });
  });
  const auth = makeAuth(app, db, { demo, hospital: cfg.hospital || 'Bệnh viện', log: m => parentPort.postMessage(m) });
  const rg = q => { const k = RANGE[q.range] ? q.range : '24h', [span, step] = RANGE[k], now = Date.now(), t = k === '1h' || k === '6h' ? 'agg_min' : 'agg_hour', u = t === 'agg_min' ? 6e4 : 36e5; return { t, step, now, from: Math.floor((now - span) / u) * u + (k === '1h' || k === '6h' ? 0 : u) }; };
  const hourFrom = q => Math.floor((Date.now() - RANGE[RANGE[q.range] ? q.range : '24h'][0]) / 36e5) * 36e5; // dom_hour chỉ có mốc giờ
  // Mốc ngày/6 giờ theo giờ địa phương
  const off = -new Date().getTimezoneOffset() * 6e4;
  const series = (x, where = '', args = []) => {
    const rows = P(`SELECT (ts+${off})/${x.step} b,sum(bi) i,sum(bo) o,sum(bl) l,sum(n) n,sum(d) d FROM ${x.t} WHERE ts>=? ${where} GROUP BY b`).all(x.from, ...args), m = new Map(rows.map(r => [r.b, r])), out = [];
    for (let b = Math.floor((x.from + off) / x.step); b <= Math.floor((x.now + off) / x.step); b++) { const r = m.get(b); out.push({ t: b * x.step - off, i: r?.i || 0, o: r?.o || 0, l: r?.l || 0, n: r?.n || 0, d: r?.d || 0 }); }
    return out;
  };
  const stat = k => { const r = P('SELECT v FROM stat WHERE k=?').get(k); return r ? JSON.parse(r.v) : null; };
  const HN = `(CASE WHEN h.name<>'' THEN h.name ELSE ifnull(h.auto_name,'') END)`;

  app.get('/api/meta', async () => ({ demo, hospital: cfg.hospital || 'Bệnh viện', vlans: (cfg.vlans || []).map(v => v.name), ifaces: cfg.snmp.devices.flatMap(d => d.interfaces || []), flowDays: cfg.retention?.flowDays ?? 30 }));
  app.get('/api/summary', async q => {
    const x = rg(q.query), top = (c, w = '', ord = 'b') => P(`SELECT ${c} k,sum(bi) i,sum(bo) o,sum(bi+bo) b,sum(n) n FROM ${x.t} WHERE ts>=? AND dir<>'internal' ${w} GROUP BY k HAVING b>0 ORDER BY ${ord} DESC LIMIT 8`).all(x.from);
    return { total: P(`SELECT ifnull(sum(bi),0) i,ifnull(sum(bo),0) o,ifnull(sum(bl),0) l,ifnull(sum(n),0) n,ifnull(sum(d),0) d FROM ${x.t} WHERE ts>=?`).get(x.from), series: series(x),
      hosts: P(`SELECT a.*,${HN} name,ifnull(h.dept,'') dept FROM (SELECT host k,sum(bi) i,sum(bo) o,sum(bi+bo) b FROM ${x.t} WHERE ts>=? AND dir<>'internal' GROUP BY host HAVING b>0 ORDER BY b DESC LIMIT 8) a LEFT JOIN hosts h ON h.ip=a.k ORDER BY b DESC`).all(x.from),
      apps: top('app'), peers: top('peer'), openAlerts: P('SELECT count(*) c FROM alerts WHERE acked=0').get().c };
  });
  app.get('/api/snmp', async q => { const min = Math.min(Math.max(+q.query.minutes || 30, 5), 43200), b = Math.max(1, Math.round(min / 240 * 60)) * 1000;
    return P(`SELECT iface,ts/${b}*${b} t,round(avg(in_bps)) i,round(avg(out_bps)) o FROM snmp WHERE ts>? GROUP BY iface,t ORDER BY t`).all(Date.now() - min * 6e4); });
  app.get('/api/topology', async q => { const x = rg(q.query); return {
    vlans: P(`SELECT vlan,sum(bi) i,sum(bo) o,sum(bl) l,sum(CASE WHEN dir<>'in' THEN d ELSE 0 END) d,count(DISTINCT host) h FROM ${x.t} WHERE ts>=? AND NOT(dir='in' AND n=0) GROUP BY vlan`).all(x.from),
    internal: P(`SELECT vlan a,peer b,sum(bl) l,sum(n) n,sum(d) d FROM ${x.t} WHERE ts>=? AND dir='internal' AND vlan<>peer GROUP BY a,b ORDER BY l DESC LIMIT 60`).all(x.from),
    blockedIn: P(`SELECT ifnull(sum(d),0) d FROM ${x.t} WHERE ts>=? AND dir='in'`).get(x.from).d,
    alerts: P(`SELECT host,count(*) c FROM alerts WHERE acked=0 AND host<>'' GROUP BY host`).all().map(r => ({ ...r, vlan: P('SELECT vlan FROM agg_hour WHERE host=? ORDER BY ts DESC LIMIT 1').get(r.host)?.vlan })) }; });
  app.get('/api/sankey', async q => { const x = rg(q.query), d = q.query.dir === 'in' ? 'bi' : 'bo';
    const rows = P(`SELECT vlan,app,peer,sum(${d}) v FROM ${x.t} WHERE ts>=? AND dir<>'internal' GROUP BY vlan,app,peer HAVING v>0`).all(x.from);
    const rank = (k, n) => { const m = {}; rows.forEach(r => m[r[k]] = (m[r[k]] || 0) + r.v); return new Set(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n).map(e => e[0])); };
    const A = rank('app', 8), C = rank('peer', 6), V = rank('vlan', 12), L = {};
    const add = (s, t, v) => { const k = s + '\u0001' + t; L[k] = (L[k] || 0) + v; };
    for (const r of rows) { const v = 'v:' + (V.has(r.vlan) ? r.vlan : 'VLAN khác'), a = 'a:' + (A.has(r.app) ? r.app : 'Ứng dụng khác'), c = 'c:' + (C.has(r.peer) ? r.peer : 'Nơi khác'); add(v, a, r.v); add(a, c, r.v); }
    return Object.entries(L).map(([k, v]) => { const [s, t] = k.split('\u0001'); return { s, t, v }; }); });

  const flowQ = q => {
    const w = [], a = [], from = +q.from || Date.now() - 36e5, to = +q.to || Date.now() + 6e4; w.push('f.ts>=? AND f.ts<=?'); a.push(from, to);
    if (q.ip) { if (isIp(q.ip)) { w.push('(f.host=? OR f.peer=?)'); a.push(q.ip, q.ip); } else { w.push(`f.host IN(SELECT ip FROM hosts WHERE name LIKE ? OR auto_name LIKE ? OR dept LIKE ?)`); const s = `%${q.ip}%`; a.push(s, s, s); } }
    for (const [k, c] of [['vlan', 'f.vlan'], ['dir', 'f.dir']]) if (q[k]) { w.push(c + '=?'); a.push(q[k]); }
    if (q.app) { w.push('f.app LIKE ?'); a.push(`%${q.app}%`); }
    if (q.domain) { w.push('f.domain LIKE ?'); a.push(`%${String(q.domain).trim().toLowerCase()}%`); }
    if (q.port) { w.push('f.dst_port=?'); a.push(+q.port || 0); }
    if (q.action) { w.push('f.denied=?'); a.push(q.action === 'deny' ? 1 : 0); }
    return { w: w.join(' AND '), a };
  };
  const FCOL = `f.id,f.ts,f.dir,f.host,f.vlan,f.peer,f.peer_label,f.src_ip,f.src_port,f.dst_ip,f.dst_port,f.app,f.service,f.proto,f.denied,f.policy,f.duration,f.first_ts,f.src_if,f.dst_if,f.bi,f.bo,f.bl,f.closed,f.domain,f.domain_src,${HN} name,ifnull(h.dept,'') dept`;
  app.get('/api/flows', async q => { const { w, a } = flowQ(q.query); let c = '';
    if (q.query.cursor) { const [t, i] = String(q.query.cursor).split('_').map(Number); c = ' AND (f.ts,f.id)<(?,?)'; a.push(t || 0, i || 0); }
    const r = P(`SELECT ${FCOL} FROM flows f LEFT JOIN hosts h ON h.ip=f.host WHERE ${w}${c} ORDER BY f.ts DESC,f.id DESC LIMIT 201`).all(...a), more = r.length > 200; if (more) r.pop();
    return { rows: r, next: more ? `${r.at(-1).ts}_${r.at(-1).id}` : null }; });
  app.get('/api/flows.csv', async (q, r) => { const { w, a } = flowQ(q.query);
    // Tên ứng dụng/máy đến từ mạng: chặn công thức Excel
    const c = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }, L = { in: 'Vào', out: 'Ra', internal: 'Nội bộ' };
    const out = ['\uFEFF' + ['Thời gian', 'Chiều', 'Máy nội bộ', 'Tên máy', 'Khoa/Phòng', 'VLAN', 'Đối tác', 'Tên miền', 'Quốc gia/VLAN đích', 'Cổng đích', 'Giao thức', 'Ứng dụng', 'Kết quả', 'Policy', 'Giây', 'Byte vào', 'Byte ra', 'Byte nội bộ'].map(c).join(',')];
    for (const f of db.prepare(`SELECT ${FCOL} FROM flows f LEFT JOIN hosts h ON h.ip=f.host WHERE ${w} ORDER BY f.ts DESC LIMIT 100000`).iterate(...a))
      out.push([new Date(f.ts).toLocaleString('sv-SE'), L[f.dir], f.host, f.name, f.dept, f.vlan, f.peer, f.domain, f.peer_label, f.dst_port, f.proto, f.app, f.denied ? 'Chặn' : 'Cho phép', f.policy, f.duration, f.bi, f.bo, f.bl].map(c).join(','));
    return r.header('Content-Disposition', 'attachment; filename="nhat-ky-ket-noi.csv"').type('text/csv; charset=utf-8').send(out.join('\r\n')); });

  app.get('/api/hosts', async q => { const x = rg(q.query); return P(`SELECT ifnull(a.host,h.ip) ip,h.name,h.dept,h.note,h.auto_name,h.last_ts,ifnull(a.vlan,'') vlan,ifnull(a.i,0) i,ifnull(a.o,0) o,ifnull(a.l,0) l,ifnull(a.d,0) d,ifnull(a.n,0) n
      FROM hosts h LEFT JOIN (SELECT host,max(vlan) vlan,sum(bi) i,sum(bo) o,sum(bl) l,sum(d) d,sum(n) n FROM ${x.t} WHERE ts>=? GROUP BY host) a ON a.host=h.ip ORDER BY i+o DESC LIMIT 5000`).all(x.from); });
  app.get('/api/hosts/:ip', async q => { const x = rg(q.query), ip = q.params.ip, top = c => P(`SELECT ${c} k,sum(bi) i,sum(bo) o,sum(bi+bo+bl) b FROM ${x.t} WHERE host=? AND ts>=? GROUP BY k HAVING b>0 ORDER BY b DESC LIMIT 8`).all(ip, x.from);
    return { host: P('SELECT * FROM hosts WHERE ip=?').get(ip) || { ip }, series: series(x, 'AND host=?', [ip]), apps: top('app'), dest: top('peer'), sites: P('SELECT site k,sum(bi) i,sum(bo) o,sum(bi+bo) b FROM dom_hour WHERE host=? AND ts>=? GROUP BY site HAVING b>0 ORDER BY b DESC LIMIT 10').all(ip, hourFrom(q.query)).map(r => ({ ...r, owner: ownerOf(r.k) })), alerts: P('SELECT * FROM alerts WHERE host=? ORDER BY last_ts DESC LIMIT 10').all(ip),
      peers: P(`SELECT peer k,peer_label c,sum(bi) i,sum(bo) o,sum(bl) l,sum(bi+bo+bl) b FROM flows WHERE host=? AND ts>=? GROUP BY peer ORDER BY b DESC LIMIT 10`).all(ip, x.from) }; });
  const up = db.prepare('INSERT INTO hosts(ip,name,dept,note) VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET name=excluded.name,dept=excluded.dept,note=excluded.note'), S = v => String(v ?? '').trim().slice(0, 200);
  app.put('/api/hosts/:ip', async (q, r) => { if (!isIp(q.params.ip)) return r.code(400).send({ error: 'IP không hợp lệ' }); const b = q.body || {}; up.run(q.params.ip, S(b.name), S(b.dept), S(b.note)); auth.audit(q, `Sửa thông tin máy ${q.params.ip}`); return { ok: true }; });
  app.post('/api/hosts/import', async q => { const bad = []; let n = 0; tx(db, () => { String(q.body?.text || '').split(/\r?\n/).forEach((l, i) => { if (!l.trim()) return; const c = l.split(l.includes('\t') ? '\t' : l.includes(';') ? ';' : ',').map(v => v.trim().replace(/^"|"$/g, '')); if (!isIp(c[0])) { bad.push(i + 1); return; } up.run(c[0], S(c[1]), S(c[2]), S(c[3])); n++; }); }); auth.audit(q, `Nhập danh sách ${n} máy`); return { n, bad }; });

  // Trang web của một máy, và từng khung giờ máy đó vào một trang
  app.get('/api/hosts/:ip/sites', async q => { const from = hourFrom(q.query), ip = q.params.ip, s = String(q.query.q || '').trim().toLowerCase();
    return { host: P(`SELECT h.ip,${HN} name,h.dept FROM hosts h WHERE h.ip=?`).get(ip) || { ip, name: '', dept: '' }, from,
      total: P("SELECT ifnull(sum(bi+bo),0) b FROM agg_hour WHERE host=? AND ts>=? AND dir='out'").get(ip, from).b, known: P('SELECT ifnull(sum(bi+bo),0) b FROM dom_hour WHERE host=? AND ts>=?').get(ip, from).b,
      rows: P(`SELECT site k,count(DISTINCT domain) c,sum(bi) i,sum(bo) o,sum(n) n,sum(d+dq) d,sum(q) q,min(ts) f,max(ts) l FROM dom_hour WHERE host=? AND ts>=? AND (?='' OR domain LIKE '%'||?||'%') GROUP BY site ORDER BY sum(bi+bo) DESC,n DESC,q DESC LIMIT 1000`).all(ip, from, s, s).map(r => ({ ...r, owner: ownerOf(r.k) })) }; });
  app.get('/api/hosts/:ip/sites/:site', async q => { const a = [q.params.ip, hourFrom(q.query), q.params.site]; return {
    domains: P('SELECT domain k,sum(bi) i,sum(bo) o,sum(n) n,sum(d+dq) d,sum(q) q,min(ts) f,max(ts) l FROM dom_hour WHERE host=? AND ts>=? AND site=? GROUP BY domain ORDER BY sum(bi+bo) DESC,n DESC,q DESC LIMIT 200').all(...a),
    hours: P('SELECT ts t,sum(bi) i,sum(bo) o,sum(n) n,sum(d+dq) d,sum(q) q FROM dom_hour WHERE host=? AND ts>=? AND site=? GROUP BY ts ORDER BY ts DESC').all(...a) }; });

  // Trang web dùng nhiều nhất cho trang Tổng quan. Giữ kết quả 30 giây vì phải cộng toàn bộ tên miền
  const topMemo = new Map();
  app.get('/api/top-sites', async q => { const k = RANGE[q.query.range] ? q.query.range : '24h', m = topMemo.get(k); if (m && Date.now() - m.at < 30_000) return m.v;
    const from = hourFrom({ range: k }), all = P('SELECT site k,count(DISTINCT host) h,sum(bi) i,sum(bo) o,sum(bi+bo) b,sum(n) n,sum(d+dq) d FROM dom_hour WHERE ts>=? GROUP BY site').all(from);
    const top = c => all.filter(r => r[c] > 0).sort((x, y) => y[c] - x[c] || y.b - x.b).slice(0, 10), by = { b: top('b'), n: top('n'), h: top('h') }, pick = [...new Set(Object.values(by).flat())], best = new Map();
    if (pick.length) for (const r of db.prepare(`SELECT a.*,${HN} name FROM (SELECT site,host,sum(bi+bo) b,sum(n) n FROM dom_hour WHERE ts>=? AND site IN(${pick.map(() => '?').join(',')}) GROUP BY site,host) a LEFT JOIN hosts h ON h.ip=a.host ORDER BY a.b DESC,a.n DESC`).iterate(from, ...pick.map(r => r.k))) if (!best.has(r.site)) best.set(r.site, { ip: r.host, name: r.name || '', b: r.b });
    for (const r of pick) Object.assign(r, { owner: ownerOf(r.k), top: best.get(r.k) });
    const v = { from, sites: all.length, known: all.reduce((s, r) => s + r.b, 0), total: P("SELECT ifnull(sum(bi+bo),0) b FROM agg_hour WHERE ts>=? AND dir='out'").get(from).b, by };
    topMemo.set(k, { at: Date.now(), v }); return v; });

  // Trang web: gộp theo tên miền chính, bấm vào xem từng tên miền con và máy truy cập
  app.get('/api/domains', async q => { const from = hourFrom(q.query), s = String(q.query.q || '').trim().toLowerCase(), c = stat('collector');
    return { total: c?.domainLogs || 0, last: c?.lastDomainLog || 0, rows: P(`SELECT site k,count(DISTINCT domain) c,count(DISTINCT host) h,sum(bi) i,sum(bo) o,sum(n) n,sum(d+dq) d,sum(q) q,min(ts) f,max(ts) l FROM dom_hour WHERE ts>=? AND (?='' OR domain LIKE '%'||?||'%') GROUP BY site ORDER BY sum(bi+bo) DESC,n DESC,q DESC LIMIT 1000`).all(from, s, s).map(r => ({ ...r, owner: ownerOf(r.k) })) }; });
  app.get('/api/domains/:site', async q => { const from = hourFrom(q.query), k = q.params.site; return {
    domains: P('SELECT domain k,count(DISTINCT host) h,sum(bi) i,sum(bo) o,sum(n) n,sum(d+dq) d,sum(q) q FROM dom_hour WHERE site=? AND ts>=? GROUP BY domain ORDER BY sum(bi+bo) DESC,n DESC,q DESC LIMIT 200').all(k, from),
    hosts: P(`SELECT a.*,${HN} name,ifnull(h.dept,'') dept FROM (SELECT host k,sum(bi) i,sum(bo) o,sum(n) n,sum(d+dq) d,sum(q) q FROM dom_hour WHERE site=? AND ts>=? GROUP BY host ORDER BY sum(bi+bo) DESC,n DESC,q DESC LIMIT 50) a LEFT JOIN hosts h ON h.ip=a.k`).all(k, from) }; });
  blockRoutes(app, db, { cfg, demo, audit: auth.audit, log: m => parentPort.postMessage(m) });

  app.get('/api/alerts', async q => P(`SELECT * FROM alerts ${q.query.all ? '' : 'WHERE acked=0'} ORDER BY last_ts DESC LIMIT 500`).all());
  app.post('/api/alerts/:id/ack', async q => { P('UPDATE alerts SET acked=1 WHERE id=?').run(+q.params.id || 0); auth.audit(q, `Xác nhận cảnh báo #${+q.params.id || 0}`); return { ok: true }; });
  app.get('/api/system', async () => { const from = Math.floor((Date.now() - 864e5) / 36e5) * 36e5 + 36e5, sz = f => { try { return fs.statSync(f).size; } catch { return 0; } };
    const wan = cfg.snmp.devices.flatMap(d => d.interfaces || []).filter(i => i.role === 'wan').map(i => i.label), oldest = P('SELECT min(ts) t FROM agg_hour').get().t;
    const s = wan.length ? P(`SELECT sum(in_bps*dt)/8 i,sum(out_bps*dt)/8 o,min(ts) t FROM snmp WHERE ts>=? AND iface IN(${wan.map(() => '?').join(',')})`).get(from, ...wan) : null;
    return { now: Date.now(), collector: stat('collector'), snmp: stat('snmp'), gauges: P('SELECT * FROM gauge').all(), dbBytes: sz(dbFile) + sz(dbFile + '-wal'), oldest, flowsDay: P('SELECT count(*) c FROM flows WHERE ts>?').get(Date.now() - 864e5).c,
      compare: { log: P(`SELECT ifnull(sum(bi),0) i,ifnull(sum(bo),0) o FROM agg_hour WHERE ts>=?`).get(from), snmp: s?.t ? s : null } }; });

  const clients = new Map();
  app.get('/api/stream', (q, r) => { r.hijack(); r.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }); r.raw.write(':ok\n\n'); clients.set(r.raw, q); r.raw.on('close', () => clients.delete(r.raw)); });
  parentPort.on('message', m => { const s = `data: ${JSON.stringify(m)}\n\n`; for (const [c, q] of clients) if (m.type === 'tick' && !auth.alive(q)) c.end(); else c.write(s); });
  app.setErrorHandler((e, q, r) => { if (!e.statusCode) parentPort.postMessage('API lỗi: ' + q.url.split('?')[0] + ' ' + e.message); r.code(e.statusCode || 500).send({ error: e.statusCode ? e.message : 'Lỗi máy chủ, xem data/netwatch.log' }); });
  await app.register(fstatic, { root: path.join(__dirname, 'public') });
  await app.listen({ host: '127.0.0.1', port }).catch(e => { parentPort.postMessage(`Không mở được cổng ${port}: ${e.message}`); throw e; });
  if (lan) startLan((q, r) => app.routing(q, r), { host: lanHost, port, allow: cfg.web.lanAllow, dir: path.dirname(dbFile) }, m => parentPort.postMessage(m));
  parentPort.postMessage(`Giao diện: http://127.0.0.1:${port}`);
}
