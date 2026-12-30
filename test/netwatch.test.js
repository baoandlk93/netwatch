import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import dgram from 'node:dgram'; import { spawn } from 'node:child_process'; import snmp from 'net-snmp';
import { parseKV, makeNormalizer, inCidr } from '../server/lib.js'; import { openDb } from '../server/db.js'; import { makeIngest } from '../server/ingest.js'; import { makeAlerts } from '../server/alerts.js'; import { startSnmp } from '../server/snmp.js'; import { makeDomains, siteOf } from '../server/domains.js'; import { parseTarget, matcher } from '../server/blocks.js';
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
test('nâng cấp cơ sở dữ liệu cũ', () => { const p = path.join(tmp(), 'x.sqlite'), a = openDb(p, true); a.exec('ALTER TABLE flows DROP COLUMN domain; ALTER TABLE flows DROP COLUMN domain_src; DROP TABLE dom_hour; DROP TABLE blocks'); a.close(); const db = openDb(p, true); makeIngest(db)([N(out(13, 1, 2))]); assert.equal(db.prepare('SELECT domain d FROM flows').get().d, ''); });
test('đọc mục chặn', () => {
  const v = (s, p) => parseTarget(s, p).value;
  assert.equal(v('203.0.113.9'), '203.0.113.9'); assert.equal(v('203.0.113.9/24'), '203.0.113.0/24'); assert.equal(v('203.0.113.0 - 203.0.113.255'), '203.0.113.0/24'); assert.equal(v('203.0.113.5-203.0.113.9'), '203.0.113.5-203.0.113.9');
  assert.equal(v('https://www.Facebook.com/abc?x=1'), 'facebook.com'); assert.equal(v('*.tiktok.com'), 'tiktok.com');
  for (const x of ['', '192.168.10.1', '0.0.0.0/0', '1.2.3.4/33', '9.0.0.0-12.0.0.0', '203.0.113.9-203.0.113.1', '11.0.0.0/7', '192.168.0.1.5', 'com.vn', 'vn', 'pc01', 'a b.com', '2001:db8::1', 'abc.com\n1.1.1.1', '"x".com']) assert(parseTarget(x).error, x);
  assert(parseTarget('203.0.113.0/24', ['203.0.113.7']).error); assert(parseTarget('vnpt.vn', ['his.vnpt.vn']).error); assert(!parseTarget('notvnpt.vn', ['vnpt.vn']).error);
  const d = matcher(parseTarget('zalo.me')); assert(d({ domain: 'chat.zalo.me' }) && !d({ domain: 'xzalo.me' })); const i = matcher(parseTarget('203.0.113.0/24')); assert(i({ peer: '203.0.113.255' }) && !i({ peer: '203.0.114.0' }));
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
  const p = spawn(process.execPath, ['--no-warnings', 'app/server.cjs'], { env: { ...process.env, NETWATCH_HOME: home } }); let o = ''; p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d);
  try {
    for (let i = 0; i < 50 && !o.includes('Giao diện:'); i++) await new Promise(r => setTimeout(r, 100)); assert(o.includes('Giao diện:'), o);
    const u = dgram.createSocket('udp4'), send = m => new Promise(r => u.send(m, 15514, '127.0.0.1', r)); for (let i = 0; i < 20000; i++) { await send(out(13, 1000, 2000, '', 1000 + i)); if (i % 50 === 0) await new Promise(r => setTimeout(r, 5)); }
    u.close(); await new Promise(r => setTimeout(r, 4000)); const j = async x => (await fetch('http://127.0.0.1:13999/api/' + x)).json();
    const s = await j('summary?range=1h'); assert.deepEqual([s.total.i, s.total.o, s.total.n], [4e7, 2e7, 20000]);
    assert.equal((await j('flows?ip=10.1.2.3')).rows.length, 200); assert.equal((await fetch('http://127.0.0.1:13999/api/alerts/1/ack', { method: 'POST', headers: { origin: 'http://evil.com' } })).status, 403);
    const w = (x, method, b) => fetch('http://127.0.0.1:13999/api/' + x, { method, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b && JSON.stringify(b) }).then(r => r.json()), feed = async f => (await fetch('http://127.0.0.1:15515/' + f)).text();
    assert.equal(await feed('ip.txt'), '192.0.2.1\n');
    const c1 = await w('blocks/check', 'POST', { text: '8.8.8.0/24' }); assert.deepEqual([c1[0].hosts, c1[0].a], [1, 20000]);
    const a1 = await w('blocks', 'POST', { text: '8.8.8.0/24\nhttps://www.facebook.com/x\n10.0.0.1\n203.0.113.0/24', note: 'thử' }); assert.deepEqual([a1.n, a1.bad.length], [2, 2]);
    assert((await j('blocks')).rows.every(r => r.applied_ts === null));
    assert.equal(await feed('ip.txt'), '192.0.2.1\n8.8.8.0/24\n'); assert((await feed('domain.txt')).endsWith('\nfacebook.com\n*.facebook.com\n')); assert.equal((await fetch('http://127.0.0.1:15515/api/blocks')).status, 404);
    const rows = (await j('blocks')).rows; assert(rows.every(r => r.applied_ts)); const ip = rows.find(r => r.type === 'ip');
    await w('blocks/' + ip.id, 'PUT', { enabled: false }); assert.equal(await feed('ip.txt'), '192.0.2.1\n'); assert.equal((await w('blocks', 'POST', { text: '8.8.8.0/24' })).n, 1); assert((await feed('ip.txt')).includes('8.8.8.0/24'));
    await w('blocks/' + ip.id, 'DELETE'); assert.equal(await feed('ip.txt'), '192.0.2.1\n'); assert.equal((await j('blocks')).rows.length, 1);
  } finally { p.kill(); }
});
