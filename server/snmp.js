import snmp from 'net-snmp';
const IF = '1.3.6.1.2.1.31.1.1.1.', FG = '1.3.6.1.4.1.12356.101.4.1.';
const big = v => Buffer.isBuffer(v) ? v.reduce((a, b) => a * 256n + BigInt(b), 0n) : BigInt(v);
export function startSnmp(devices, onSample, onState, every = 10_000) {
  const timers = [];
  for (const d of devices) {
    let s, idx = null, idxAt = 0, last = {}, busy = false;
    const open = () => {
      try { s?.close(); } catch { /* đã đóng */ }
      const A = snmp.AuthProtocols[d.authProtocol || 'sha'], P = snmp.PrivProtocols[d.privProtocol || 'aes'];
      if (!A || !P) throw new Error(`authProtocol/privProtocol không hợp lệ ở thiết bị ${d.name}`);
      s = snmp.createV3Session(d.host, { name: d.user, level: snmp.SecurityLevel.authPriv, authProtocol: A, authKey: d.authPassword, privProtocol: P, privKey: d.privPassword },
        { port: d.port || 161, timeout: 3000, retries: 1, version: snmp.Version3 });
      s.on('error', () => {}); idx = null;
    };
    const names = () => new Promise((ok, no) => { const m = {}; s.subtree(IF + '1', 20, vs => { for (const v of vs) if (!snmp.isVarbindError(v)) m[v.value.toString()] = v.oid.split('.').pop(); }, e => e ? no(e) : ok(m)); });
    const get = oids => new Promise((ok, no) => s.get(oids, (e, v) => e ? no(e) : ok(v)));
    const poll = async () => {
      if (busy) return; busy = true;
      try {
        if (!s) open();
        if (!idx || Date.now() - idxAt > 600_000) { idx = await names(); idxAt = Date.now(); }
        const want = d.interfaces.filter(i => idx[i.name]), miss = d.interfaces.filter(i => !idx[i.name]).map(i => i.name);
        const oids = want.flatMap(i => [IF + '6.' + idx[i.name], IF + '10.' + idx[i.name]]);
        const g = d.type === 'fortigate' ? { cpu: FG + '3.0', mem: FG + '4.0', sessions: FG + '8.0' } : {};
        const all = [...oids, ...Object.values(g)];
        const vb = all.length ? await get(all) : [], now = Date.now();
        want.forEach((i, k) => {
          const a = vb[k * 2], b = vb[k * 2 + 1]; if (snmp.isVarbindError(a) || snmp.isVarbindError(b)) return;
          const cur = { t: now, i: big(a.value), o: big(b.value) }, p = last[i.name]; last[i.name] = cur;
          if (!p || cur.i < p.i || cur.o < p.o || now - p.t > 120_000) return;
          const dt = (now - p.t) / 1000;
          onSample({ ts: now, iface: i.label, in_bps: Math.round(Number(cur.i - p.i) * 8 / dt), out_bps: Math.round(Number(cur.o - p.o) * 8 / dt), dt });
        });
        const gauges = {}; Object.keys(g).forEach((k, n) => { const v = vb[oids.length + n]; if (!snmp.isVarbindError(v)) gauges[k] = Number(v.value); });
        onState({ device: d.name, ok: !miss.length, msg: miss.length ? 'Không tìm thấy interface: ' + miss.join(', ') + '. Hiện có: ' + Object.keys(idx).join(', ') : 'OK', gauges });
        if (miss.length) idx = null;
      } catch (e) { onState({ device: d.name, ok: false, msg: e.message, gauges: {} }); try { s?.close(); } catch { /* */ } s = null; }
      busy = false;
    };
    poll(); timers.push(setInterval(poll, every));
  }
  return () => timers.forEach(clearInterval);
}
