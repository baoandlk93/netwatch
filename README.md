# NetWatch: giám sát dữ liệu ra/vào mạng bệnh viện

Nhận log từ FortiGate, hiện lưu lượng theo máy, VLAN, ứng dụng và trang web, cảnh báo bất thường, và quản lý danh sách IP/trang web bị chặn.

Chạy trên một máy Windows trong mạng. Mặc định giao diện chỉ mở được tại chính máy đó: http://127.0.0.1:3000. Muốn máy khác dùng được, xem mục 7.

Các IP trong tài liệu chỉ là ví dụ: `192.168.10.2` là máy cài NetWatch, `192.168.10.1` là FortiGate. Hãy thay bằng IP của bạn.

Tải về: bấm **Code → Download ZIP** rồi giải nén.

Cần **Node.js 22.13 trở lên** (bản LTS, file .msi cài cho toàn máy). Không cần `npm install`.

## 1. Xem thử với dữ liệu giả
Nháy đúp `xem-thu.bat`. Không đụng tới FortiGate. Đóng cửa sổ đen để dừng.

## 2. Cài thật
Đóng bản xem thử trước. Mở PowerShell bằng quyền Administrator tại thư mục này:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```
Lần đầu script tạo `C:\NetWatch\config.json` và mở để bạn sửa. Sửa xong chạy lại lệnh trên.

Script sẽ: chép app vào `C:\NetWatch`, mở UDP 5514 chỉ cho FortiGate, tạo tác vụ `NetWatch` tự bật cùng Windows bằng tài khoản LOCAL SERVICE, tắt chế độ ngủ khi cắm điện.

Trong `config.json` cần kiểm tra:
- `syslog.allowFrom`: IP FortiGate phía máy cài NetWatch.
- `wanInterfaces`: tên cổng FortiGate nối lên MikroTik.
- `vlans`: đủ các VLAN, đúng tên và dải mạng.

## 3. FortiGate
Xem `syslogd2` đã dùng cho việc khác chưa. Nếu rồi, dùng `syslogd3` hoặc `syslogd4`:
```
show log syslogd2 setting
```
```
config log syslogd2 setting
    set status enable
    set server "192.168.10.2"
    set mode udp
    set port 5514
    set source-ip "192.168.10.1"
    set format default
end
config log syslogd2 filter
    set severity information
    set forward-traffic enable
end
```
Bật log cho từng policy, bắt đầu với một policy:
```
config firewall policy
    edit <ID>
        set logtraffic all
    next
end
```
Để thấy log kết nối bị chặn bởi policy mặc định:
```
config log setting
    set fwpolicy-implicit-log enable
end
```
Kiểm tra gói đã gửi: `diagnose sniffer packet any 'host 192.168.10.2 and udp port 5514' 4`

### Hiện tên miền (trang **Trang web**)
Log traffic thường chỉ có IP. FortiGate chỉ gửi tên miền khi policy bật Web Filter hoặc DNS Filter. Xem mục 6.

## 4. SNMP (tùy chọn, để xem băng thông trực tiếp)
Đặt `"enabled": true` và điền mật khẩu trong `config.json`.

FortiGate:
```
config system snmp sysinfo
    set status enable
end
config system snmp user
    edit "netwatch"
        set security-level auth-priv
        set auth-proto sha256
        set auth-pwd <mật khẩu xác thực>
        set priv-proto aes
        set priv-pwd <mật khẩu mã hóa>
    next
end
config system interface
    edit "internal2"
        append allowaccess snmp
    next
end
```
MikroTik (RouterOS 7). Cần policy FortiGate cho 192.168.10.2 tới MikroTik, UDP 161:
```
/snmp community add name=netwatch addresses=192.168.10.2/32 security=private read-access=yes write-access=no authentication-protocol=SHA1 authentication-password="<mật khẩu xác thực>" encryption-protocol=AES encryption-password="<mật khẩu mã hóa>"
/snmp set enabled=yes
```
`addresses` phải là IP mà MikroTik nhìn thấy. Nếu FortiGate NAT chiều này thì đó là IP cổng WAN của FortiGate.

Tên interface sai thì trang **Hệ thống** sẽ liệt kê các tên đang có.

## 5. Sau khi sửa config
```powershell
Stop-ScheduledTask NetWatch; Start-Sleep 3; Start-ScheduledTask NetWatch
```

## 6. Tên miền và chặn truy cập
### Hiện tên miền
Áp dụng cho **một** policy ra Internet trước, dùng thử rồi mới làm với các policy khác. Lượng log sẽ tăng nhiều.
```
config webfilter profile
    edit "NetWatch-Web"
        set log-all-url enable
        set web-url-log enable
        config ftgd-wf
            set options error-allow
        end
    next
end
config firewall policy
    edit <ID>
        set utm-status enable
        set ssl-ssh-profile "certificate-inspection"
        set webfilter-profile "NetWatch-Web"
    next
