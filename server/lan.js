// Mở giao diện cho mạng nội bộ qua HTTPS, chứng chỉ tự ký tạo sẵn trong thư mục data.
import crypto from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import https from 'node:https'; import net from 'node:net'; import os from 'node:os';
import { inCidr, isPrivate } from './lib.js';
const tlv = (t, ...b) => { const v = Buffer.concat(b), n = v.length; return Buffer.concat([Buffer.from(n < 128 ? [t, n] : n < 256 ? [t, 0x81, n] : [t, 0x82, n >> 8, n & 255]), v]); };
const seq = (...b) => tlv(0x30, ...b), oid = h => tlv(6, Buffer.from(h, 'hex')), oct = b => tlv(4, b), utc = d => tlv(0x17, Buffer.from(d.toISOString().replace(/^..|[-:T]|\.\d+/g, ''))), TRUE = Buffer.from([1, 1, 255]);

export function makeCert(ip, names, years = 5) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), alg = seq(oid('2a8648ce3d040302')), serial = crypto.randomBytes(16); serial[0] = serial[0] & 0x7f | 1;
  const cn = seq(tlv(0x31, seq(oid('550403'), tlv(0x0c, Buffer.from('NetWatch ' + ip))))), now = Date.now();
  const san = seq(tlv(0x87, Buffer.from(ip.split('.').map(Number))), ...names.map(n => tlv(0x82, Buffer.from(n, 'latin1'))));
  const ext = tlv(0xa3, seq(seq(oid('551d13'), TRUE, oct(seq())), seq(oid('551d0f'), TRUE, oct(Buffer.from([3, 2, 7, 0x80]))), seq(oid('551d25'), oct(seq(oid('2b06010505070301')))), seq(oid('551d11'), oct(san))));
  const tbs = seq(tlv(0xa0, tlv(2, Buffer.from([2]))), tlv(2, serial), alg, cn, seq(utc(new Date(now - 864e5)), utc(new Date(now + years * 365 * 864e5))), cn, publicKey.export({ type: 'spki', format: 'der' }), ext);
  const der = seq(tbs, alg, tlv(3, Buffer.from([0]), crypto.sign('sha256', tbs, privateKey)));
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n` };
}
function loadCert(dir, ip, names) {
  const kf = path.join(dir, 'https.key'), cf = path.join(dir, 'https.crt');
  try { const key = fs.readFileSync(kf, 'utf8'), cert = fs.readFileSync(cf, 'utf8'), x = new crypto.X509Certificate(cert); if (x.checkIP(ip) && Date.parse(x.validTo) - Date.now() > 30 * 864e5 && x.checkPrivateKey(crypto.createPrivateKey(key))) return { key, cert }; } catch { /* tạo mới */ }
  const c = makeCert(ip, names); fs.writeFileSync(kf, c.key, { mode: 0o600 }); fs.writeFileSync(cf, c.cert); return c;
}
export const lanNames = () => { const h = os.hostname().toLowerCase(); return /^[a-z0-9][a-z0-9-]*$/.test(h) ? [h] : []; };

export function startLan(handler, { host, port, allow, dir }, log) {
  const ok = ip => allow?.length ? allow.some(c => inCidr(ip, c)) : isPrivate(ip);
  const tls = https.createServer(loadCert(dir, host, lanNames()), handler);
  // Người dùng hay gõ thiếu https:// : chuyển hướng thay vì báo lỗi
  const plain = http.createServer((q, r) => r.writeHead(301, { Location: `https://${host}:${port}/`, Connection: 'close' }).end());
  tls.on('tlsClientError', () => {});
  const listen = () => {
    const srv = net.createServer(s => {
      s.on('error', () => {}); if (!ok((s.remoteAddress || '').replace(/^::ffff:/, ''))) return s.destroy();
      const t = setTimeout(() => s.destroy(), 10_000); s.once('close', () => clearTimeout(t));
      s.once('data', b => { clearTimeout(t); s.pause(); s.unshift(b); (b[0] === 0x16 ? tls : plain).emit('connection', s); process.nextTick(() => s.resume()); });
    });
    srv.on('error', e => { log(`Chưa mở được giao diện nội bộ ${host}:${port} (${e.code || e.message}), thử lại sau 10 giây`); setTimeout(listen, 10_000); });
    srv.listen(port, host, () => log(`Giao diện cho mạng nội bộ: https://${host}:${port}`));
  };
  listen();
}
