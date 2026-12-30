// Danh sách chặn. NetWatch không tự chặn được: FortiGate tải danh sách này (external threat feed) và thực thi.
import http from 'node:http'; import { isIPv4, isIPv6 } from 'node:net';
import { siteOf } from './domains.js';
const num = ip => ip.split('.').reduce((n, x) => n * 256 + +x, 0);
export const ipStr = n => [n / 2 ** 24, n / 2 ** 16, n / 2 ** 8, n].map(x => Math.floor(x) % 256).join('.');
// Các dải không bao giờ được chặn: mạng nội bộ, loopback, multicast...
const RESERVED = ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16', '224.0.0.0/3'].map(c => ipRange(c));
const MAX = 2 ** 24; // rộng nhất là /8

function ipRange(s) {
  let m;
  if (isIPv4(s)) return [num(s), num(s)];
  if ((m = /^([\d.]+)\/(\d{1,2})$/.exec(s)) && isIPv4(m[1]) && +m[2] <= 32) { const size = 2 ** (32 - m[2]), lo = Math.floor(num(m[1]) / size) * size; return [lo, lo + size - 1]; }
  if ((m = /^([\d.]+)\s*[-–]\s*([\d.]+)$/.exec(s)) && isIPv4(m[1]) && isIPv4(m[2])) return [num(m[1]), num(m[2])];
  return null;
}
const overlap = (a, b) => a[0] <= b[1] && b[0] <= a[1];