end
```
`certificate-inspection` chỉ đọc tên miền, không giải mã nội dung. Nếu có DNS Filter với `log-all-domain enable` (bước 3 ở trang **Chặn truy cập**), NetWatch còn suy được tên miền từ lượt tra DNS; các dòng đó ghi "(theo DNS)" vì nhiều trang có thể dùng chung một IP.

Cột **Thuộc về** lấy từ danh sách tên miền phổ biến có sẵn trong app. "Chưa rõ" không có nghĩa là trang giả mạo.

### Xem một máy đã vào những trang nào
Trang **Trang web**, chọn **Theo máy trạm** rồi chọn máy. Bấm dấu + ở một trang web để xem từng khung giờ và tên miền con; bấm vào khung giờ để mở từng kết nối. NetWatch chỉ biết tên miền, không biết đường dẫn, nội dung hay người đang ngồi máy. Trình duyệt và phần mềm tự kết nối cũng nằm trong danh sách.

Trang **Tổng quan** xếp hạng 10 trang web theo dung lượng, số kết nối hoặc số máy. Ý nghĩa từng thông số của nhật ký: nút **Giải thích thông số** ở trang **Nhật ký kết nối**.

### Chặn IP, dải IP, trang web
NetWatch không tự chặn. FortiGate lấy danh sách từ `http://192.168.10.2:5515` mỗi phút rồi chặn. Lệnh cài một lần trên FortiGate nằm ở trang **Chặn truy cập**, phần hướng dẫn. NetWatch tắt thì FortiGate vẫn giữ danh sách đã lấy lần cuối.

Mục `blocking` trong `config.json` (không có thì dùng mặc định):
| Mục | Ý nghĩa |
|---|---|
| `enabled` | `false` để tắt cổng phát danh sách |
| `port` | Cổng TCP, mặc định 5515, chỉ các IP trong `syslog.allowFrom` lấy được |
| `protect` | IP, dải IP, tên miền không bao giờ được chặn, vd. máy chủ của nhà cung cấp phần mềm |

Dải mạng nội bộ luôn bị từ chối, nên không dùng tính năng này để cắt mạng một máy trong bệnh viện. Chưa hỗ trợ IPv6.

Nâng cấp từ bản cũ: chạy lại `scripts\install.ps1` để mở cổng 5515 cho FortiGate. Dữ liệu và `config.json` được giữ nguyên.

## 7. Tài khoản và truy cập từ máy khác
Lần đầu mở http://127.0.0.1:3000 **tại máy cài NetWatch**, app yêu cầu tạo tài khoản quản trị. Sau đó tạo thêm tài khoản ở trang **Tài khoản**:
- **Quản trị**: chặn/bỏ chặn, sửa thông tin máy, xử lý cảnh báo, quản lý tài khoản.
- **Chỉ xem**: xem mọi trang, không sửa được gì. Lưu ý người này xem được cả lịch sử truy cập web của các máy.

Để mở cho mạng nội bộ, sửa `config.json` rồi chạy lại `scripts\install.ps1`:
```json
"web": { "port": 3000, "lan": true, "lanAllow": [] }
```
Máy khác vào `https://<IP máy cài NetWatch>:3000`. `lanAllow` để trống thì mọi dải IP nội bộ đều vào được trang đăng nhập; nên bỏ WiFi khách ra bằng cách chỉ khai báo các dải cần dùng, vd. `["192.168.10.0/24"]`. Máy ở VLAN khác cần thêm policy FortiGate tới TCP 3000.

Trình duyệt sẽ cảnh báo vì chứng chỉ do app tự tạo. Để hết cảnh báo, cài `C:\NetWatch\data\https.crt` vào **Trusted Root Certification Authorities** trên máy trạm. Không chia sẻ `https.key`.

Quên mật khẩu quản trị: mở PowerShell bằng quyền Administrator tại `C:\NetWatch` rồi chạy:
```powershell
node --no-warnings app\server.cjs --reset-admin admin
```

## Cảnh báo (mục `alerts`)
| Mục | Ý nghĩa |
|---|---|
| `uploadSpike` | Một máy gửi ra ngoài quá `minMB` trong 15 phút và gấp `timesNormal` lần bình thường |
| `restrictedVlans` | Tên các VLAN không được ra Internet, vd. thiết bị y tế, camera |
| `sensitivePorts` | Kết nối vào các cổng này từ quốc gia ngoài `allowedCountries` |
| `denyBurst` | Một máy bị chặn quá `count` lần trong 5 phút |
| `watches` | Báo khi không thấy kết nối backup. Tắt sẵn, kiểm tra IP/cổng/lịch rồi bật |
| `noLogMinutes` | Không nhận được log |

Cảnh báo chỉ hiện trong giao diện, không gửi email hay Telegram.

## Lỗi thường gặp
| Hiện tượng | Kiểm tra |
|---|---|
| Không có log | Trang Hệ thống có báo từ chối IP không; Windows có rule **chặn** `node.exe` không (rule chặn luôn thắng) |
| Dữ liệu ra bị tính là nội bộ | `wanInterfaces` hoặc `role` của interface |
| Tên ứng dụng chỉ là HTTPS | Policy chưa bật Application Control |
| Không thấy IP thật từ ngoài vào | MikroTik đang masquerade chiều vào |

Log của app: `C:\NetWatch\data\netwatch.log`. Gỡ: `scripts\uninstall.ps1` (thêm `-DeleteData` để xóa dữ liệu).

## Sửa mã nguồn
`npm install`, sửa trong `server/` hoặc `web/`, rồi `npm run build` và `npm test`.

## Giấy phép
[MIT](LICENSE)
