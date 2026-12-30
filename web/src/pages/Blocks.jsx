import React, { useMemo, useState } from 'react';
import { Alert as Note, App as AntApp, Button, Input, Popconfirm, Segmented, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import { DeleteOutlined, FileTextOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { api, dt, int, relTime, useAdmin, useApi } from '../util.js';
import { Card, Err, PageHead } from '../components.jsx';

const cli = d => {
  const url = f => `http://${d.host}:${d.port}/${f}`;
  const wan = (d.wan.length ? d.wan : ['wan1']).map(w => `"${w}"`).join(' ');
  return {
    feed: `config system external-resource
    edit "NetWatch-IP"
        set type address
        set resource "${url('ip.txt')}"
        set refresh-rate 1
        set source-ip ${d.fortigate}
    next
    edit "NetWatch-Domain"
        set type domain
        set category 201
        set resource "${url('domain.txt')}"
        set refresh-rate 1
        set source-ip ${d.fortigate}
    next
end`,
    ip: `config firewall policy
    edit 9001
        set name "NetWatch-Chan-Ra"
        set srcintf "any"
        set dstintf ${wan}
        set action deny
        set srcaddr "all"
        set dstaddr "NetWatch-IP"
        set schedule "always"
        set service "ALL"
        set logtraffic all
    next
    edit 9002
        set name "NetWatch-Chan-Vao"
        set srcintf ${wan}
        set dstintf "any"
        set action deny
        set srcaddr "NetWatch-IP"
        set dstaddr "all"
        set schedule "always"
        set service "ALL"
        set match-vip enable
        set logtraffic all
    next
    move 9002 before <ID policy đầu tiên>
    move 9001 before 9002
end`,
    domain: `config dnsfilter profile
    edit "NetWatch-DNS"
        set log-all-domain enable
        config ftgd-dns
            set options error-allow
            config filters
                edit 1
                    set category 201
                    set action block
                next
            end
        end
    next
end
config firewall policy
    edit <ID policy cho máy trạm ra Internet>
        set utm-status enable
        set ssl-ssh-profile "certificate-inspection"
        set dnsfilter-profile "NetWatch-DNS"
    next
end`
  };
};

function Cli({ text }) {
  return <Typography.Paragraph copyable={{ text }} style={{ marginBottom: 14 }}><pre className="mono" style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 12.5 }}>{text}</pre></Typography.Paragraph>;
}

function FeedState({ label, f }) {
  const stale = f.ts && Date.now() - f.ts > 15 * 6e4;
  const tag = !f.ts ? <Tag color="error">FortiGate chưa lấy lần nào</Tag>
    : stale ? <Tag color="warning">Đã ngừng lấy từ {relTime(f.ts)}</Tag>
    : f.changed > f.ts ? <Tag color="processing">Đang chờ FortiGate lấy bản mới</Tag>
    : <Tag color="success">FortiGate đã nhận, {relTime(f.ts)}</Tag>;
  return <span>{label}: {tag}</span>;
}

