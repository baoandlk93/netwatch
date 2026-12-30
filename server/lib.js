// Phân tích log FortiGate + tiện ích IP. Không phụ thuộc thư viện ngoài.
const RE = /(\w+)=(?:"((?:[^"\\]|\\.)*)"|(\S*))/g;
export function parseKV(line) {
  const o = {};
  for (const m of line.matchAll(RE)) o[m[1]] = m[2] !== undefined ? m[2] : m[3];
  return o;
}
const ip4 = s => { const p = String(s).split('.'); if (p.length !== 4) return null; let n = 0; for (const x of p) { if (!/^\d{1,3}$/.test(x) || +x > 255) return null; n = n * 256 + +x; } return n; };
export const isIp = s => ip4(s) !== null || /^[0-9a-f:.]*:[0-9a-f:.]*$/i.test(s);
export function inCidr(ip, cidr) {
  const [net, bits = '32'] = cidr.split('/'); const a = ip4(ip), b = ip4(net);
  if (a === null || b === null) return false;
  const size = 2 ** (32 - +bits); return Math.floor(a / size) === Math.floor(b / size);
}
const PRIV = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', '169.254.0.0/16', '127.0.0.0/8'];
export const isPrivate = ip => PRIV.some(c => inCidr(ip, c)) || /^(f[cd]|fe[89ab])[0-9a-f]*:/i.test(ip);

// eventtime của FortiOS có thể là giây, ms, µs hoặc ns
export function eventMs(o) {
  const e = o.eventtime;
  if (/^\d{10,19}$/.test(e || '')) return Math.floor(Number(e) / 10 ** (e.length - 13));
  if (o.date && o.time) { const tz = /^[+-]\d{4}$/.test(o.tz || '') ? o.tz.slice(0, 3) + ':' + o.tz.slice(3) : ''; const t = Date.parse(`${o.date}T${o.time}${tz}`); if (!isNaN(t)) return t; }
  return null;
}
const num = v => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 0; };

export function makeNormalizer(cfg) {
  const wan = new Set(cfg.wanInterfaces || []);
  const vlanOf = (ip, intf) => (cfg.vlans || []).find(v => inCidr(ip, v.cidr))?.name || intf || 'Chưa khai báo';
  return function normalize(o, now = Date.now(), trustTime = false) {
    if (o.type !== 'traffic' || !o.srcip || !o.dstip) return null;
    let ts = eventMs(o), skew = false;
    if (ts === null || (!trustTime && Math.abs(ts - now) > 600_000)) { skew = ts !== null; ts = now; }
    const toWan = o.dstintfrole === 'wan' || wan.has(o.dstintf);
    const fromWan = o.srcintfrole === 'wan' || wan.has(o.srcintf);
    let dir;
    if (fromWan && !toWan) dir = 'in';
    else if (toWan && !fromWan) dir = isPrivate(o.dstip) ? 'internal' : 'out'; // vd. quản trị MikroTik: không phải ra Internet
    else if (isPrivate(o.srcip) && !isPrivate(o.dstip)) dir = 'out';
    else if (!isPrivate(o.srcip)) dir = 'in';
    else dir = 'internal';
    // Với VIP/DNAT, tranip mới là máy nội bộ thật
    const realDst = (o.trandisp || '').includes('dnat') && isIp(o.tranip || '') ? o.tranip : o.dstip;
    const host = dir === 'in' ? realDst : o.srcip, peer = dir === 'in' ? o.srcip : realDst;
    const vlan = vlanOf(host, dir === 'in' ? o.dstintf : o.srcintf);
    const country = dir === 'in' ? o.srccountry : o.dstcountry;
    const deny = ['deny', 'blocked', 'block', 'dropped'].includes(o.action) || o.utmaction === 'block';
    const svc = o.service || '';
    const proto = ({ 6: 'TCP', 17: 'UDP', 1: 'ICMP', 58: 'ICMPv6' })[o.proto] || (o.proto ? 'IP/' + o.proto : '');
    const app = o.app && !/^unknown|^unscanned/i.test(o.app) && !/^(tcp|udp)\/\d+$/i.test(o.app) ? o.app
      : svc && !/^(tcp|udp|icmp|ip)\/[\d/]+$/i.test(svc) ? svc : `Khác (${proto || '?'})`;
    return {
      ts, skew, dir, host, peer, vlan, deny, app, proto, service: svc,
      peerLabel: dir === 'internal' ? vlanOf(peer, o.dstintf) : (!country || country === 'Reserved' ? 'Không rõ' : country),
      srcIp: o.srcip, srcPort: num(o.srcport), srcIf: o.srcintf || '', dstIp: realDst, dstPort: num(o.dstport), dstIf: o.dstintf || '',
      policy: o.policyname || o.policyid || '', duration: num(o.duration), hostName: dir === 'in' ? '' : (o.srcname || ''),
      sent: num(o.sentbyte), rcvd: num(o.rcvdbyte),
      dSent: o.sentdelta === undefined ? null : num(o.sentdelta), dRcvd: o.rcvddelta === undefined ? null : num(o.rcvddelta),
      interim: /20$/.test(o.logid || '') && (o.logid || '').length >= 5 && Number(o.logid.slice(-6)) === 20,
      skey: [o.vd || '', o.sessionid || '', o.srcip, o.srcport || 0, o.dstip, o.dstport || 0, o.proto || ''].join('|'),
      hasSession: !!o.sessionid && o.sessionid !== '0',
    };
  };
}
