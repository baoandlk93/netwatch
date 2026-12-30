// Đăng nhập và phân quyền: 'admin' được sửa mọi thứ, 'viewer' chỉ xem.
import crypto from 'node:crypto'; import { promisify } from 'node:util';
const scrypt = promisify(crypto.scrypt), IDLE = 12 * 36e5, MAX_AGE = 7 * 864e5, COOKIE = 'netwatch_sid';
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
export async function hashPassword(pw) { const salt = crypto.randomBytes(16); return `${salt.toString('hex')}:${(await scrypt(pw, salt, 64)).toString('hex')}`; }
async function verify(pw, stored) { const [s, h] = stored.split(':'); return crypto.timingSafeEqual(await scrypt(pw, Buffer.from(s, 'hex'), 64), Buffer.from(h, 'hex')); }
const nameOf = v => String(v ?? '').trim().toLowerCase();
const badName = n => /^[a-z0-9][a-z0-9._-]{1,31}$/.test(n) ? '' : 'Tên đăng nhập từ 2 đến 32 ký tự, chỉ gồm chữ không dấu, số và . _ -';
const badPw = (p, n) => typeof p !== 'string' || p.length < 10 ? 'Mật khẩu phải từ 10 ký tự' : p.length > 200 ? 'Mật khẩu quá dài' : p.toLowerCase().includes(n) ? 'Mật khẩu không được chứa tên đăng nhập' : '';

export async function resetAdmin(db, name) {
  name = nameOf(name); const e = badName(name); if (e) throw new Error(e);
  const pw = crypto.randomBytes(12).toString('base64url');
  db.prepare(`INSERT INTO users(name,full,pass,role,enabled,ts) VALUES(?,'',?,'admin',1,?) ON CONFLICT(name) DO UPDATE SET pass=excluded.pass,role='admin',enabled=1`).run(name, await hashPassword(pw), Date.now());
  db.prepare('DELETE FROM sessions WHERE uid=(SELECT id FROM users WHERE name=?)').run(name);
  return pw;
}