// Đọc một dòng người dùng nhập → { type, value, lo, hi } hoặc { error }
export function parseTarget(raw, protect = []) {
  let s = String(raw || '').trim().toLowerCase();
  if (!s) return { error: 'Chưa nhập gì' };
  if (s.length > 2000) return { error: 'Quá dài' };
  const bare = s.replace(/^\[|\]$/g, '').split('/')[0];
  if (isIPv6(bare)) return { error: 'Chưa hỗ trợ IPv6' };
  if (/^[\d.]+$/.test(s) || /^[\d.]+\s*[-–]\s*[\d.]+$/.test(s) || /^[\d.]+\/\d+$/.test(s)) {
    const r = ipRange(s);
    if (!r) return { error: 'IP hoặc dải IP không hợp lệ' };
    if (r[0] > r[1]) return { error: 'IP đầu phải nhỏ hơn IP cuối' };
    if (RESERVED.some(x => overlap(x, r))) return { error: 'Trùng dải mạng nội bộ hoặc dải đặc biệt, không được chặn' };
    if (r[1] - r[0] + 1 > MAX) return { error: 'Dải quá rộng, tối đa /8' };
    const hit = protect.find(p => { const x = ipRange(p); return x && overlap(x, r); });
    if (hit) return { error: `Trùng ${hit} trong danh sách không được chặn (blocking.protect)` };
    const size = r[1] - r[0] + 1, bits = 32 - Math.log2(size);
    const value = size === 1 ? ipStr(r[0]) : Number.isInteger(bits) && r[0] % size === 0 ? `${ipStr(r[0])}/${bits}` : `${ipStr(r[0])}-${ipStr(r[1])}`;
    return { type: 'ip', value, lo: r[0], hi: r[1] };
  }
  // Cho phép dán nguyên đường link; luôn chặn cả tên miền chứ không chặn riêng một đường dẫn
  let host; try { host = new URL(/^[a-z][a-z\d+.-]*:\/\//.test(s) ? s : 'http://' + s.replace(/^\*\./, '')).hostname; } catch { return { error: 'Không phải IP, dải IP hoặc tên miền' }; }
  if (isIPv4(host)) return parseTarget(host, protect);
  host = host.replace(/\.$/, '').replace(/^www\./, '');
  if (host.length > 253 || !/^([a-z\d_]([a-z\d_-]{0,61}[a-z\d])?\.)+[a-z\d-]{2,63}$/.test(host)) return { error: 'Tên miền không hợp lệ' };
  if (!siteOf(host)) return { error: 'Không phải tên miền Internet, hoặc là đuôi chung như com.vn' };
  const hit = protect.map(p => String(p).toLowerCase()).find(p => p === host || p.endsWith('.' + host) || host.endsWith('.' + p));
  if (hit) return { error: `Trùng ${hit} trong danh sách không được chặn (blocking.protect)` };
  return { type: 'domain', value: host, lo: null, hi: null };
}
export function matcher(b) {
  if (b.type === 'ip') return r => { if (!isIPv4(r.peer || '')) return false; const n = num(r.peer); return n >= b.lo && n <= b.hi; };
  return r => r.domain === b.value || (r.domain || '').endsWith('.' + b.value);
}

// Luôn có một dòng giữ chỗ (IP/tên miền dành cho tài liệu) để gỡ mục cuối cùng thì FortiGate vẫn nhận được danh sách hợp lệ
export function feedText(db, type) {
  const v = db.prepare('SELECT value FROM blocks WHERE type=? AND enabled=1 ORDER BY id').all(type).map(r => r.value);
  const out = type === 'ip' ? ['192.0.2.1', ...v] : ['netwatch-placeholder.example.com', ...v.flatMap(d => [d, '*.' + d])];
  return out.join('\n') + '\n';
}

export function startFeed(db, { host, port, allow }, log) {
  const ok = new Set(allow), FILES = { '/ip.txt': 'ip', '/domain.txt': 'domain' };
  const save = db.prepare('INSERT INTO stat VALUES(?,?) ON CONFLICT DO UPDATE SET v=excluded.v'), applied = db.prepare('UPDATE blocks SET applied_ts=? WHERE type=? AND applied_ts IS NULL');
  let stopped = false, srv;
  const listen = () => {
    srv = http.createServer((q, r) => {
      const type = FILES[(q.url || '').split('?')[0]], ip = (q.socket.remoteAddress || '').replace(/^::ffff:/, '');
      if (!ok.has(ip)) return r.writeHead(403).end();
      if (!type || (q.method !== 'GET' && q.method !== 'HEAD')) return r.writeHead(404).end();
      try {
        const body = feedText(db, type), now = Date.now();
        r.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
        if (q.method === 'HEAD') return r.end();
        r.end(body); save.run('feed_' + type, JSON.stringify({ ts: now, from: ip })); applied.run(now, type);
      } catch (e) { log('Danh sách chặn lỗi: ' + e.message); if (!r.headersSent) r.writeHead(500); r.end(); }
    });
    srv.on('error', e => { if (stopped) return; log(`Chưa mở được cổng danh sách chặn ${host}:${port} (${e.code || e.message}), thử lại sau 10 giây`); setTimeout(() => stopped || listen(), 10_000); });
    srv.listen(port, host, () => log(`Danh sách chặn cho FortiGate: http://${host}:${port}/ip.txt và /domain.txt`));
  };
  listen();
  return () => { stopped = true; srv.close(); };
}

export function blockRoutes(app, db, { cfg, demo, log, audit }) {
  const bk = cfg.blocking || {}, enabled = !demo && bk.enabled !== false, protect = bk.protect || [], DAY = 864e5;
  const stat = k => { const r = db.prepare('SELECT v FROM stat WHERE k=?').get(k); return r ? JSON.parse(r.v) : null; };
  // Kết nối 24 giờ qua gộp theo đối tác, giữ 30 giây vì quét nhiều dòng
  let seen = { t: 0, rows: [] };
  const recent = () => { if (Date.now() - seen.t > 30_000) seen = { t: Date.now(), rows: db.prepare(`SELECT host,peer,domain,sum(denied) d,sum(1-denied) a,max(CASE WHEN denied=0 THEN first_ts END) pass FROM flows WHERE ts>? AND dir<>'internal' GROUP BY host,peer,domain`).all(Date.now() - DAY) }; return seen.rows; };
  const impact = b => { const m = matcher(b), hosts = new Set(); let d = 0, a = 0, pass = 0; for (const r of recent()) if (m(r)) { hosts.add(r.host); d += r.d; a += r.a; if (r.pass > pass) pass = r.pass; } return { hosts: hosts.size, sample: [...hosts].slice(0, 5), d, a, pass }; };
  const dnsDenied = b => b.type !== 'domain' ? 0 : db.prepare(`SELECT ifnull(sum(dq),0) d FROM dom_hour WHERE ts>? AND (domain=? OR substr(domain,-length(?2)-1)='.'||?2)`).get(Date.now() - DAY, b.value).d;
  const touch = type => db.prepare('INSERT INTO stat VALUES(?,?) ON CONFLICT DO UPDATE SET v=excluded.v').run('blocks_' + type, JSON.stringify(Date.now()));
  const get = id => db.prepare('SELECT * FROM blocks WHERE id=?').get(+id || 0);
  const lines = b => [...new Set(String(b?.text || '').split(/[\r\n;,]+/).map(s => s.trim()).filter(Boolean))].slice(0, 5000);

  app.get('/api/blocks', async () => ({
    enabled, demo, host: cfg.syslog?.bind || '192.168.10.2', port: bk.port || 5515, fortigate: cfg.syslog?.allowFrom?.[0] || '192.168.10.1', wan: cfg.wanInterfaces || [], protect,
    feeds: { ip: { ...stat('feed_ip'), changed: stat('blocks_ip') }, domain: { ...stat('feed_domain'), changed: stat('blocks_domain') } },
    rows: db.prepare('SELECT * FROM blocks ORDER BY id DESC').all().map(b => { const i = impact(b); return { ...b, denied: i.d + dnsDenied(b), leak: !!(b.enabled && b.applied_ts && i.pass > b.applied_ts + 120_000) }; }),
  }));
  app.post('/api/blocks/check', async q => lines(q.body).slice(0, 200).map(raw => {
    const t = parseTarget(raw, protect); if (t.error) return { raw, ...t };
    const { hosts, sample, a } = impact(t); return { raw, ...t, hosts, sample, a, exists: !!db.prepare('SELECT 1 FROM blocks WHERE value=?').get(t.value) };
  }));
  app.post('/api/blocks', async (q, r) => {
    const note = String(q.body?.note || '').trim().slice(0, 200), bad = [], now = Date.now(), types = new Set(); let n = 0;
    const ins = db.prepare(`INSERT INTO blocks(type,value,lo,hi,note,enabled,ts,updated_ts,created_by) VALUES(?,?,?,?,?,1,?,?,?)
      ON CONFLICT(value) DO UPDATE SET enabled=1,updated_ts=excluded.updated_ts,applied_ts=NULL,note=CASE WHEN excluded.note<>'' THEN excluded.note ELSE note END WHERE enabled=0`);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const raw of lines(q.body)) { const t = parseTarget(raw, protect); if (t.error) { bad.push({ raw, error: t.error }); continue; } if (Number(ins.run(t.type, t.value, t.lo, t.hi, note, now, now, q.user.name).changes)) { n++; types.add(t.type); audit(q, `Thêm mục chặn ${t.value}${note ? ` (${note})` : ''}`); } }
      types.forEach(touch); db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    if (!n && bad.length) return r.code(400).send({ error: bad.slice(0, 3).map(b => `${b.raw}: ${b.error}`).join('. ') });
    return { n, bad };
  });
  app.put('/api/blocks/:id', async (q, r) => {
    const b = get(q.params.id); if (!b) return r.code(404).send({ error: 'Không còn mục này' });
    const on = q.body?.enabled === undefined ? b.enabled : q.body.enabled ? 1 : 0, note = q.body?.note === undefined ? b.note : String(q.body.note).trim().slice(0, 200);
    db.prepare('UPDATE blocks SET enabled=?,note=? WHERE id=?').run(on, note, b.id);
    if (on !== b.enabled) { db.prepare('UPDATE blocks SET updated_ts=?,applied_ts=NULL WHERE id=?').run(Date.now(), b.id); touch(b.type); audit(q, `Chặn: ${on ? 'bật' : 'tạm tắt'} ${b.value}`); }
    return { ok: true };
  });
  app.delete('/api/blocks/:id', async (q, r) => {
    const b = get(q.params.id); if (!b) return r.code(404).send({ error: 'Không còn mục này' });
    db.prepare('DELETE FROM blocks WHERE id=?').run(b.id); touch(b.type); audit(q, `Bỏ chặn ${b.value}`); return { ok: true };
  });
  if (enabled) startFeed(db, { host: cfg.syslog.bind, port: bk.port || 5515, allow: cfg.syslog.allowFrom }, log);
}