export default function Blocks({ block, blockVersion, flows }) {
  const { message } = AntApp.useApp();
  const admin = useAdmin();
  const { data: d, error, loading, refreshing, updatedAt, reload } = useApi(`blocks?v=${blockVersion}`, 15000);
  const [type, setType] = useState('all');
  const [search, setSearch] = useState('');
  const [guide, setGuide] = useState(false);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (d?.rows || []).filter(r => (type === 'all' || r.type === type) && (!s || `${r.value} ${r.note}`.toLowerCase().includes(s)));
  }, [d, type, search]);

  const run = async (p, ok) => {
    try { await p; message.success(ok); reload(); } catch (e) { message.error(e.message); }
  };
  const neverFetched = d?.enabled && (!d.feeds.ip.ts || !d.feeds.domain.ts);
  const c = d && cli(d);

  const state = r => {
    if (!d.enabled) return <Tag>{d.demo ? 'Xem thử, không chặn thật' : 'Tính năng đang tắt'}</Tag>;
    if (!r.enabled) return <Tag>{r.applied_ts ? 'Tạm tắt' : 'Đang gỡ, chờ FortiGate'}</Tag>;
    if (!r.applied_ts) return <Tag color="processing">Chờ FortiGate lấy</Tag>;
    if (r.leak) return <Tooltip title="Vẫn có kết nối mới đi qua sau khi FortiGate nhận danh sách. Kiểm tra policy chặn hoặc DNS Filter ở phần hướng dẫn."><Tag color="error">Chưa chặn được</Tag></Tooltip>;
    return <Tag color="success">FortiGate đã nhận</Tag>;
  };

  return (
    <>
      <PageHead
        title="Chặn truy cập"
        desc="Danh sách IP, dải IP và trang web bị chặn. FortiGate tự lấy danh sách này mỗi phút và thực hiện việc chặn."
        updatedAt={updatedAt}
        refreshing={refreshing}
        onRefresh={reload}
        extra={admin && <Button type="primary" danger icon={<PlusOutlined />} onClick={() => block('')}>Thêm mục chặn</Button>}
      />
      <Err e={error} onRetry={reload} />
      {d?.demo && <Note type="info" showIcon style={{ marginBottom: 12 }} title="Đang xem thử: bạn có thể thêm và gỡ mục chặn, nhưng không có gì bị chặn thật." />}
      {d && !d.enabled && !d.demo && <Note type="warning" showIcon style={{ marginBottom: 12 }} title="Tính năng chặn đang tắt trong config.json (blocking.enabled)." />}
      {neverFetched && <Note type="warning" showIcon style={{ marginBottom: 12 }} title="FortiGate chưa lấy đủ hai danh sách, nên có mục chưa bị chặn" description="Cần cài đặt một lần trên FortiGate theo hướng dẫn bên dưới." />}

      <Card
        title="Danh sách chặn"
        sub={d?.enabled && <Space wrap size={16}><FeedState label="IP" f={d.feeds.ip} /><FeedState label="Trang web" f={d.feeds.domain} /></Space>}
      >
        <div className="filter-row" style={{ marginBottom: 12 }}>
          <Segmented value={type} onChange={setType} options={[{ value: 'all', label: 'Tất cả' }, { value: 'ip', label: 'IP và dải IP' }, { value: 'domain', label: 'Trang web' }]} />
          <Input allowClear prefix={<SearchOutlined className="mut" />} placeholder="Tìm địa chỉ hoặc lý do" style={{ width: 240 }} value={search} onChange={e => setSearch(e.target.value)} aria-label="Tìm trong danh sách chặn" />
        </div>
        <Table
          size="small"
          rowKey="id"
          loading={loading && !d}
          dataSource={rows}
          scroll={{ x: 900 }}
          pagination={{ pageSize: 50, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{ emptyText: d?.rows.length ? 'Không có mục nào khớp' : 'Chưa chặn địa chỉ nào' }}
          columns={[
            { title: 'Bật', width: 64, render: (_, r) => <Switch size="small" disabled={!admin} checked={!!r.enabled} aria-label={`Bật chặn ${r.value}`} onChange={v => run(api('blocks/' + r.id, { method: 'PUT', body: JSON.stringify({ enabled: v }) }), v ? 'Đã bật chặn' : 'Đã tạm tắt')} /> },
            { title: 'Địa chỉ', render: (_, r) => <div><span className="mono" style={{ fontWeight: 600 }}>{r.value}</span><div className="mut" style={{ fontSize: 12 }}>{r.type === 'domain' ? 'Trang web và tên miền con' : r.hi > r.lo ? `Dải ${int(r.hi - r.lo + 1)} IP` : 'Một IP'}</div></div> },
            { title: 'Lý do', dataIndex: 'note', render: v => v || <span className="mut">–</span> },
            { title: 'Trạng thái', width: 190, render: (_, r) => state(r) },
            { title: 'Lượt bị chặn 24 giờ', dataIndex: 'denied', width: 130, align: 'right', render: v => <span className="num">{int(v)}</span> },
            { title: 'Ngày thêm', dataIndex: 'ts', width: 130, render: (t, r) => <div><span className="mono mut">{dt(t)}</span>{r.created_by && <div className="mut" style={{ fontSize: 12 }}>{r.created_by}</div>}</div> },
            {
              title: 'Thao tác', width: 170, align: 'right', render: (_, r) => (
                <Space size={6}>
                  {(r.type === 'domain' || r.hi === r.lo) && <Button size="small" icon={<FileTextOutlined />} onClick={() => flows(r.type === 'ip' ? { ip: r.value } : { domain: r.value })}>Nhật ký</Button>}
                  {admin && <Popconfirm title={`Bỏ chặn ${r.value}?`} okText="Bỏ chặn" cancelText="Hủy" onConfirm={() => run(api('blocks/' + r.id, { method: 'DELETE' }), 'Đã bỏ chặn')}>
                    <Button size="small" icon={<DeleteOutlined />} aria-label={`Bỏ chặn ${r.value}`} />
                  </Popconfirm>}
                </Space>
              )
            }
          ]}
        />
      </Card>

      {admin && c && (
        <Card
          className="stack-gap"
          title="Cài đặt trên FortiGate (làm một lần)"
          sub="Sau bước này, chỉ cần thêm hoặc gỡ địa chỉ trong NetWatch"
          extra={<Button size="small" onClick={() => setGuide(!guide)}>{guide ? 'Thu gọn' : 'Xem hướng dẫn'}</Button>}
        >
          {guide && (
            <>
              <p>Sao lưu cấu hình FortiGate trước khi làm. Lệnh soạn cho FortiOS 7.x.</p>
              <h3>1. Cho FortiGate lấy danh sách</h3>
              <Cli text={c.feed} />
              <h3>2. Chặn IP và dải IP</h3>
              <p>Kiểm tra ID 9001 và 9002 chưa được dùng. Hai policy này phải nằm trên cùng: thay phần trong dấu &lt;&gt; bằng ID đang đứng đầu khi gõ <code>show firewall policy</code>.</p>
              <Cli text={c.ip} />
              <h3>3. Chặn trang web</h3>
              <p>Làm với một policy trước, dùng thử rồi mới áp dụng cho các policy khác. Nếu policy đã có DNS Filter riêng, hãy thêm category 201 vào profile đó thay vì thay thế.</p>
              <Cli text={c.domain} />
              <p className="mut">Chặn trang web dựa vào lượt tra tên miền đi qua FortiGate. Trình duyệt dùng DNS mã hóa (DoH) hoặc VPN có thể lách được. Máy vừa mở trang đó có thể còn vào được cho tới khi hết bộ nhớ đệm DNS, và kết nối đang mở không bị ngắt ngay.</p>
            </>
          )}
        </Card>
      )}
    </>
  );
}
