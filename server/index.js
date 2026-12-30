import { Worker, isMainThread, workerData } from 'node:worker_threads';
import dgram from 'node:dgram'; import fs from 'node:fs'; import path from 'node:path';
import { openDb, tx } from './db.js'; import { loadConfig } from './config.js';
import { parseKV, makeNormalizer } from './lib.js'; import { makeIngest } from './ingest.js';
import { startSnmp } from './snmp.js'; import { makeAlerts } from './alerts.js';
import { resetAdmin } from './auth.js'; import { makeDomains } from './domains.js';
import * as D from './demo.js'; import { startApi } from './api.js';

if (!isMainThread) startApi(workerData); else main();

function main() {
  const root = path.resolve(process.env.NETWATCH_HOME || path.join(__dirname, '..'));
  const demo = process.argv.includes('--demo'), dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const logFile = path.join(dataDir, demo ? 'demo.log' : 'netwatch.log');
  const log = m => { const s = `${new Date().toISOString()} ${m}\n`; process.stdout.write(s); try { if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5e6) fs.renameSync(logFile, logFile + '.1'); fs.appendFileSync(logFile, s); } catch { /* ổ đĩa đầy */ } };
  const die = e => { log('LỖI: ' + (e?.message || e)); process.exit(1); };
  process.on('uncaughtException', die); process.on('unhandledRejection', die);
  const cfg = loadConfig(path.join(root, 'config.json'), demo);
  if (process.argv.includes('--check')) { log('config.json hợp lệ'); return; }
  const dbFile = path.join(dataDir, demo ? 'demo.sqlite' : 'netwatch.sqlite');
  const ri = process.argv.indexOf('--reset-admin');
  if (ri > 0) { const name = process.argv[ri + 1] || 'admin'; resetAdmin(openDb(dbFile, true), name).then(pw => { console.log(`Tài khoản quản trị: ${name}\nMật khẩu mới: ${pw}\nHãy đăng nhập rồi đổi mật khẩu.`); process.exit(0); }, die); return; }
  if (demo) {
    for (const s of ['', '-wal', '-shm']) fs.rmSync(dbFile + s, { force: true });
    Object.assign(cfg, { vlans: D.demoVlans, wanInterfaces: [], snmp: { devices: [{ interfaces: [{ label: 'WAN1', role: 'wan' }, { label: 'WAN2', role: 'wan' }] }] },
      alerts: { uploadSpike: { enabled: true, minMB: 500, timesNormal: 3 }, restrictedVlans: ['Thiết bị y tế', 'Camera'], sensitivePorts: { enabled: true, ports: [8080], allowedCountries: ['Vietnam'] }, denyBurst: { enabled: true, count: 200 }, watches: [] } });
  }
  const db = openDb(dbFile, true), norm = makeNormalizer(cfg), ingest = makeIngest(db), domains = makeDomains(), started = Date.now();
  const st = { received: 0, parsed: 0, ignored: 0, rejected: 0, skewed: 0, inPrivate: 0, lastLog: 0, dropped: 0, domainLogs: 0, started, dbErrors: 0 };
  let buf = [], dirty = false;
  const worker = new Worker(__filename, { workerData: { dbFile, root, demo, cfg: { ...cfg, snmp: { devices: (cfg.snmp?.devices || []).filter(d => d.enabled !== false).map(d => ({ name: d.name, interfaces: d.interfaces })) } } } });
  worker.on('error', die); worker.on('exit', c => die('Giao diện web dừng, mã ' + c)); worker.on('message', m => log(m));

  const onLine = (line, trust) => {
    st.received++;
    const o = parseKV(line), f = norm(o, Date.now(), trust);
    if (!f) {
      const u = domains.observe(o, Date.now(), trust);
      if (!u.used) { st.ignored++; return; }
      st.domainLogs++; st.lastDomainLog = Date.now();
      if (u.event) { if (buf.length >= 200_000) st.dropped++; else buf.push(u.event); }
      return;
    }
    domains.attach(f, o);
    st.parsed++; if (f.skew) st.skewed++; if (f.dir === 'in' && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(f.srcIp)) st.inPrivate++;
    st.lastLog = Date.now();
    if (buf.length >= 200_000) { st.dropped++; return; }
    buf.push(f);
  };
  const setStat = db.prepare('INSERT INTO stat VALUES(?,?) ON CONFLICT DO UPDATE SET v=excluded.v');
  const flush = () => {
    if (buf.length) { const b = buf; buf = []; try { ingest(b); dirty = true; } catch (e) { st.dbErrors++; st.dropped += b.length; log('Ghi SQLite lỗi: ' + e.message); } }
  };
  setInterval(flush, 1000);
  setInterval(() => { try { setStat.run('collector', JSON.stringify(st)); } catch { /* thử lại lần sau */ } worker.postMessage({ type: 'tick', dirty }); dirty = false; }, 5000);

  // SNMP
  const sIns = db.prepare('INSERT OR REPLACE INTO snmp VALUES(?,?,?,?,?)'), gIns = db.prepare('INSERT INTO gauge VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET value=excluded.value,ts=excluded.ts');
  const onSample = s => { try { sIns.run(s.ts, s.iface, s.in_bps, s.out_bps, s.dt); } catch (e) { log('SNMP: ' + e.message); } worker.postMessage({ type: 'snmp', ...s }); };
  const states = {};
  const onState = s => { if (states[s.device]?.msg !== s.msg) log(`SNMP ${s.device}: ${s.msg}`); states[s.device] = { ok: s.ok, msg: s.msg, ts: Date.now() };
    try { setStat.run('snmp', JSON.stringify(states)); for (const [k, v] of Object.entries(s.gauges)) gIns.run(s.device, k, v, Date.now()); } catch { /* */ } };

  // Cảnh báo + dọn dữ liệu cũ
  const alerts = makeAlerts(db, cfg, started, a => { log('CẢNH BÁO: ' + a.title); worker.postMessage({ type: 'alert', ...a }); });
  const runAlerts = () => { try { flush(); alerts(Date.now(), st.lastLog); } catch (e) { log('Cảnh báo lỗi: ' + e.message); } };
  setInterval(runAlerts, 60_000);
  const r = cfg.retention || {};
  const rules = [['flows', 'id', r.flowDays ?? 30], ['agg_hour', '', r.aggregateDays ?? 180], ['agg_min', '', 2], ['dom_hour', '', r.flowDays ?? 30], ['snmp', '', r.snmpDays ?? 30], ['alerts', 'id', r.aggregateDays ?? 180], ['audit', 'id', r.aggregateDays ?? 180]];
  const purge = async () => {
    for (const [t, , days] of rules) {
      const cut = Date.now() - days * 864e5;
      if (t === 'flows' || t === 'alerts' || t === 'audit') { const q = db.prepare(`DELETE FROM ${t} WHERE id IN(SELECT id FROM ${t} WHERE ${t === 'alerts' ? 'last_ts' : 'ts'}<? LIMIT 5000)`); while (q.run(cut).changes) await new Promise(k => setTimeout(k, 50)); }
      else if (t === 'snmp') db.prepare('DELETE FROM snmp WHERE ts<?').run(cut);
      else for (;;) { const m = db.prepare(`SELECT min(ts) t FROM ${t}`).get().t; if (m === null || m >= cut) break; db.prepare(`DELETE FROM ${t} WHERE ts=?`).run(m); await new Promise(k => setTimeout(k, 10)); }
    }
    db.exec('PRAGMA incremental_vacuum(2000)');
  };
  const safePurge = () => purge().catch(e => log('Dọn dữ liệu lỗi: ' + e.message));
  setInterval(safePurge, 3600_000); setTimeout(safePurge, 30_000);

  if (demo) return runDemo();
  startSnmp((cfg.snmp?.devices || []).filter(d => d.enabled !== false), onSample, onState, (cfg.snmp?.intervalSeconds || 10) * 1000);
  const allow = new Set(cfg.syslog.allowFrom), port = cfg.syslog.port || 5514;
  const listen = () => {
    const udp = dgram.createSocket({ type: 'udp4', recvBufferSize: 8 * 1048576 });
    udp.on('message', (m, from) => { if (!allow.has(from.address)) { st.rejected++; st.lastRejected = from.address; return; } for (const l of m.toString('utf8').split('\n')) if (l.trim()) onLine(l, false); });
    // Khi Windows vừa bật, card mạng có thể chưa có IP: chờ rồi thử lại
    udp.on('error', e => { log(`Chưa mở được UDP ${cfg.syslog.bind}:${port} (${e.code || e.message}), thử lại sau 10 giây`); try { udp.close(); } catch { /* */ } setTimeout(listen, 10_000); });
    udp.bind(port, cfg.syslog.bind, () => log(`Nhận syslog tại ${cfg.syslog.bind}:${port} từ ${[...allow].join(', ')}`));
  };
  listen();
  for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(s, () => { flush(); process.exit(0); });

  function runDemo() {
    log('CHẾ ĐỘ DỮ LIỆU GIẢ, không nhận log thật');
    const ih = db.prepare('INSERT INTO hosts(ip,name,dept) VALUES(?,?,?) ON CONFLICT DO UPDATE SET name=excluded.name,dept=excluded.dept');
    tx(db, () => D.demoHosts().forEach(h => ih.run(...h)));
    const demoIn = t => D.demoLine(t).split('\n').forEach(l => onLine(l, true));
    const now = Date.now(), wave = (t, k) => D.load(t) * (1 + .35 * Math.sin(t / 47e3 + k) + .3 * Math.random());
    const smp = (t, dt = 10) => [['WAN1', 27e6, 5.4e6], ['WAN2', 9e6, 1.6e6]].map(([l, i, o], k) => ({ ts: t, iface: l, in_bps: Math.round(i * wave(t, k)), out_bps: Math.round(o * wave(t, k + 2)), dt }));
    for (let t = now - 864e5; t < now; t += 60_000) { const n = Math.round(45 * D.load(t)); for (let i = 0; i < n; i++) demoIn(t + Math.random() * 60_000); }
    for (let i = 1; i <= 10; i++) onLine(D.demoSpike(now - (10 - i) * 60_000, i), true);
    flush();
    tx(db, () => { for (let t = now - 864e5, d; t < now; t += d * 1000) for (const s of smp(t, d = t > now - 36e5 ? 10 : 60)) sIns.run(s.ts, s.iface, s.in_bps, s.out_bps, s.dt); });
    onState({ device: 'FortiGate (giả)', ok: true, msg: 'OK', gauges: { cpu: 14, mem: 52, sessions: 3120 } });
    setInterval(() => { for (let i = 0; i < 2 + Math.random() * 4; i++) demoIn(Date.now()); }, 1500);
    setInterval(() => smp(Date.now()).forEach(onSample), 10_000);
    setTimeout(runAlerts, 1500);
  }
}
