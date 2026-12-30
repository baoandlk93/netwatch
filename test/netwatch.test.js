import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import dgram from 'node:dgram'; import { spawn } from 'node:child_process'; import snmp from 'net-snmp';
import { parseKV, makeNormalizer, inCidr } from '../server/lib.js'; import { openDb } from '../server/db.js'; import { makeIngest } from '../server/ingest.js'; import { makeAlerts } from '../server/alerts.js'; import { startSnmp } from '../server/snmp.js'; import { makeDomains, siteOf } from '../server/domains.js'; import { parseTarget, matcher } from '../server/blocks.js'; import { makeCert, startLan } from '../server/lan.js'; import { explain, FIELDS } from '../web/src/glossary.js'; import crypto from 'node:crypto'; import https from 'node:https'; import http from 'node:http';
const cfg = { vlans: [{ name: 'A', cidr: '10.1.0.0/16' }, { name: 'S', cidr: '192.168.20.0/24' }], wanInterfaces: ['wan1'] }, tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nw-'));
const base = 'type="traffic" subtype="forward" vd="root" srcport=5000 proto=6 ', T = Date.now(), n = makeNormalizer(cfg), N = l => n(parseKV(l), T);
const out = (id, s, r, x = '', sid = 9) => `<189>logid="00000000${id}" eventtime=${T}000000 ${base} srcip=10.1.2.3 srcintf="lan" dstip=8.8.8.8 dstport=443 dstintf="wan1" dstcountry="United States" sessionid=${sid} action="${id === 20 ? 'accept' : 'close'}" service="HTTPS" app="Zalo" sentbyte=${s} rcvdbyte=${r} ${x}`;
test('CIDR', () => { assert(inCidr('192.168.10.2', '192.168.10.0/24')); assert(!inCidr('192.168.80.2', '192.168.10.0/24')); assert(inCidr('200.0.0.1', '0.0.0.0/0')); });
test('chiều và đối tượng', () => {
  const o = N(out(13, 1, 2)); assert.deepEqual([o.dir, o.host, o.vlan, o.peerLabel, o.app], ['out', '10.1.2.3', 'A', 'United States', 'Zalo']); assert.equal(o.ts, T);
  const i = N(`${base} logid="0000000013" srcip=1.2.3.4 srcintf="wan1" dstip=192.168.100.2 dstport=8080 dstintf="internal4" trandisp="dnat" tranip=192.168.20.2 srccountry="Vietnam" sessionid=1 action="close" sentbyte=5 rcvdbyte=7`); assert.deepEqual([i.dir, i.host, i.vlan, i.peer], ['in', '192.168.20.2', 'S', '1.2.3.4']);
  assert.equal(N(`${base} srcip=10.1.2.3 srcintf="lan" dstip=192.168.100.1 dstintf="wan1" sentbyte=1 rcvdbyte=1`).dir, 'internal'); assert.equal(N('type="utm" srcip=1.1.1.1 dstip=2.2.2.2'), null);
  assert.equal(parseKV('a="x y=z" b=2').a, 'x y=z');
});
test('phiên dài không bị đếm trùng, kể cả khi app khởi động giữa chừng', () => {
  const db = openDb(path.join(tmp(), 'x.sqlite'), true), ing = makeIngest(db), sum = () => ({ ...db.prepare('SELECT sum(bi) i,sum(bo) o,sum(n) n FROM agg_min').get() });
  ing([N(out(20, 100, 1000, 'sentdelta=100 rcvddelta=1000'))]); ing([N(out(20, 300, 5000, 'sentdelta=200 rcvddelta=4000'))]); ing([N(out(13, 350, 6000))]);
  assert.deepEqual(sum(), { i: 6000, o: 350, n: 1 }); assert.equal(db.prepare('SELECT count(*) c FROM flows').get().c, 1);
  ing([N(out(20, 1e9, 1e9, 'sentdelta=10 rcvddelta=20', 10))]); assert.deepEqual(sum(), { i: 6020, o: 360, n: 2 });
  ing([N(out(13, 40, 50))]); assert.deepEqual(sum(), { i: 6070, o: 400, n: 3 }); // sessionid dùng lại
});
test('chiều vào quy đổi đúng', () => { const db = openDb(path.join(tmp(), 'x.sqlite'), true); makeIngest(db)([N(`${base} logid="0000000013" srcip=1.2.3.4 srcintf="wan1" dstip=192.168.20.2 dstport=22 dstintf="i" sessionid=1 action="close" sentbyte=5 rcvdbyte=7000`)]); assert.deepEqual({ ...db.prepare('SELECT bi,bo FROM flows').get() }, { bi: 5, bo: 7000 }); });
test('cảnh báo', () => {
  const db = openDb(path.join(tmp(), 'x.sqlite'), true), ing = makeIngest(db), got = () => db.prepare('SELECT rule FROM alerts ORDER BY rule').all().map(r => r.rule);
  const run = makeAlerts(db, { alerts: { uploadSpike: { enabled: true, minMB: 100 }, restrictedVlans: ['A'], sensitivePorts: { enabled: true, ports: [9000], allowedCountries: ['Vietnam'] }, denyBurst: { enabled: true, count: 5 }, watches: [{ enabled: true, name: 'B', host: '192.168.20.2', port: 22, maxSilentHours: 1 }] } }, T - 36e5, () => {});
  ing([N(out(13, 2e8, 1))]); for (let i = 0; i < 6; i++) ing([N(out(13, 0, 0, '', 50 + i).replace('"close"', '"deny"'))]);
  ing([N(`${base} logid="0000000013" srcip=5.6.7.8 srcintf="wan1" dstip=192.168.20.2 dstport=9000 dstintf="i" srccountry="China" sessionid=1 action="close" sentbyte=5 rcvdbyte=7`)]);
  run(T + 1000, T); assert.deepEqual(got(), ['deny', 'inbound', 'restricted', 'upload']); run(T + 2000, T); assert.equal(got().length, 4);
  run(T + 2 * 36e5, T); assert(got().includes('nolog') && got().includes('watch'));
});
test('tên miền chính', () => {
  assert.deepEqual(siteOf('A.B.moh.gov.vn.'), { domain: 'a.b.moh.gov.vn', site: 'moh.gov.vn' }); assert.equal(siteOf('rr3.sn.googlevideo.com').site, 'googlevideo.com');
  for (const x of ['com.vn', '8.8.8.8', 'pc01.local', '8.8.8.8.in-addr.arpa', '', undefined]) assert.equal(siteOf(x), null, x);
});
test('ghép tên miền từ log webfilter và DNS', () => {
  const D = makeDomains(), utm = (x, sid = 9) => parseKV(`type="utm" vd="root" srcip=10.1.2.3 dstip=8.8.8.8 sessionid=${sid} eventtime=${T}000000 ${x}`), go = l => { const o = parseKV(l); return D.attach(n(o, T), o, T); };
  assert.equal(go(out(13, 1, 1)).domain, undefined);
  D.observe(utm('subtype="dns" eventtype="dns-response" qname="chat.zalo.me" ipaddr="8.8.8.8, 8.8.4.4" action="pass"'), T); let f = go(out(13, 1, 1)); assert.deepEqual([f.domain, f.domainSrc], ['chat.zalo.me', 'dns']);
  D.observe(utm('subtype="webfilter" hostname="www.moh.gov.vn" url="/"'), T); f = go(out(13, 10, 20)); assert.deepEqual([f.domain, f.site, f.domainSrc], ['www.moh.gov.vn', 'moh.gov.vn', 'log']);
  const b = D.observe(utm('subtype="dns" eventtype="dns-response" qname="bad.com" ipaddr="208.91.112.55" action="block"', 5), T).event; assert.deepEqual([b.site, b.q, b.d], ['bad.com', 0, 1]);
  const db = openDb(path.join(tmp(), 'x.sqlite'), true), ing = makeIngest(db); ing([f, b]);
  assert.deepEqual(db.prepare('SELECT domain,bi,bo,n,dq FROM dom_hour ORDER BY domain').all().map(r => ({ ...r })), [{ domain: 'bad.com', bi: 0, bo: 0, n: 0, dq: 1 }, { domain: 'www.moh.gov.vn', bi: 20, bo: 10, n: 1, dq: 0 }]);
  assert.equal(db.prepare('SELECT domain d FROM flows').get().d, 'www.moh.gov.vn');
});
test('diễn giải nhật ký bằng lời', () => {
  const r = { first_ts: T, ts: T, dir: 'out', host: '10.1.2.3', name: 'PC-1', vlan: 'A', dept: '', peer: '8.8.8.8', peer_label: 'Singapore', domain: 'zalo.me', domain_src: 'dns', src_ip: '10.1.2.3', src_port: 5, dst_ip: '8.8.8.8', dst_port: 443, proto: 'TCP', app: 'Zalo', denied: 0, closed: 1, policy: '4', duration: 75, bi: 2048, bo: 10, bl: 0 }, e = explain(r);
  for (const x of ['máy PC-1 (10.1.2.3), VLAN A kết nối tới zalo.me (tên suy từ DNS)', 'cổng 443, loại web có mã hóa', 'policy 4', '1 phút 15 giây', 'về bệnh viện 2,0 KB']) assert(e.includes(x), e);
  const d = explain({ ...r, dir: 'in', domain: '', denied: 1, policy: '0', proto: 'ICMP', app: 'Khác (ICMP)', bi: 0, bo: 0 }); assert(d.includes('từ Internet kết nối vào PC-1') && d.includes('bằng ICMP') && d.includes('đã chặn') && !d.includes('cổng') && !d.includes('nhận diện'), d);
  for (const f of FIELDS) for (const v of [r, { proto: '' }]) assert(typeof (f.value(v) ?? '') === 'string' && f.what && f.read, f.key);
});
test('nâng cấp cơ sở dữ liệu cũ', () => { const p = path.join(tmp(), 'x.sqlite'), a = openDb(p, true); a.exec('ALTER TABLE flows DROP COLUMN domain; ALTER TABLE flows DROP COLUMN domain_src; DROP TABLE dom_hour; DROP TABLE blocks'); a.close(); const db = openDb(p, true); makeIngest(db)([N(out(13, 1, 2))]); assert.equal(db.prepare('SELECT domain d FROM flows').get().d, ''); });
test('đọc mục chặn', () => {
  const v = (s, p) => parseTarget(s, p).value;
  assert.equal(v('203.0.113.9'), '203.0.113.9'); assert.equal(v('203.0.113.9/24'), '203.0.113.0/24'); assert.equal(v('203.0.113.0 - 203.0.113.255'), '203.0.113.0/24'); assert.equal(v('203.0.113.5-203.0.113.9'), '203.0.113.5-203.0.113.9');
  assert.equal(v('https://www.Facebook.com/abc?x=1'), 'facebook.com'); assert.equal(v('*.tiktok.com'), 'tiktok.com');
  for (const x of ['', '192.168.10.1', '0.0.0.0/0', '1.2.3.4/33', '9.0.0.0-12.0.0.0', '203.0.113.9-203.0.113.1', '11.0.0.0/7', '192.168.0.1.5', 'com.vn', 'vn', 'pc01', 'a b.com', '2001:db8::1', 'abc.com\n1.1.1.1', '"x".com']) assert(parseTarget(x).error, x);
  assert(parseTarget('203.0.113.0/24', ['203.0.113.7']).error); assert(parseTarget('vnpt.vn', ['his.vnpt.vn']).error); assert(!parseTarget('notvnpt.vn', ['vnpt.vn']).error);
  const d = matcher(parseTarget('zalo.me')); assert(d({ domain: 'chat.zalo.me' }) && !d({ domain: 'xzalo.me' })); const i = matcher(parseTarget('203.0.113.0/24')); assert(i({ peer: '203.0.113.255' }) && !i({ peer: '203.0.114.0' }));
});
test('HTTPS nội bộ: chứng chỉ, chuyển hướng, giới hạn dải mạng', async () => {
  const x = new crypto.X509Certificate(makeCert('192.168.10.2', ['may-chu']).cert); assert(x.checkIP('192.168.10.2') && x.checkHost('may-chu') && !x.checkIP('192.168.10.3') && x.verify(x.publicKey));
  const dir = tmp(); startLan((q, r) => r.end('xin chao ' + !!q.socket.encrypted), { host: '127.0.0.1', port: 14443, dir }, () => {}); startLan((q, r) => r.end('x'), { host: '127.0.0.1', port: 14444, allow: ['192.168.10.0/24'], dir }, () => {}); await new Promise(r => setTimeout(r, 300));
  const get = (m, url, o) => new Promise((ok, no) => m.get(url, { agent: false, ...o }, r => { let b = ''; r.on('data', d => b += d).on('end', () => ok({ s: r.statusCode, b, l: r.headers.location })); }).on('error', no)), ca = fs.readFileSync(path.join(dir, 'https.crt'));
  assert.equal((await get(https, 'https://127.0.0.1:14443/', { ca })).b, 'xin chao true'); assert.deepEqual(await get(http, 'http://127.0.0.1:14443/a'), { s: 301, b: '', l: 'https://127.0.0.1:14443/' }); await assert.rejects(get(https, 'https://127.0.0.1:14444/', { ca }));
});
test('SNMPv3 thật qua loopback', async () => {
  const agent = snmp.createAgent({ port: 16161, address: '127.0.0.1', disableAuthorization: false }, () => {}), auth = agent.getAuthorizer(); auth.addUser({ name: 'netwatch', level: 3, authProtocol: snmp.AuthProtocols.sha256, authKey: 'matkhau123', privProtocol: snmp.PrivProtocols.aes, privKey: 'matkhau456' });
  const c = v => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(v)); return b; }, mib = agent.getMib(), col = (number, name, type) => ({ number, name, type, maxAccess: 2 });
  mib.registerProvider({ name: 'ifX', type: snmp.MibProviderType.Table, oid: '1.3.6.1.2.1.31.1.1.1', maxAccess: 2, tableColumns: [col(1, 'n', 4), col(6, 'i', 70), col(10, 'o', 70), { number: 99, name: 'ix', type: 2, maxAccess: 2 }], tableIndex: [{ columnName: 'ix' }] });
  mib.addTableRow('ifX', ['pppoe-out1', c(2 ** 40), c(1000), 7]);
  const got = [], st = []; const stop = startSnmp([{ name: 'M', host: '127.0.0.1', port: 16161, user: 'netwatch', authProtocol: 'sha256', authPassword: 'matkhau123', privPassword: 'matkhau456', interfaces: [{ name: 'pppoe-out1', label: 'WAN1' }] }], s => got.push(s), s => st.push(s), 1000);
  await new Promise(r => setTimeout(r, 500)); mib.setTableSingleCell('ifX', 6, [7], c(2 ** 40 + 1_250_000)); mib.setTableSingleCell('ifX', 10, [7], c(126_000)); await new Promise(r => setTimeout(r, 1100)); stop(); agent.close();
  assert(st[0].ok, st[0].msg); assert(Math.abs(got[0].in_bps - 1e7) < 1e6, JSON.stringify(got)); assert(Math.abs(got[0].out_bps - 1e6) < 1e5);
});
test('toàn tuyến: UDP → SQLite → API, 20.000 log', async () => {
  const home = tmp(), c = JSON.parse(fs.readFileSync('config.example.json')); Object.assign(c.syslog, { bind: '127.0.0.1', port: 15514, allowFrom: ['127.0.0.1'] }); c.web.port = 13999; c.snmp.devices = []; c.blocking = { port: 15515, protect: ['203.0.113.7'] }; fs.writeFileSync(path.join(home, 'config.json'), '\uFEFF' + JSON.stringify(c));
  let ck = ''; const F = (u, o = {}) => fetch(u, { ...o, headers: { ...o.headers, ...(ck ? { cookie: ck } : {}) } });
  const p = spawn(process.execPath, ['--no-warnings', 'app/server.cjs'], { env: { ...process.env, NETWATCH_HOME: home } }); let o = ''; p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d);
  try {
    for (let i = 0; i < 50 && !o.includes('Giao diện:'); i++) await new Promise(r => setTimeout(r, 100)); assert(o.includes('Giao diện:'), o);
    const API = 'http://127.0.0.1:13999/api/', post = (x, b, cookie = '') => fetch(API + x, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(b) }), sid = r => r.headers.get('set-cookie').split(';')[0], code = async (x, method = 'GET', b, cookie = '') => (await fetch(API + x, { method, headers: { ...(b ? { 'Content-Type': 'application/json' } : {}), cookie }, body: b && JSON.stringify(b) })).status;
    // Chưa đăng nhập thì không đọc được gì, kể cả khi mã hóa URL
    for (const x of ['meta', 'flows', 'flows.csv', 'stream', 'users', 'hosts/1.1.1.1', 'blocks', '../%61pi/meta', '%2e%2e/api/meta']) assert([401, 404].includes(await code(x)), x); assert.equal((await fetch('http://127.0.0.1:13999/%61pi/meta')).status, 401);
    assert.equal((await (await fetch(API + 'auth')).json()).setup, true); assert.equal((await post('setup', { name: 'sep', password: 'ngan' })).status, 400);
    const su = await post('setup', { name: 'Sep', password: 'mat-khau-dai-1' }); assert.equal(su.status, 200); ck = sid(su); assert(/HttpOnly; SameSite=Strict/.test(su.headers.get('set-cookie'))); assert.equal((await post('setup', { name: 'khac', password: 'mat-khau-dai-1' })).status, 409);
    assert.equal(await code('users', 'POST', { name: 'xem', password: 'mat-khau-dai-2', role: 'viewer' }, ck), 200); const li = await post('login', { name: 'xem', password: 'mat-khau-dai-2' }), vk = sid(li); assert.equal(li.status, 200);
    for (const x of ['meta', 'flows', 'blocks', 'domains', 'system']) assert.equal(await code(x, 'GET', null, vk), 200, x);
    for (const [x, m, b] of [['blocks', 'POST', { text: '1.2.3.4' }], ['blocks/1', 'PUT', { enabled: false }], ['blocks/1', 'DELETE'], ['hosts/10.1.2.3', 'PUT', { name: 'x' }], ['hosts/import', 'POST', { text: '' }], ['alerts/1/ack', 'POST'], ['users', 'GET'], ['users', 'POST', {}], ['users/1', 'PUT', { role: 'viewer' }], ['audit', 'GET']]) assert.equal(await code(x, m, b, vk), 403, m + ' ' + x);
    const us = await (await F(API + 'users')).json(), me = us.find(v => v.name === 'sep'), vi = us.find(v => v.name === 'xem'); assert(!('pass' in me));
    assert.equal(await code('users/' + me.id, 'PUT', { role: 'viewer' }, ck), 400); assert.equal(await code('users/' + me.id, 'DELETE', null, ck), 400);
    assert.equal(await code('users/' + vi.id, 'PUT', { enabled: false }, ck), 200); assert.equal(await code('meta', 'GET', null, vk), 401); assert.equal((await post('login', { name: 'xem', password: 'mat-khau-dai-2' })).status, 401);
    let last; for (let i = 0; i < 11; i++) last = (await post('login', { name: 'sep', password: 'sai' })).status; assert.equal(last, 429); assert((await (await F(API + 'audit')).json()).some(a => a.action.startsWith('Tạo tài khoản xem') && a.user === 'sep'));
    const u = dgram.createSocket('udp4'), send = m => new Promise(r => u.send(m, 15514, '127.0.0.1', r)); for (let i = 0; i < 20000; i++) { await send(out(13, 1000, 2000, '', 1000 + i)); if (i % 50 === 0) await new Promise(r => setTimeout(r, 5)); }
    u.close(); await new Promise(r => setTimeout(r, 4000)); const j = async x => (await F('http://127.0.0.1:13999/api/' + x)).json();
    const s = await j('summary?range=1h'); assert.deepEqual([s.total.i, s.total.o, s.total.n], [4e7, 2e7, 20000]);
    assert.equal((await j('flows?ip=10.1.2.3')).rows.length, 200); assert.equal((await fetch('http://127.0.0.1:13999/api/alerts/1/ack', { method: 'POST', headers: { origin: 'http://evil.com' } })).status, 403);
    const w = (x, method, b) => F('http://127.0.0.1:13999/api/' + x, { method, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b && JSON.stringify(b) }).then(r => r.json()), feed = async f => (await fetch('http://127.0.0.1:15515/' + f)).text();
    assert.equal(await feed('ip.txt'), '192.0.2.1\n');
    const c1 = await w('blocks/check', 'POST', { text: '8.8.8.0/24' }); assert.deepEqual([c1[0].hosts, c1[0].a], [1, 20000]);
    const a1 = await w('blocks', 'POST', { text: '8.8.8.0/24\nhttps://www.facebook.com/x\n10.0.0.1\n203.0.113.0/24', note: 'thử' }); assert.deepEqual([a1.n, a1.bad.length], [2, 2]);
    assert((await j('blocks')).rows.every(r => r.applied_ts === null));
    assert.equal(await feed('ip.txt'), '192.0.2.1\n8.8.8.0/24\n'); assert((await feed('domain.txt')).endsWith('\nfacebook.com\n*.facebook.com\n')); assert.equal((await fetch('http://127.0.0.1:15515/api/blocks')).status, 404);
    const rows = (await j('blocks')).rows; assert(rows.every(r => r.applied_ts)); const ip = rows.find(r => r.type === 'ip');
    await w('blocks/' + ip.id, 'PUT', { enabled: false }); assert.equal(await feed('ip.txt'), '192.0.2.1\n'); assert.equal((await w('blocks', 'POST', { text: '8.8.8.0/24' })).n, 1); assert((await feed('ip.txt')).includes('8.8.8.0/24'));
    await w('blocks/' + ip.id, 'DELETE'); assert.equal(await feed('ip.txt'), '192.0.2.1\n'); assert.equal((await j('blocks')).rows.length, 1);
    // Trang web theo máy và bảng xếp hạng: máy .3 tải 2 trang, máy .4 dùng nhiều nhất ở a.vn
    const v = dgram.createSocket('udp4'), sv = m => new Promise(r => v.send(m, 15514, '127.0.0.1', r)), web = (ip, sid, h, s, r) => { const f = m => m.replaceAll('10.1.2.3', ip); return sv(f(`<189>type="utm" subtype="webfilter" vd="root" srcip=10.1.2.3 sessionid=${sid} hostname="${h}" eventtime=${T}000000`)).then(() => sv(f(out(13, s, r, '', sid)))); };
    await web('10.1.2.3', 900001, 'www.a.vn', 10, 100); await web('10.1.2.3', 900002, 'img.a.vn', 10, 100); await web('10.1.2.3', 900003, 'b.vn', 1, 5000); await web('10.1.2.4', 900004, 'a.vn', 0, 9000); v.close(); await new Promise(r => setTimeout(r, 1600));
    const hs = await j('hosts/10.1.2.3/sites?range=24h'); assert.deepEqual(hs.rows.map(r => [r.k, r.c, r.i, r.o, r.n]), [['b.vn', 1, 5000, 1, 1], ['a.vn', 2, 200, 20, 2]]); assert.deepEqual([hs.known, hs.total], [5221, 6e7 + 5221]); assert.equal((await j('hosts/10.1.2.3/sites?range=24h&q=img')).rows.length, 1);
    const hd = await j('hosts/10.1.2.3/sites/a.vn?range=24h'); assert.deepEqual([hd.domains.map(r => r.k).sort(), hd.hours.reduce((s, r) => s + r.n, 0)], [['img.a.vn', 'www.a.vn'], 2]);
    const ts = await j('top-sites?range=24h'); assert.deepEqual([ts.sites, ts.by.b.map(r => r.k), ts.by.b[0].top.ip, ts.by.b[0].h, ts.by.b[1].top.ip], [2, ['a.vn', 'b.vn'], '10.1.2.4', 2, '10.1.2.3']);
    assert.equal(await code('top-sites'), 401); assert.equal(await code('hosts/10.1.2.3/sites'), 401); assert('first_ts' in (await j('flows?domain=a.vn')).rows[0]);
  } finally { p.kill(); }
});