export function makeAuth(app, db, { demo, hospital, log }) {
  const DEMO = { id: 0, name: 'xem-thu', full: '', role: 'admin' };
  const q = {
    sess: db.prepare('SELECT s.id sid,s.ts,s.last_ts,u.id,u.name,u.full,u.role FROM sessions s JOIN users u ON u.id=s.uid WHERE s.id=? AND u.enabled=1'),
    touch: db.prepare('UPDATE sessions SET last_ts=? WHERE id=?'), end: db.prepare('DELETE FROM sessions WHERE id=?'), endAll: db.prepare('DELETE FROM sessions WHERE uid=? AND id<>?'),
    count: db.prepare('SELECT count(*) c FROM users'), admins: db.prepare("SELECT count(*) c FROM users WHERE role='admin' AND enabled=1 AND id<>?"),
    byName: db.prepare('SELECT * FROM users WHERE name=?'), byId: db.prepare('SELECT * FROM users WHERE id=?'),
    ins: db.prepare('INSERT INTO users(name,full,pass,role,enabled,ts) VALUES(?,?,?,?,1,?)'), audit: db.prepare('INSERT INTO audit(ts,user,ip,action) VALUES(?,?,?,?)'),
  };
  const ipOf = r => (r.raw.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const audit = (r, action, user = r.user?.name || '') => { q.audit.run(Date.now(), user, ipOf(r), action); log(`[${user || '?'} @ ${ipOf(r)}] ${action}`); };
  // Máy cài NetWatch mở qua http://127.0.0.1; mạng nội bộ luôn qua HTTPS
  const isLocal = r => !r.raw.socket.encrypted && /^(127\.|::1$)/.test(ipOf(r));
  const lookup = sid => { const s = sid && q.sess.get(sid), now = Date.now(); if (!s) return null; if (now - s.last_ts > IDLE || now - s.ts > MAX_AGE) { q.end.run(sid); return null; } return s; };
  const sidOf = r => { const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`).exec(r.headers.cookie || ''); return m ? sha(m[1]) : ''; };
  const cookie = (r, v, age) => `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${r.raw.socket.encrypted ? '; Secure' : ''}`;
  const start = (r, rep, u) => {
    const tok = crypto.randomBytes(32).toString('base64url'), now = Date.now();
    db.prepare('DELETE FROM sessions WHERE last_ts<? OR ts<?').run(now - IDLE, now - MAX_AGE);
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').run(sha(tok), u.id, now, now, ipOf(r));
    rep.header('Set-Cookie', cookie(r, tok, MAX_AGE / 1000));
  };
  // Chống dò mật khẩu: mỗi IP được sai 10 lần trong 10 phút. Tính trước khi băm để không bị làm nghẽn CPU
  const tries = new Map();
  const throttle = ip => { const now = Date.now(); if (tries.size > 5000) for (const [k, v] of tries) if (now > v.until) tries.delete(k); let t = tries.get(ip); if (!t || now > t.until) tries.set(ip, t = { n: 0, until: now + 6e5 }); return ++t.n <= 10; };
  const dummy = hashPassword(crypto.randomBytes(16).toString('hex'));
  const PUBLIC = new Set(['/api/auth', '/api/login', '/api/setup']), SELF = new Set(['/api/logout', '/api/password']), ADMIN_READ = new Set(['/api/users', '/api/audit']);

  // Dùng route đã khớp chứ không dùng URL thô, tránh lách bằng ký tự mã hóa
  app.addHook('onRequest', async (r, rep) => {
    const route = r.routeOptions.url || '';
    if (!route.startsWith('/api/')) return;
    rep.header('Cache-Control', 'no-store');
    if (demo) { r.user = DEMO; return; }
    const s = lookup(sidOf(r));
    if (s) { r.user = s; if (Date.now() - s.last_ts > 6e4) q.touch.run(Date.now(), s.sid); }
    if (PUBLIC.has(route)) return;
    if (!s) return rep.code(401).send({ error: 'Phiên đăng nhập đã hết, hãy đăng nhập lại' });
    const write = r.method !== 'GET' && r.method !== 'HEAD';
    if (s.role !== 'admin' && ((write && !SELF.has(route)) || ADMIN_READ.has(route))) return rep.code(403).send({ error: 'Tài khoản này chỉ được xem' });
  });

  const pub = u => u && { id: u.id, name: u.name, full: u.full, role: u.role };
  app.get('/api/auth', async r => ({ user: pub(r.user) || null, demo, hospital, setup: !demo && q.count.get().c === 0, local: isLocal(r) }));
  app.post('/api/setup', async (r, rep) => {
    if (demo || !isLocal(r)) return rep.code(403).send({ error: 'Chỉ tạo được tài khoản đầu tiên tại máy cài NetWatch' });
    const n = nameOf(r.body?.name), e = badName(n) || badPw(r.body?.password, n); if (e) return rep.code(400).send({ error: e });
    const h = await hashPassword(r.body.password);
    if (q.count.get().c) return rep.code(409).send({ error: 'Đã có tài khoản, hãy đăng nhập' });
    q.ins.run(n, '', h, 'admin', Date.now()); start(r, rep, q.byName.get(n)); audit(r, 'Tạo tài khoản quản trị đầu tiên', n); return { ok: true };
  });
  app.post('/api/login', async (r, rep) => {
    const ip = ipOf(r); if (!throttle(ip)) return rep.code(429).send({ error: 'Sai quá nhiều lần, hãy thử lại sau 10 phút' });
    const n = nameOf(r.body?.name).slice(0, 32), pw = String(r.body?.password ?? '').slice(0, 200), u = q.byName.get(n);
    const ok = await verify(pw, u?.pass || await dummy);
    if (!ok || !u?.enabled) { audit(r, 'Đăng nhập sai', n); return rep.code(401).send({ error: 'Sai tên đăng nhập hoặc mật khẩu' }); }
    tries.delete(ip); start(r, rep, u); audit(r, 'Đăng nhập', n); return { ok: true };
  });
  app.post('/api/logout', async (r, rep) => { if (r.user?.sid) q.end.run(r.user.sid); rep.header('Set-Cookie', cookie(r, '', 0)); return { ok: true }; });
  app.post('/api/password', async (r, rep) => {
    if (demo) return rep.code(400).send({ error: 'Không dùng được khi xem thử' });
    if (!throttle(ipOf(r))) return rep.code(429).send({ error: 'Sai quá nhiều lần, hãy thử lại sau 10 phút' });
    if (!await verify(String(r.body?.old ?? '').slice(0, 200), q.byId.get(r.user.id).pass)) return rep.code(400).send({ error: 'Mật khẩu hiện tại không đúng' });
    const e = badPw(r.body?.password, r.user.name); if (e) return rep.code(400).send({ error: e });
    tries.delete(ipOf(r)); db.prepare('UPDATE users SET pass=? WHERE id=?').run(await hashPassword(r.body.password), r.user.id); q.endAll.run(r.user.id, r.user.sid); audit(r, 'Đổi mật khẩu của mình'); return { ok: true };
  });

  const role = v => v === 'admin' ? 'admin' : 'viewer', RL = { admin: 'quản trị', viewer: 'chỉ xem' }, full = v => String(v ?? '').trim().slice(0, 100);
  app.get('/api/users', async () => db.prepare('SELECT u.id,u.name,u.full,u.role,u.enabled,u.ts,(SELECT max(last_ts) FROM sessions s WHERE s.uid=u.id) seen FROM users u ORDER BY u.name').all());
  app.get('/api/audit', async () => db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 1000').all());
  app.post('/api/users', async (r, rep) => {
    if (demo) return rep.code(400).send({ error: 'Không dùng được khi xem thử' });
    const n = nameOf(r.body?.name), e = badName(n) || badPw(r.body?.password, n); if (e) return rep.code(400).send({ error: e });
    const h = await hashPassword(r.body.password); if (q.byName.get(n)) return rep.code(409).send({ error: 'Tên đăng nhập đã có' });
    q.ins.run(n, full(r.body.full), h, role(r.body.role), Date.now()); audit(r, `Tạo tài khoản ${n} (${RL[role(r.body.role)]})`); return { ok: true };
  });
  app.put('/api/users/:id', async (r, rep) => {
    const b = r.body || {}; let u = q.byId.get(+r.params.id || 0); if (!u) return rep.code(404).send({ error: 'Không còn tài khoản này' });
    let h = null; if (b.password) { const e = badPw(b.password, u.name); if (e) return rep.code(400).send({ error: e }); h = await hashPassword(b.password); u = q.byId.get(u.id); if (!u) return rep.code(404).send({ error: 'Không còn tài khoản này' }); }
    const nr = b.role === undefined ? u.role : role(b.role), en = b.enabled === undefined ? u.enabled : b.enabled ? 1 : 0;
    if (!(nr === 'admin' && en) && !q.admins.get(u.id).c) return rep.code(400).send({ error: 'Phải còn ít nhất một tài khoản quản trị đang bật' });
    db.prepare('UPDATE users SET role=?,enabled=?,full=?,pass=? WHERE id=?').run(nr, en, b.full === undefined ? u.full : full(b.full), h || u.pass, u.id);
    if (h || !en) q.endAll.run(u.id, u.id === r.user.id ? r.user.sid : '');
    const w = [nr !== u.role && `đổi quyền thành ${RL[nr]}`, en !== u.enabled && (en ? 'mở khóa' : 'khóa'), h && 'đặt lại mật khẩu'].filter(Boolean); if (w.length) audit(r, `Tài khoản ${u.name}: ${w.join(', ')}`); return { ok: true };
  });
  app.delete('/api/users/:id', async (r, rep) => {
    const u = q.byId.get(+r.params.id || 0); if (!u) return rep.code(404).send({ error: 'Không còn tài khoản này' });
    if (!q.admins.get(u.id).c) return rep.code(400).send({ error: 'Phải còn ít nhất một tài khoản quản trị đang bật' });
    q.endAll.run(u.id, ''); db.prepare('DELETE FROM users WHERE id=?').run(u.id); audit(r, `Xóa tài khoản ${u.name}`); return { ok: true };
  });
  return { audit, alive: r => demo || !!lookup(r.user?.sid) };
}
