import React from 'react';
import { Alert as Note, Descriptions, Table, Tag } from 'antd';
import {
  CheckCircleFilled,
  ClockCircleOutlined,
  CloudServerOutlined,
  DatabaseOutlined,
  FileTextOutlined,
  WarningFilled
} from '@ant-design/icons';
import { bytes, dt, int, pct, useApi } from '../util.js';
import { Card, Err, PageHead, PageSkeleton, StatCard } from '../components.jsx';

function gaugeColor(v) {
  if (v >= 85) return 'var(--crit)';
  if (v >= 65) return 'var(--warn)';
  return 'var(--good)';
}

export default function System({ meta }) {
  const { data: s, error, loading, refreshing, updatedAt, reload } = useApi('system', 5000);
  const c = s?.collector;
  const age = c?.lastLog ? Math.max(0, Math.round((s.now - c.lastLog) / 1000)) : null;
  const cmp = s?.compare;

  const warnings = s ? [
    c?.rejected && `Đã từ chối ${int(c.rejected)} gói syslog từ địa chỉ không được phép (gần nhất: ${c.lastRejected}). Nếu đó là FortiGate, thêm IP này vào mục syslog.allowFrom trong config.json.`,
    c?.skewed && `${int(c.skewed)} log bị lệch giờ trên 10 phút, hệ thống đã tạm dùng giờ máy chủ này. Hãy kiểm tra đồng bộ NTP trên FortiGate và Windows.`,
    c?.inPrivate && `${int(c.inPrivate)} kết nối từ ngoài vào mang IP nội bộ. Có thể MikroTik đang bật masquerade chiều vào nên mất IP nguồn thật.`,
    c?.dropped && `Mất ${int(c.dropped)} log do tốc độ ghi hoặc lỗi SQLite.`
  ].filter(Boolean) : [];

  const snmpEntries = Object.entries(s?.snmp || {});
  const snmpOkCount = snmpEntries.filter(([, v]) => v.ok).length;
  const logHealthy = age !== null && age < 120;

  return (
    <>
      <PageHead
        title="Trạng thái hệ thống"
        desc="Theo dõi tình trạng thu thập syslog FortiGate, kết nối SNMP, dung lượng lưu trữ và đối chiếu số liệu"
        updatedAt={updatedAt}
        refreshing={refreshing}
        onRefresh={reload}
      />
      <Err e={error} onRetry={reload} />

      {loading && !s ? (
        <PageSkeleton cards={4} />
      ) : s && (
        <>
          {warnings.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
              {warnings.map(w => <Note key={w} type="warning" showIcon title={w} />)}
            </div>
          )}

          <div className="grid grid-kpi">
            <StatCard
              tone={logHealthy ? 'good' : 'crit'}
              label="Thu log FortiGate"
              value={age === null ? 'Chưa có' : `${age}s trước`}
              icon={logHealthy ? <CheckCircleFilled /> : <WarningFilled />}
              meta={<span>{logHealthy ? 'Đang nhận log đều đặn' : 'Kiểm tra syslog FortiGate'}</span>}
            />
            <StatCard
              tone="brand"
              label="Kết nối trong 24 giờ"
              value={int(s.flowsDay)}
              icon={<FileTextOutlined />}
              iconTone="in"
              meta={<span>Đã nhận {int(c?.received)} gói từ lúc bật</span>}
            />
            <StatCard
              tone="int"
              label="Dung lượng SQLite"
              value={bytes(s.dbBytes)}
              icon={<DatabaseOutlined />}
              meta={<span>Giữ chi tiết {meta.flowDays} ngày</span>}
            />
            <StatCard
              tone={!snmpEntries.length ? 'int' : snmpOkCount === snmpEntries.length ? 'good' : 'crit'}
              label="Thiết bị SNMP"
              value={snmpEntries.length ? `${snmpOkCount} / ${snmpEntries.length} OK` : 'Chưa bật'}
              icon={<CloudServerOutlined />}
              meta={<span>{snmpEntries.length ? 'Giám sát băng thông trực tiếp' : 'Cấu hình trong config.json'}</span>}
            />
          </div>

          <div className="grid grid-c2 stack-gap">
            <Card title="Chi tiết thu log FortiGate" sub="Bộ nhận UDP syslog và chuẩn hóa luồng">
              <Descriptions
                column={1}
                size="small"
                items={[
                  ['Log gần nhất', age === null ? 'Chưa nhận log nào' : `${age} giây trước`],
                  ['Đã nhận từ khi khởi động', <span className="num">{int(c?.received)} gói</span>],
                  ['Log có tên miền (UTM/DNS)', <span className="num">{int(c?.domainLogs)}</span>],
                  ['Dùng được / bỏ qua (không phải traffic)', <span className="num">{int(c?.parsed)} / {int(c?.ignored)}</span>],
                  ['Kết nối trong 24 giờ', <span className="num">{int(s.flowsDay)}</span>],
                  ['Khởi động lúc', <span className="mono">{dt(c?.started)}</span>]
                ].map(([label, children]) => ({ key: label, label, children }))}
              />
            </Card>

            <Card title="Lưu trữ cơ sở dữ liệu" sub="Dữ liệu cục bộ trên máy chủ NetWatch">
              <Descriptions
                column={1}
                size="small"
                items={[
                  ['Dung lượng SQLite (+ WAL)', <strong className="num">{bytes(s.dbBytes)}</strong>],
                  ['Có số liệu tổng hợp từ', <span className="mono">{dt(s.oldest)}</span>],
                  ['Thời gian giữ nhật ký chi tiết', `${meta.flowDays} ngày`],
                  ['Giờ hệ thống', <span className="mono"><ClockCircleOutlined /> {dt(s.now)}</span>]
                ].map(([label, children]) => ({ key: label, label, children }))}
              />
            </Card>
          </div>

          <div className="grid grid-c2 stack-gap">
            <Card title="Thiết bị SNMP" sub="Tài nguyên phần cứng và trạng thái truy vấn">
              {snmpEntries.length ? (
                snmpEntries.map(([name, info]) => {
                  const gs = (s.gauges || []).filter(g => g.device === name);
                  const cpu = gs.find(g => g.name === 'cpu')?.value;
                  const mem = gs.find(g => g.name === 'mem')?.value;
                  const sess = gs.find(g => g.name === 'sessions')?.value;
                  return (
                    <div key={name} className="device-card">
                      <div className="device-head">
                        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {info.ok ? (
                            <CheckCircleFilled style={{ color: 'var(--good)' }} />
                          ) : (
                            <WarningFilled style={{ color: 'var(--crit)' }} />
                          )}
                          {name}
                        </strong>
                        <Tag color={info.ok ? 'success' : 'error'} style={{ margin: 0 }}>{info.msg}</Tag>
                      </div>
                      {(cpu !== undefined || mem !== undefined || sess !== undefined) && (
                        <div className="gauge-grid">
                          {cpu !== undefined && (
                            <div className="gauge-item">
                              <div className="gauge-label"><span>CPU</span><b>{cpu}%</b></div>
                              <div className="gauge-track">
                                <div className="gauge-fill" style={{ width: `${Math.min(100, cpu)}%`, background: gaugeColor(cpu) }} />
                              </div>
                            </div>
                          )}
                          {mem !== undefined && (
                            <div className="gauge-item">
                              <div className="gauge-label"><span>RAM</span><b>{mem}%</b></div>
                              <div className="gauge-track">
                                <div className="gauge-fill" style={{ width: `${Math.min(100, mem)}%`, background: gaugeColor(mem) }} />
                              </div>
                            </div>
                          )}
                          {sess !== undefined && (
                            <div className="gauge-item">
                              <div className="gauge-label"><span>Phiên hoạt động</span><b>{int(sess)}</b></div>
                              <div className="mut" style={{ fontSize: 11 }}>Đang mở trên tường lửa</div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <p className="mut" style={{ margin: 0 }}>
                  Chưa bật SNMP. Khai báo trong <code>config.json</code>, mục <code>snmp.devices</code> để xem băng thông trực tiếp và tài nguyên CPU/RAM.
                </p>
              )}
            </Card>

            <Card
              title="Đối chiếu log với SNMP (24 giờ)"
              sub="Log thường thấp hơn SNMP vì SNMP tính cả phần đầu gói (header) và các kết nối chưa bật ghi log."
            >
              {cmp?.snmp ? (
                <Table
                  size="small"
                  pagination={false}
                  rowKey="k"
                  dataSource={[
                    { k: 'Chiều vào (WAN)', a: cmp.log.i, b: cmp.snmp.i },
                    { k: 'Chiều ra (WAN)', a: cmp.log.o, b: cmp.snmp.o }
                  ]}
                  columns={[
                    { title: 'Chiều', dataIndex: 'k', render: v => <strong>{v}</strong> },
                    { title: 'Theo log', dataIndex: 'a', align: 'right', render: v => <span className="num">{bytes(v)}</span> },
                    { title: 'Theo SNMP', dataIndex: 'b', align: 'right', render: v => <span className="num">{bytes(v)}</span> },
                    {
                      title: 'Tỷ lệ Log/SNMP',
                      align: 'right',
                      render: (_, r) => <Tag color="blue" style={{ margin: 0 }}>{pct(r.a, r.b)}</Tag>
                    }
                  ]}
                />
              ) : (
                <p className="mut" style={{ margin: 0 }}>
                  Cần bật SNMP cho cổng WAN để tự động đối chiếu độ phủ log với lưu lượng thực tế.
                </p>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
