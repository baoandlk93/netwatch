// Ghép tên miền vào kết nối. Log traffic của FortiGate thường không có tên miền; tên miền nằm trong
// log UTM (webfilter / app-ctrl / ssl: trường hostname, sni) và log DNS (qname + ipaddr).
import { parse } from 'tldts';
import { eventMs, isIp, isPrivate } from './lib.js';

// Tên miền đầy đủ + tên miền chính (vd. a.b.moh.gov.vn → moh.gov.vn). Trả null nếu không phải tên miền Internet
export function siteOf(name) {
  const p = parse(String(name || '').trim().toLowerCase().replace(/\.$/, ''));
  if (p.isIp || !p.domain || !p.isIcann || p.publicSuffix === 'arpa' || p.publicSuffix?.endsWith('.arpa')) return null;
  return { domain: p.hostname, site: p.domain };
}

// Chủ sở hữu của các tên miền phổ biến. Không có trong bảng = chưa biết, không có nghĩa là giả mạo
const OWNERS = {
  Google: 'google.com google.com.vn googleapis.com gstatic.com googleusercontent.com gvt1.com gvt2.com gmail.com google-analytics.com googletagmanager.com doubleclick.net googlesyndication.com googleadservices.com android.com',
  'YouTube (Google)': 'youtube.com googlevideo.com ytimg.com youtu.be ggpht.com youtube-nocookie.com',
  'Facebook (Meta)': 'facebook.com fbcdn.net facebook.net fb.com messenger.com', 'Instagram (Meta)': 'instagram.com cdninstagram.com', 'WhatsApp (Meta)': 'whatsapp.com whatsapp.net',
  Zalo: 'zalo.me zaloapp.com zadn.vn zdn.vn', TikTok: 'tiktok.com tiktokcdn.com tiktokv.com',
  Microsoft: 'microsoft.com windowsupdate.com windows.com windows.net live.com office.com office365.com office.net outlook.com msn.com bing.com skype.com msftconnecttest.com microsoftonline.com sharepoint.com onedrive.com azure.com',
  Apple: 'apple.com icloud.com mzstatic.com', Amazon: 'amazon.com amazonaws.com cloudfront.net', Cloudflare: 'cloudflare.com', Akamai: 'akamai.net akamaized.net akamaiedge.net',
  VNPT: 'vnpt.vn vnpt.com.vn', Viettel: 'viettel.vn viettel.com.vn', FPT: 'fpt.vn fpt.com.vn', Telegram: 'telegram.org t.me', OpenAI: 'openai.com chatgpt.com', Fortinet: 'fortinet.com fortinet.net fortiguard.com',
};
const OWNER = new Map(Object.entries(OWNERS).flatMap(([k, v]) => v.split(' ').map(d => [d, k])));
export const ownerOf = site => OWNER.get(site) || (/(^|\.)gov\.vn$/.test(site) ? 'Cơ quan nhà nước Việt Nam' : '');

const BLOCKED = new Set(['block', 'blocked', 'redirect', 'deny', 'dropped']);
class Lru extends Map {
  constructor(max) { super(); this.max = max; }
  put(k, v) { this.delete(k); this.set(k, v); if (this.size > this.max) this.delete(this.keys().next().value); }
}

export function makeDomains({ dnsTtl = 6 * 36e5, sessionTtl = 24 * 36e5 } = {}) {
  const sess = new Lru(100_000), dns = new Lru(200_000);
  const key = o => [o.vd || '', o.sessionid, o.srcip].join('|');
  const fresh = (e, now, ttl) => e && now - e.t < ttl ? e : null;
  return {
    // Nhận log UTM. Trả { used, event }: event là một lượt tra DNS cần ghi vào thống kê
    observe(o, now = Date.now(), trustTime = false) {
      if (o.type !== 'utm') return { used: false };
      if (o.subtype === 'dns') {
        const s = siteOf(o.qname); if (!s) return { used: false };
        const blocked = BLOCKED.has(o.action);
        // Bị chặn thì ipaddr là trang báo chặn, không phải địa chỉ thật
        if (!blocked) for (const ip of (o.ipaddr || '').split(/[\s,;]+/)) if (ip && isIp(ip) && !isPrivate(ip)) { const e = { ...s, t: now }; dns.put(o.srcip + '|' + ip, e); dns.put(ip, e); }
        const query = o.eventtype === 'dns-query';
        if (!o.srcip || !isPrivate(o.srcip) || (!query && !blocked)) return { used: true };
        let ts = eventMs(o); if (ts === null || (!trustTime && Math.abs(ts - now) > 600_000)) ts = now;
        return { used: true, event: { dnsOnly: true, ts, host: o.srcip, ...s, q: query ? 1 : 0, d: blocked ? 1 : 0 } };
      }
      const s = siteOf(o.hostname) || siteOf(o.sni);
      if (!s || !o.sessionid || o.sessionid === '0') return { used: false };
      sess.put(key(o), { ...s, t: now });
      return { used: true };
    },
    // Gắn tên miền vào một kết nối đi ra ngoài. src 'log': FortiGate ghi đúng phiên này; 'dns': suy từ lượt tra DNS trước đó
    attach(f, o, now = Date.now()) {
      if (f.dir !== 'out') return f;
      let s = siteOf(o.hostname), src = 'log';
      if (!s && f.hasSession) { const k = key(o); s = fresh(sess.get(k), now, sessionTtl); if (!f.interim) sess.delete(k); }
      if (!s) { s = fresh(dns.get(f.host + '|' + f.peer), now, dnsTtl) || fresh(dns.get(f.peer), now, dnsTtl); src = 'dns'; }
      if (s) { f.domain = s.domain; f.site = s.site; f.domainSrc = src; }
      return f;
    },
  };
}
