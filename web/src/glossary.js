// Lời giải thích nhật ký cho người không chuyên. Sửa câu chữ ở đây, giao diện tự đổi theo
import { bytes, dt } from './util.js';

const PORTS = {
  20: 'truyền tệp FTP', 21: 'truyền tệp FTP', 22: 'quản trị từ xa SSH', 23: 'quản trị từ xa Telnet, không mã hóa', 25: 'gửi email', 53: 'tra tên miền (DNS)', 67: 'cấp địa chỉ IP (DHCP)',
  80: 'web không mã hóa (HTTP)', 104: 'ảnh y khoa DICOM', 110: 'nhận email', 123: 'đồng bộ giờ', 137: 'chia sẻ tệp Windows', 139: 'chia sẻ tệp Windows', 143: 'nhận email', 161: 'giám sát thiết bị SNMP',
  389: 'danh bạ tài khoản LDAP', 443: 'web có mã hóa (HTTPS)', 445: 'chia sẻ tệp Windows', 465: 'gửi email có mã hóa', 587: 'gửi email có mã hóa', 853: 'tra tên miền có mã hóa', 993: 'nhận email có mã hóa', 995: 'nhận email có mã hóa',
  1433: 'cơ sở dữ liệu SQL Server', 1521: 'cơ sở dữ liệu Oracle', 3306: 'cơ sở dữ liệu MySQL', 3389: 'điều khiển máy từ xa (Remote Desktop)', 5432: 'cơ sở dữ liệu PostgreSQL', 5900: 'điều khiển máy từ xa (VNC)', 8080: 'web, cổng phụ', 8443: 'web có mã hóa, cổng phụ', 9100: 'máy in mạng'
};
export const portName = p => PORTS[p] || '';
const hasPort = r => r.proto === 'TCP' || r.proto === 'UDP';

const secs = s => {
  s = Math.max(0, Math.round(Number(s) || 0));
  if (s < 60) return `${s} giây`;
  const m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h ? `${h} giờ${m % 60 ? ` ${m % 60} phút` : ''}` : `${m} phút${s % 60 ? ` ${s % 60} giây` : ''}`;
};

