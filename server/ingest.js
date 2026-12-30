import { tx } from './db.js'; import { siteOf } from './domains.js';
export function makeIngest(db) {
  const q = {
    open: db.prepare('SELECT id,sent,rcvd,domain FROM flows WHERE skey=? AND closed=0 ORDER BY id DESC LIMIT 1'),
    ins: db.prepare(`INSERT INTO flows(skey,closed,ts,first_ts,dir,host,vlan,peer,peer_label,src_ip,src_port,src_if,dst_ip,dst_port,dst_if,app,service,proto,denied,policy,duration,bi,bo,bl,sent,rcvd,domain,domain_src)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`),
    upd: db.prepare('UPDATE flows SET closed=?,ts=max(ts,?),app=?,duration=?,bi=?,bo=?,bl=?,sent=?,rcvd=?,domain=?,domain_src=CASE WHEN ?<>\'\' THEN ? ELSE domain_src END WHERE id=?'),
    close: db.prepare('UPDATE flows SET closed=1 WHERE id=?'),
    host: db.prepare(`INSERT INTO hosts(ip,auto_name,first_ts,last_ts) VALUES(?,?,?,?) ON CONFLICT(ip) DO UPDATE SET last_ts=max(ifnull(last_ts,0),excluded.last_ts),
      first_ts=min(ifnull(first_ts,excluded.first_ts),excluded.first_ts), auto_name=CASE WHEN excluded.auto_name<>'' THEN excluded.auto_name ELSE auto_name END`),
  };
  const agg = t => db.prepare(`INSERT INTO ${t} VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO UPDATE SET bi=bi+excluded.bi,bo=bo+excluded.bo,bl=bl+excluded.bl,n=n+excluded.n,d=d+excluded.d`);
  const dom = db.prepare(`INSERT INTO dom_hour VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO UPDATE SET bi=bi+excluded.bi,bo=bo+excluded.bo,n=n+excluded.n,d=d+excluded.d,q=q+excluded.q,dq=dq+excluded.dq`);
  const aMin = agg('agg_min'), aHour = agg('agg_hour');
  // Quy đổi sent/rcvd (theo máy khởi tạo) sang vào/ra (theo bệnh viện)
  const split = (dir, s, r) => dir === 'out' ? [r, s, 0] : dir === 'in' ? [s, r, 0] : [0, 0, s + r];
  return function ingest(list) {
    tx(db, () => {
      for (const f of list) {
        if (f.dnsOnly) { dom.run(f.ts - f.ts % 3600000, f.host, f.site, f.domain, 0, 0, 0, 0, f.q, f.d); continue; }
        const prev = f.hasSession && !f.deny ? q.open.get(f.skey) : undefined;
        const same = prev && f.sent >= prev.sent && f.rcvd >= prev.rcvd;
        let ds, dr;
        // Log giữa phiên ghi số cộng dồn: chỉ cộng phần tăng thêm so với lần trước
        if (same) { ds = f.sent - prev.sent; dr = f.rcvd - prev.rcvd; }
        // Lần đầu thấy một phiên đã chạy từ trước: chỉ tính phần delta
        else { ds = f.dSent ?? f.sent; dr = f.dRcvd ?? f.rcvd; }
        const closed = f.interim ? 0 : 1, tot = split(f.dir, f.sent, f.rcvd), d = split(f.dir, ds, dr);
        if (same) q.upd.run(closed, f.ts, f.app, f.duration, ...tot, f.sent, f.rcvd, f.domain || prev.domain, f.domain || '', f.domainSrc || '', prev.id);
        else {
          if (prev) q.close.run(prev.id);
          q.ins.run(f.skey, closed, f.ts, f.ts - f.duration * 1000, f.dir, f.host, f.vlan, f.peer, f.peerLabel, f.srcIp, f.srcPort, f.srcIf, f.dstIp, f.dstPort, f.dstIf,
            f.app, f.service, f.proto, f.deny ? 1 : 0, String(f.policy), f.duration, ...tot, f.sent, f.rcvd, f.domain || '', f.domainSrc || '');
        }
        const v = [f.host, f.vlan, f.dir, f.app, f.peerLabel, ...d, same || f.deny ? 0 : 1, f.deny ? 1 : 0];
        aMin.run(f.ts - f.ts % 60000, ...v); aHour.run(f.ts - f.ts % 3600000, ...v);
        const dn = f.domain ? f : same && prev.domain ? siteOf(prev.domain) : null;
        if (dn) dom.run(f.ts - f.ts % 3600000, f.host, dn.site, dn.domain, d[0], d[1], v[8], v[9], 0, 0);
        if (f.dir !== 'in' || !f.deny) q.host.run(f.host, f.hostName, f.ts, f.ts);
      }
    });
  };
}
