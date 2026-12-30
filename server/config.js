import fs from 'node:fs';
import { isIp } from './lib.js'; import { parseTarget } from './blocks.js';
export function loadConfig(file, demo) {
  if (!fs.existsSync(file)) { if (demo) return { hospital: 'Bệnh viện (minh họa)', web: { port: 3000 } }; throw new Error(`Không thấy ${file}. Hãy chép config.example.json thành config.json rồi sửa.`); }
  let c; try { c = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { throw new Error(`config.json sai cú pháp: ${e.message}`); }
  const err = [];
  if (!isIp(c.syslog?.bind || '')) err.push('syslog.bind phải là một địa chỉ IP');
  if (!(c.syslog?.allowFrom || []).length) err.push('syslog.allowFrom phải có IP của FortiGate');
  for (const v of c.vlans || []) if (!v.name || !/^[\d.]+\/([0-9]|[12]\d|3[0-2])$/.test(v.cidr || '') || !isIp(v.cidr.split('/')[0])) err.push(`VLAN "${v.name}" có cidr không hợp lệ: ${v.cidr}`);
  for (const d of c.snmp?.devices || []) if (d.enabled !== false && (!isIp(d.host || '') || !d.user || (d.authPassword || '').length < 8 || (d.privPassword || '').length < 8)) err.push(`SNMP "${d.name}": cần host, user và hai mật khẩu từ 8 ký tự`);
  const w = c.web || {};
  if (w.lan !== undefined && typeof w.lan !== 'boolean') err.push('web.lan phải là true hoặc false');
  if (w.lanAllow !== undefined && !Array.isArray(w.lanAllow)) err.push('web.lanAllow phải là một danh sách dải mạng');
  else for (const x of w.lanAllow || []) if (!/^[\d.]+(\/([0-9]|[12]\d|3[0-2]))?$/.test(x) || !isIp(String(x).split('/')[0])) err.push(`web.lanAllow không hợp lệ: ${x}`);
  if (w.lan && (/^(127\.|0\.0\.0\.0$)/.test(c.syslog?.bind || '') || (c.syslog?.bind || '').includes(':'))) err.push('web.lan cần syslog.bind là IPv4 trong mạng nội bộ của máy này');
  const bk = c.blocking || {};
  if (bk.port !== undefined && !(Number.isInteger(bk.port) && bk.port > 0 && bk.port < 65536 && bk.port !== (c.web?.port || 3000))) err.push('blocking.port phải từ 1 đến 65535 và khác web.port');
  if (bk.protect !== undefined && !Array.isArray(bk.protect)) err.push('blocking.protect phải là một danh sách');
  else for (const p of bk.protect || []) { const e = parseTarget(p).error; if (e && !e.startsWith('Trùng dải mạng')) err.push(`blocking.protect "${p}": ${e}`); }
  if (err.length) throw new Error('config.json chưa đúng:\n - ' + err.join('\n - '));
  return c;
}