// Mỗi mục: tên, ý nghĩa, cách đọc. value(r): giá trị của một dòng nhật ký cụ thể
export const FIELDS = [
  { key: 'ts', label: 'Thời gian', what: 'Lúc FortiGate ghi dòng nhật ký, thường là khi kết nối kết thúc.', read: 'Muốn biết kết nối mở lúc nào, xem mục Bắt đầu.', value: r => dt(r.ts) },
  { key: 'start', label: 'Bắt đầu', what: 'Lúc kết nối được mở.', read: 'NetWatch tính bằng cách lấy thời gian ghi trừ thời lượng.', value: r => dt(r.first_ts) },
  { key: 'duration', label: 'Thời lượng', what: 'Kết nối giữ mở trong bao lâu.', read: 'Không phải thời gian người dùng ngồi xem. Trình duyệt có thể giữ kết nối dù trang đã đóng.', value: r => secs(r.duration) },
  { key: 'dir', label: 'Chiều', what: 'Phía nào mở kết nối trước. Ra: máy trong bệnh viện gọi ra Internet. Vào: máy ngoài Internet gọi vào bệnh viện. Nội bộ: hai máy trong bệnh viện gọi nhau.', read: 'Lướt web, xem video đều là chiều Ra, dù dữ liệu chủ yếu tải về.', value: r => ({ out: 'Ra: máy bệnh viện gọi ra Internet', in: 'Vào: bên ngoài gọi vào bệnh viện', internal: 'Nội bộ: hai máy trong bệnh viện' })[r.dir] },
  { key: 'host', label: 'Máy nội bộ', what: 'Máy phía bệnh viện: tên máy (nếu biết), địa chỉ IP và VLAN.', read: 'IP cho biết máy, không cho biết người đang ngồi máy. Khi bên ngoài dò quét, đây có thể là địa chỉ của chính tường lửa.', value: r => [r.name, r.host].filter(Boolean).join(' · ') },
  { key: 'vlan', label: 'VLAN', what: 'Nhóm mạng mà máy thuộc về, thường chia theo khoa hoặc loại thiết bị.', read: 'NetWatch xác định theo dải IP khai báo trong config.json.', value: r => r.vlan },
  { key: 'dept', label: 'Khoa / Phòng', what: 'Nơi đặt máy, do quản trị nhập ở trang Máy trong mạng.', read: 'Trống nghĩa là chưa ai nhập.', value: r => r.dept || 'Chưa gán' },
  { key: 'peer', label: 'Kết nối với', what: 'Địa chỉ IP của phía bên kia.', read: 'Nhiều trang web có thể dùng chung một IP, nên hãy ưu tiên xem tên miền.', value: r => r.peer },
  { key: 'domain', label: 'Tên miền', what: 'Tên trang web hoặc dịch vụ mà máy kết nối tới.', read: 'Ghi "(theo DNS)" là suy ra từ lượt tra tên miền trước đó, có thể sai. Trống là FortiGate không gửi tên. NetWatch không biết người dùng xem bài nào trong trang.', value: r => r.domain ? r.domain + (r.domain_src === 'dns' ? ' (theo DNS, có thể sai)' : '') : 'Không có thông tin' },
  { key: 'label', label: 'Quốc gia / VLAN đích', what: 'Kết nối Internet: quốc gia của địa chỉ IP bên ngoài. Kết nối nội bộ: VLAN của máy bên kia.', read: 'Đây là nơi đăng ký IP, không hẳn là nước của công ty. Trang Việt Nam vẫn có thể đặt máy chủ ở nước ngoài.', value: r => r.peer_label || 'Không rõ' },
  { key: 'port', label: 'Cổng', what: 'Số cho biết loại dịch vụ ở phía nhận kết nối.', read: 'Ví dụ 443 là web có mã hóa, 3389 là điều khiển máy từ xa. Cổng chỉ gợi ý loại dịch vụ, không khẳng định.', value: r => hasPort(r) ? [r.dst_port, portName(r.dst_port)].filter(Boolean).join(' · ') : 'Không dùng cổng' },
  { key: 'proto', label: 'Giao thức', what: 'Cách truyền dữ liệu. TCP có kiểm tra đủ dữ liệu. UDP nhanh hơn, hay dùng cho video, gọi thoại, DNS. ICMP là lệnh kiểm tra mạng như ping.', read: 'Chỉ cần quan tâm khi dò lỗi kỹ thuật.', value: r => r.proto || 'Không rõ' },
  { key: 'app', label: 'Ứng dụng', what: 'Phần mềm hoặc dịch vụ do FortiGate nhận diện, như Zalo, YouTube.', read: '"Khác (TCP)" nghĩa là FortiGate chưa nhận ra, không có nghĩa là nguy hiểm.', value: r => r.app || 'Không rõ' },
  { key: 'service', label: 'Dịch vụ', what: 'Tên dịch vụ FortiGate gán theo cổng và giao thức.', read: 'Kém chính xác hơn mục Ứng dụng.', value: r => r.service || 'Không rõ' },
  { key: 'result', label: 'Kết quả', what: 'Cho phép: kết nối đi qua và đã kết thúc. Chặn: tường lửa không cho, theo policy hoặc bộ lọc web. Đang chạy: chưa nhận được nhật ký kết thúc.', read: 'Bị chặn không đồng nghĩa với tấn công. Nhiều lần chặn từ cùng một máy thì nên kiểm tra.', value: r => r.denied ? 'Chặn' : r.closed ? 'Cho phép' : 'Đang chạy' },
  { key: 'policy', label: 'Policy', what: 'Quy tắc trên tường lửa đã quyết định cho qua hay chặn.', read: 'Số 0 là quy tắc mặc định: không quy tắc nào cho phép nên bị chặn.', value: r => r.policy === '0' ? '0 · quy tắc chặn mặc định' : r.policy || 'Không rõ' },
  { key: 'bi', label: 'Vào', what: 'Lượng dữ liệu từ Internet về bệnh viện trong kết nối này.', read: 'Xem video, tải tệp làm số này lớn.', value: r => r.dir === 'internal' ? 'Không tính cho kết nối nội bộ' : bytes(r.bi) },
  { key: 'bo', label: 'Ra', what: 'Lượng dữ liệu từ bệnh viện gửi ra Internet trong kết nối này.', read: 'Lớn bất thường thì nên hỏi lại: có thể là sao lưu, gửi tệp, hoặc lộ dữ liệu.', value: r => r.dir === 'internal' ? 'Không tính cho kết nối nội bộ' : bytes(r.bo) },
  { key: 'bl', label: 'Nội bộ', what: 'Tổng dữ liệu hai chiều giữa hai máy trong bệnh viện.', read: 'Chỉ tính phần đi qua tường lửa. Hai máy cùng VLAN thường không đi qua nên không thấy ở đây.', value: r => r.dir === 'internal' ? bytes(r.bl) : 'Không phải kết nối nội bộ' },
  { key: 'route', label: 'Nguồn → Đích', what: 'Địa chỉ và cổng của phía mở kết nối, rồi tới phía nhận.', read: 'Cổng nguồn do máy tự chọn ngẫu nhiên, không mang ý nghĩa gì.', value: r => hasPort(r) ? `${r.src_ip}:${r.src_port} → ${r.dst_ip}:${r.dst_port}` : `${r.src_ip} → ${r.dst_ip}` },
  { key: 'intf', label: 'Cổng tường lửa', what: 'Kết nối đi vào FortiGate ở cổng mạng nào và đi ra ở cổng nào.', read: 'Dùng để biết kết nối đi qua đường Internet nào.', value: r => `${r.src_if || '?'} → ${r.dst_if || '?'}` }
];
export const FIELD = Object.fromEntries(FIELDS.map(f => [f.key, f]));

