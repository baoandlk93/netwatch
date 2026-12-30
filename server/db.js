import { DatabaseSync } from 'node:sqlite';
export function openDb(file, init = false) {
  const db = new DatabaseSync(file);
  if (init) db.exec('PRAGMA auto_vacuum=INCREMENTAL;');
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=8000; PRAGMA cache_size=-65536; PRAGMA temp_store=MEMORY;');
  if (init) {
    const agg = t => `CREATE TABLE IF NOT EXISTS ${t}(ts INT, host TEXT, vlan TEXT, dir TEXT, app TEXT, peer TEXT,
      bi INT DEFAULT 0, bo INT DEFAULT 0, bl INT DEFAULT 0, n INT DEFAULT 0, d INT DEFAULT 0,
      PRIMARY KEY(ts,host,vlan,dir,app,peer)) WITHOUT ROWID; CREATE INDEX IF NOT EXISTS ${t}_h ON ${t}(host,ts);`;
    db.exec(`
    CREATE TABLE IF NOT EXISTS flows(id INTEGER PRIMARY KEY, skey TEXT, closed INT, ts INT, first_ts INT, dir TEXT, host TEXT, vlan TEXT,
      peer TEXT, peer_label TEXT, src_ip TEXT, src_port INT, src_if TEXT, dst_ip TEXT, dst_port INT, dst_if TEXT,
      app TEXT, service TEXT, proto TEXT, denied INT, policy TEXT, duration INT, bi INT, bo INT, bl INT, sent INT, rcvd INT);
    CREATE INDEX IF NOT EXISTS f_ts ON flows(ts); CREATE INDEX IF NOT EXISTS f_host ON flows(host,ts);
    CREATE INDEX IF NOT EXISTS f_peer ON flows(peer,ts); CREATE INDEX IF NOT EXISTS f_open ON flows(skey) WHERE closed=0;
    ${agg('agg_min')} ${agg('agg_hour')}
    CREATE TABLE IF NOT EXISTS snmp(ts INT, iface TEXT, in_bps INT, out_bps INT, dt REAL, PRIMARY KEY(iface,ts)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS gauge(device TEXT, name TEXT, value REAL, ts INT, PRIMARY KEY(device,name));
    CREATE TABLE IF NOT EXISTS hosts(ip TEXT PRIMARY KEY, name TEXT DEFAULT '', dept TEXT DEFAULT '', note TEXT DEFAULT '', auto_name TEXT DEFAULT '', first_ts INT, last_ts INT);
    CREATE TABLE IF NOT EXISTS alerts(id INTEGER PRIMARY KEY, ts INT, last_ts INT, rule TEXT, sev TEXT, key TEXT, title TEXT, detail TEXT, host TEXT, acked INT DEFAULT 0);
    CREATE INDEX IF NOT EXISTS a_key ON alerts(key,last_ts);
    CREATE TABLE IF NOT EXISTS stat(k TEXT PRIMARY KEY, v);
    CREATE TABLE IF NOT EXISTS dom_hour(ts INT, host TEXT, site TEXT, domain TEXT, bi INT DEFAULT 0, bo INT DEFAULT 0, n INT DEFAULT 0, d INT DEFAULT 0, q INT DEFAULT 0, dq INT DEFAULT 0,
      PRIMARY KEY(ts,host,site,domain)) WITHOUT ROWID; CREATE INDEX IF NOT EXISTS dom_h ON dom_hour(host,ts);
    CREATE TABLE IF NOT EXISTS blocks(id INTEGER PRIMARY KEY, type TEXT, value TEXT UNIQUE, lo INT, hi INT, note TEXT DEFAULT '', enabled INT DEFAULT 1, ts INT, updated_ts INT, applied_ts INT);`);
    db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, full TEXT DEFAULT '', pass TEXT, role TEXT, enabled INT DEFAULT 1, ts INT);
    CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, uid INT, ts INT, last_ts INT, ip TEXT);
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, ts INT, user TEXT, ip TEXT, action TEXT);`);
    if (!db.prepare('PRAGMA table_info(blocks)').all().some(c => c.name === 'created_by')) db.exec(`ALTER TABLE blocks ADD COLUMN created_by TEXT DEFAULT ''`);
    // Nâng cấp cơ sở dữ liệu của bản cũ
    const cols = new Set(db.prepare('PRAGMA table_info(flows)').all().map(c => c.name));
    for (const c of ['domain', 'domain_src']) if (!cols.has(c)) db.exec(`ALTER TABLE flows ADD COLUMN ${c} TEXT DEFAULT ''`);
  }
  return db;
}
export function tx(db, fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }
