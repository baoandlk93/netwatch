const MB = 1048576, H = 3600_000, fmt = b => b >= 1024 * MB ? (b / 1024 / MB).toFixed(1) + ' GB' : Math.round(b / MB) + ' MB';
export function makeAlerts(db, cfg, startedAt, emit) {
  const a = cfg.alerts || {};
  const find = db.prepare('SELECT id FROM alerts WHERE key=?2 AND ((acked=0 AND last_ts>?1) OR ts>?1) ORDER BY id DESC LIMIT 1');
  const upd = db.prepare('UPDATE alerts SET last_ts=?,detail=? WHERE id=?');
  const ins = db.prepare('INSERT INTO alerts(ts,last_ts,rule,sev,key,title,detail,host) VALUES(?,?,?,?,?,?,?,?)');
  const raise = (now, rule, sev, key, title, detail, host = '') => {
    const k = rule + '|' + key, e = find.get(now - 24 * H, k);
    if (e) upd.run(now, detail, e.id); else { ins.run(now, now, rule, sev, k, title, detail, host); emit({ title, sev }); }
  };
  const m = n => Array(n).fill('?').join(',');
  return function run(now, lastLog) {
    if (now - Math.max(lastLog || 0, startedAt) > (a.noLogMinutes ?? 10) * 60000)
      raise(now, 'nolog', 'critical', 'x', 'Không nhận được log FortiGate', `Đã hơn ${a.noLogMinutes ?? 10} phút không có log. Kiểm tra syslogd2 và tường lửa Windows.`);
    const up = a.uploadSpike;
    if (up?.enabled) {
      const lim = up.minMB * MB;
      for (const r of db.prepare(`SELECT host,sum(bo) b FROM agg_min WHERE ts>? AND dir='out' GROUP BY host HAVING b>?`).all(now - 15 * 60000, lim)) {
        if ((up.ignoreHosts || []).includes(r.host)) continue;
        const h = db.prepare(`SELECT sum(bo) b, min(ts) t FROM agg_hour WHERE host=? AND dir='out' AND ts>? AND ts<?`).get(r.host, now - 7 * 24 * H, now - H);
        const avg = h.t ? h.b / Math.max(1, (now - H - h.t) / 900_000) : 0;
        if (r.b > avg * (up.timesNormal ?? 3)) raise(now, 'upload', 'serious', r.host, 'Gửi dữ liệu ra ngoài tăng vọt', `${r.host} gửi ra ${fmt(r.b)} trong 15 phút (bình thường khoảng ${fmt(avg)}).`, r.host);
      }
    }
    const rv = a.restrictedVlans || [];
    if (rv.length) for (const r of db.prepare(`SELECT host,vlan,sum(bi+bo) b,sum(n) n FROM agg_min WHERE ts>? AND dir='out' AND vlan IN(${m(rv.length)}) GROUP BY host,vlan HAVING n>0`).all(now - 5 * 60000, ...rv))
      raise(now, 'restricted', 'critical', r.host, 'VLAN hạn chế truy cập Internet', `${r.host} (${r.vlan}) có ${r.n} kết nối ra Internet trong 5 phút.`, r.host);
    const sp = a.sensitivePorts;
    if (sp?.enabled && sp.ports.length) {
      const ok = sp.allowedCountries || [];
      for (const r of db.prepare(`SELECT peer,peer_label c,host,group_concat(DISTINCT dst_port) p,count(*) n FROM flows WHERE ts>? AND dir='in' AND denied=0 AND dst_port IN(${m(sp.ports.length)})
        ${ok.length ? `AND peer_label NOT IN(${m(ok.length)})` : ''} GROUP BY peer,host LIMIT 50`).all(now - 5 * 60000, ...sp.ports, ...ok))
        raise(now, 'inbound', 'serious', r.peer + r.host, 'Truy cập lạ vào dịch vụ công khai', `${r.peer} (${r.c}) kết nối tới ${r.host}, cổng ${r.p}.`, r.host);
    }
    const dn = a.denyBurst;
    if (dn?.enabled) for (const r of db.prepare(`SELECT host,sum(d) d FROM agg_min WHERE ts>? AND dir<>'in' GROUP BY host HAVING d>?`).all(now - 5 * 60000, dn.count))
      raise(now, 'deny', 'warning', r.host, 'Máy bị chặn liên tục', `${r.host} bị chặn ${r.d} kết nối trong 5 phút, có thể đang quét mạng hoặc cấu hình sai.`, r.host);
    for (const w of a.watches || []) {
      if (!w.enabled) continue;
      const r = db.prepare(`SELECT max(ts) t FROM flows WHERE host=? AND dst_port=? AND denied=0 AND bi+bo+bl>?`).get(w.host, w.port, (w.minMB || 0) * MB);
      const ref = r.t || db.prepare('SELECT min(ts) t FROM agg_hour').get().t || now;
      if (now - ref > w.maxSilentHours * H) raise(now, 'watch', 'critical', w.name, `${w.name} không chạy`, `Không thấy kết nối tới ${w.host}:${w.port} trong ${w.maxSilentHours} giờ qua.`, w.host);
    }
  };
}