// Diễn giải một dòng nhật ký thành lời
export function explain(r) {
  const host = `${r.name ? `${r.name} (${r.host})` : r.host}${r.vlan ? `, VLAN ${r.vlan}` : ''}${r.dept ? `, ${r.dept}` : ''}`;
  const place = r.dir === 'internal' ? (r.peer_label ? `, VLAN ${r.peer_label}` : '') : r.peer_label && r.peer_label !== 'Không rõ' ? `, ${r.peer_label}` : '';
  const peer = r.domain ? `${r.domain}${r.domain_src === 'dns' ? ' (tên suy từ DNS)' : ''} tại địa chỉ ${r.peer}${place}` : `địa chỉ ${r.peer}${place}`;
  const via = hasPort(r) ? ` qua cổng ${r.dst_port}${portName(r.dst_port) ? `, loại ${portName(r.dst_port)}` : ''}` : r.proto ? ` bằng ${r.proto}` : '';
  const out = [r.dir === 'in' ? `Lúc ${dt(r.first_ts)}, ${peer} từ Internet kết nối vào ${host}${via}.` : `Lúc ${dt(r.first_ts)}, máy ${host} kết nối tới ${peer}${via}.`];
  if (r.app && !r.app.startsWith('Khác (')) out.push(`FortiGate nhận diện là ${r.app}.`);
  const rule = r.policy === '0' ? 'quy tắc chặn mặc định' : r.policy ? `policy ${r.policy}` : '';
  if (r.denied) out.push(`Tường lửa đã chặn kết nối này${rule ? ` (${rule})` : ''}.`);
  else out.push(`Kết nối được cho phép${rule ? ` (${rule})` : ''}, ${r.closed ? `kéo dài ${secs(r.duration)}` : `tới lần ghi gần nhất đã mở ${secs(r.duration)} và chưa có nhật ký kết thúc`}.`);
  const all = (r.bi || 0) + (r.bo || 0) + (r.bl || 0);
  if (all) out.push(r.dir === 'internal' ? `Hai máy trao đổi ${bytes(r.bl)}.` : `Dữ liệu về bệnh viện ${bytes(r.bi)}, gửi ra ngoài ${bytes(r.bo)}.`);
  else if (!r.denied) out.push('Không có dữ liệu nào được trao đổi.');
  return out.join(' ');
}
