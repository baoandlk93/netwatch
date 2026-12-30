// Sinh log giả đúng định dạng FortiGate, đi qua cùng bộ phân tích như log thật.
export const demoVlans = [['Khám bệnh', 10], ['Nội trú', 20], ['Cận lâm sàng', 30], ['Thiết bị y tế', 40], ['Hành chính', 50], ['Quản trị', 60], ['Máy chủ', 70], ['Camera', 80], ['WiFi khách', 90], ['DMZ', 100]]
  .map(([name, n]) => ({ name, cidr: `10.99.${n}.0/24` }));
const R = Math.random, pick = a => a[Math.floor(R() * a.length)], exp = m => Math.floor(-Math.log(1 - R()) * m * (m > 1000 ? 8 : 1));
const APPS = [['HTTPS.BROWSER', 443, 9e4, 9e5, 30], ['Zalo', 443, 2e5, 4e5, 14], ['YouTube', 443, 6e4, 8e6, 6], ['Google.Drive', 443, 1.5e6, 9e5, 5], ['Microsoft.Update', 443, 3e4, 5e6, 4], ['Facebook', 443, 8e4, 1.5e6, 9], ['DNS', 53, 80, 220, 22], ['Gmail', 443, 3e5, 3e5, 5]];
const bag = APPS.flatMap(a => Array(a[4]).fill(a)), CC = ['Vietnam', 'Vietnam', 'Vietnam', 'Singapore', 'United States', 'Hong Kong', 'Japan'];
const W = { 10: 9, 20: 7, 30: 3, 40: .15, 50: 9, 60: 3, 70: 2, 80: .2, 90: 12, 100: 1 };
const vbag = Object.entries(W).flatMap(([k, w]) => Array(Math.ceil(w * 7)).fill(+k));
let sid = Math.floor(R() * 1e8);
const pub = () => pick(['203.0.113.', '198.51.100.', '192.0.2.']) + (1 + Math.floor(R() * 254)); // dải IP dành cho tài liệu
const line = (t, o) => `<189>date=x time=x devname="DEMO" eventtime=${BigInt(Math.floor(t)) * 1000000n} tz="+0700" type="traffic" subtype="forward" vd="root" ` + Object.entries(o).map(([k, v]) => typeof v === 'number' ? `${k}=${v}` : `${k}="${v}"`).join(' ');
const SITES = { 'HTTPS.BROWSER': ['vnexpress.net', 'www.moh.gov.vn', 'dantri.com.vn', 'baohiemxahoi.gov.vn', 'vi.wikipedia.org'], Zalo: ['chat.zalo.me', 'jr.chat.zalo.me', 'photo-stal-1.zdn.vn'], YouTube: ['www.youtube.com', 'rr3---sn-8pxuuxa.googlevideo.com', 'i.ytimg.com'], 'Google.Drive': ['drive.google.com', 'www.googleapis.com'], 'Microsoft.Update': ['fe2cr.update.microsoft.com', 'download.windowsupdate.com'], Facebook: ['www.facebook.com', 'scontent.fsgn5-1.fna.fbcdn.net'], Gmail: ['mail.google.com'] };
export function demoLine(t) {
  const n = pick(vbag), h = 10 + Math.floor(R() * (n === 90 ? 40 : 14)), src = `10.99.${n}.${h}`, x = R();
  const b = { logid: '0000000013', sessionid: ++sid, srcport: 40000 + Math.floor(R() * 20000), proto: 6, policyid: n, duration: exp(40) + 1, action: 'close' };
  if (x < .05) return line(t, { ...b, srcip: pub(), srcintf: 'wan1', srcintfrole: 'wan', dstip: '10.99.0.2', trandisp: 'dnat', tranip: '10.99.100.10', dstintf: 'dmz', dstintfrole: 'dmz', srccountry: R() < .97 ? 'Vietnam' : 'Netherlands', dstcountry: 'Reserved', dstport: pick([443, 443, 8080]), service: 'HTTPS', sentbyte: exp(2e4), rcvdbyte: exp(6e5) });
  if (x < .12) return line(t, { ...b, srcip: pub(), srcintf: 'wan1', srcintfrole: 'wan', dstip: '10.99.0.2', dstintf: 'root', dstintfrole: 'undefined', srccountry: pick(['China', 'Russian Federation', 'United States', 'Netherlands']), dstport: pick([22, 23, 3389, 445, 8080]), service: 'tcp/x', action: 'deny', sentbyte: 0, rcvdbyte: 0 });
  if (x < .34 && n !== 90) return line(t, { ...b, srcip: src, srcintf: 'vlan' + n, srcintfrole: 'lan', dstip: '10.99.70.' + pick([10, 11, 12]), dstintf: 'vlan70', dstintfrole: 'lan', dstcountry: 'Reserved', dstport: pick([443, 1433, 104]), service: pick(['HTTPS', 'MS-SQL', 'DICOM']), sentbyte: exp(n === 30 ? 9e6 : 2e5), rcvdbyte: exp(2e6) });
  const [app, port, s, r] = pick(bag), deny = R() < .03;
  const dst = pub(), utm = SITES[app] ? line(t, { logid: '0317013312', sessionid: b.sessionid, srcip: src, dstip: dst, hostname: pick(SITES[app]), url: '/', action: deny ? 'blocked' : 'passthrough' }).replace('type="traffic" subtype="forward"', 'type="utm" subtype="webfilter"') + '\n' : '';
  return utm + line(t, { ...b, srcip: src, srcname: `PC-${n}-${h}`, srcintf: 'vlan' + n, srcintfrole: 'lan', dstip: dst, dstintf: 'wan1', dstintfrole: 'wan', trandisp: 'snat', transip: '10.99.0.2', dstcountry: pick(CC), dstport: port, proto: port === 53 ? 17 : 6, service: port === 53 ? 'DNS' : 'HTTPS', app, action: deny ? 'deny' : 'close', sentbyte: deny ? 0 : exp(s), rcvdbyte: deny ? 0 : exp(r) });
}
// Một máy hành chính tải dữ liệu lên bất thường, dạng phiên dài với log giữa phiên
export function demoSpike(t, step) {
  const s = 9e7 * step, r = 1e6 * step;
  return line(t, { logid: '0000000020', sessionid: 777, srcport: 51515, proto: 6, policyid: 50, duration: step * 60, action: 'accept', srcip: '10.99.50.17', srcname: 'PC-50-17', srcintf: 'vlan50', srcintfrole: 'lan', dstip: '203.0.113.77', dstintf: 'wan1', dstintfrole: 'wan', dstcountry: 'Singapore', dstport: 443, service: 'HTTPS', app: 'Google.Drive', sentbyte: s, rcvdbyte: r, sentdelta: 9e7, rcvddelta: 1e6 });
}
export const demoHosts = () => { const D = { 10: 'Khoa Khám bệnh', 20: 'Khoa Nội trú', 30: 'Khoa Cận lâm sàng', 50: 'Phòng Hành chính', 60: 'Tổ CNTT' }; return Object.entries(D).flatMap(([n, d]) => Array.from({ length: 14 }, (_, i) => [`10.99.${n}.${10 + i}`, `PC-${n}-${10 + i}`, d])).concat([['10.99.70.10', 'SRV-HIS', 'Máy chủ'], ['10.99.70.11', 'SRV-EMR', 'Máy chủ'], ['10.99.70.12', 'SRV-PACS', 'Máy chủ'], ['10.99.100.10', 'SRV-WEB', 'DMZ']]); };
export const load = t => { const h = new Date(t).getHours(); return h >= 7 && h < 17 ? 1 : h >= 17 && h < 22 ? .4 : .12; };
