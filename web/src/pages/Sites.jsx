import React, { useEffect, useState } from 'react';
import { Alert as Note, Button, Input, Segmented, Select, Skeleton, Space, Table, Tag, Tooltip } from 'antd';
import { DesktopOutlined, FileTextOutlined, SearchOutlined, StopOutlined } from '@ant-design/icons';
import { bytes, hourSpan, int, pct, qs, useAdmin, useApi } from '../util.js';
import { Card, Err, PageHead } from '../components.jsx';

const N = v => <span className="num">{int(v)}</span>;
const B = v => <span className="num">{bytes(v)}</span>;
const D = v => v ? <Tag color="error" style={{ margin: 0 }}>{int(v)}</Tag> : <span className="mut">0</span>;

function Detail({ site, range, sites, flows, block }) {
  const admin = useAdmin();
  const { data, error, reload } = useApi(`domains/${encodeURIComponent(site)}?range=${range}`);
  if (error) return <Err e={error} onRetry={reload} />;
  if (!data) return <Skeleton active paragraph={{ rows: 3 }} />;
  return (
    <div className="grid grid-drawer-2">
      <Table
        size="small" rowKey="k" dataSource={data.domains} pagination={{ pageSize: 10, hideOnSinglePage: true, showSizeChanger: false }}
        columns={[
          { title: 'Tên miền đầy đủ', dataIndex: 'k', render: k => <a className="mono" style={{ wordBreak: 'break-all' }} onClick={() => flows({ domain: k })}>{k}</a> },
          { title: 'Dung lượng', align: 'right', render: (_, r) => B(r.i + r.o) },
          { title: 'Bị chặn', dataIndex: 'd', align: 'right', render: D },
          ...(admin ? [{ title: '', width: 70, render: (_, r) => <Button size="small" onClick={() => block(r.k)}>Chặn</Button> }] : [])
        ]}
      />
      <Table
        size="small" rowKey="k" dataSource={data.hosts} pagination={{ pageSize: 10, hideOnSinglePage: true, showSizeChanger: false }}
        columns={[
          { title: 'Máy truy cập (bấm để xem mọi trang máy này vào)', dataIndex: 'k', render: (k, r) => <div><a onClick={() => sites({ ip: k })}>{r.name || k}</a><div className="mut" style={{ fontSize: 12 }}>{[r.name && k, r.dept].filter(Boolean).join(' · ')}</div></div> },
          { title: 'Kết nối', dataIndex: 'n', align: 'right', render: N },
          { title: 'Dung lượng', align: 'right', render: (_, r) => B(r.i + r.o) }
        ]}
      />
    </div>
  );
}

// Một trang web trên một máy: vào tên miền con nào, vào khung giờ nào
function HostSiteDetail({ ip, site, range, flows }) {
  const { data, error, reload } = useApi(`hosts/${encodeURIComponent(ip)}/sites/${encodeURIComponent(site)}?range=${range}`);
  if (error) return <Err e={error} onRetry={reload} />;
  if (!data) return <Skeleton active paragraph={{ rows: 3 }} />;
  const page = { pageSize: 10, hideOnSinglePage: true, showSizeChanger: false };
  return (
    <div className="grid grid-drawer-2">
      <Table
        size="small" rowKey="t" dataSource={data.hours} pagination={page}
        columns={[
          { title: 'Khung giờ (bấm để xem từng kết nối)', dataIndex: 't', render: t => <a onClick={() => flows({ ip, domain: site, from: t, to: t + 36e5 - 1 })}>{hourSpan(t)}</a> },
          { title: 'Kết nối', dataIndex: 'n', align: 'right', render: N },
          { title: 'Dung lượng', align: 'right', render: (_, r) => B(r.i + r.o) },
          { title: 'Bị chặn', dataIndex: 'd', align: 'right', render: D }
        ]}
      />
      <Table
        size="small" rowKey="k" dataSource={data.domains} pagination={page}
        columns={[
          { title: 'Tên miền đầy đủ', dataIndex: 'k', render: (k, r) => <a className="mono" style={{ wordBreak: 'break-all' }} onClick={() => flows({ ip, domain: k, from: r.f, to: r.l + 36e5 })}>{k}</a> },
          { title: 'Kết nối', dataIndex: 'n', align: 'right', render: N },
          { title: 'Dung lượng', align: 'right', render: (_, r) => B(r.i + r.o) }
        ]}
      />
    </div>
  );
}

const H = (text, tip) => <Tooltip title={tip}><span style={{ borderBottom: '1px dotted', cursor: 'help' }} tabIndex={0}>{text}</span></Tooltip>;

function ByHost({ range, ip, setIp, host, flows, block, q, search }) {
  const admin = useAdmin();
  const hosts = useApi('hosts?range=' + range);
  const { data: d, error, loading, reload } = useApi(ip && `hosts/${encodeURIComponent(ip)}/sites?${qs({ range, q })}`, 30000);
  const ok = d && d.host.ip === ip;
  const options = (hosts.data || []).map(h => ({ value: h.ip, label: [h.name || h.auto_name, h.ip, h.dept].filter(Boolean).join(' · ') }));
  if (ip && !options.some(o => o.value === ip)) options.unshift({ value: ip, label: ip });
  return (
    <>
      <Card title="Chọn máy trạm" sub="Gõ tên máy, IP hoặc khoa để tìm. Máy dùng Internet nhiều nhất xếp trước.">
        <Space wrap>
          <Select
            showSearch={{ optionFilterProp: 'label' }} style={{ width: 380, maxWidth: '80vw' }} placeholder="Tên máy, IP hoặc khoa"
            loading={hosts.loading} value={ip} onChange={setIp} options={options} aria-label="Chọn máy trạm"
          />
          {ip && <Button icon={<DesktopOutlined />} onClick={() => host(ip)}>Hồ sơ máy</Button>}
          {ip && <Button icon={<FileTextOutlined />} onClick={() => flows({ ip })}>Nhật ký của máy</Button>}
        </Space>
        <Err e={hosts.error || error} onRetry={() => { hosts.reload(); reload(); }} />
      </Card>
      {ip && (
        <Card
          className="stack-gap"
          title={`Trang web máy ${ok && d.host.name || ip} đã truy cập`}
          sub={ok && `${int(d.rows.length)} trang web. Nhận ra tên trang của ${pct(d.known, d.total)} dung lượng Internet máy này dùng (${bytes(d.known)} / ${bytes(d.total)}).`}
          extra={search}
        >
          <Note
            type="info" showIcon style={{ marginBottom: 12 }}
            title="Có tên trong danh sách không có nghĩa là người dùng tự mở trang đó"
            description="Trình duyệt, quảng cáo và phần mềm cập nhật cũng tự kết nối. NetWatch chỉ biết tên trang web, không biết người dùng xem bài nào hay gõ gì."
          />
          <Table
            size="small" rowKey="k" loading={loading && !ok} dataSource={ok ? d.rows : []} scroll={{ x: 1050 }}
            pagination={{ pageSize: 30, hideOnSinglePage: true, showSizeChanger: false }}
            locale={{ emptyText: q ? 'Máy này không vào trang nào khớp với từ khóa' : 'Chưa có log tên miền cho máy này trong khoảng thời gian đang chọn' }}
            expandable={{ expandedRowRender: r => <HostSiteDetail ip={ip} site={r.k} range={range} flows={flows} /> }}
            columns={[
              { title: 'Trang web', dataIndex: 'k', render: (k, r) => <div><span className="mono" style={{ fontWeight: 600 }}>{k}</span><div className="mut" style={{ fontSize: 12 }}>{[r.owner, r.c > 1 && `${int(r.c)} tên miền con`].filter(Boolean).join(' · ')}</div></div> },
              { title: H('Lần đầu', 'Khung giờ đầu tiên thấy trong khoảng thời gian đang chọn'), dataIndex: 'f', width: 150, sorter: (a, b) => a.f - b.f, render: t => <span className="num">{hourSpan(t)}</span> },
              { title: H('Gần nhất', 'Khung giờ gần nhất có truy cập'), dataIndex: 'l', width: 150, sorter: (a, b) => a.l - b.l, render: t => <span className="num">{hourSpan(t)}</span> },
              { title: H('Kết nối', 'Mở một trang có thể tạo hàng chục kết nối, nên đây không phải số lần mở trang'), dataIndex: 'n', align: 'right', sorter: (a, b) => a.n - b.n, render: N },
              { title: H('Tra DNS', 'Số lần máy hỏi địa chỉ của trang. Có tra mà không có kết nối: chưa chắc đã mở trang'), dataIndex: 'q', align: 'right', sorter: (a, b) => a.q - b.q, render: N },
              { title: H('Tải về', 'Dữ liệu từ trang web về máy'), dataIndex: 'i', align: 'right', sorter: (a, b) => a.i - b.i, render: B },
              { title: H('Gửi đi', 'Dữ liệu từ máy lên trang web'), dataIndex: 'o', align: 'right', sorter: (a, b) => a.o - b.o, render: B },
              { title: 'Bị chặn', dataIndex: 'd', align: 'right', sorter: (a, b) => a.d - b.d, render: D },
              { title: 'Thao tác', width: 160, align: 'right', render: (_, r) => (
                <Space size={6}>
                  <Button size="small" onClick={() => flows({ ip, domain: r.k, from: r.f, to: r.l + 36e5 })}>Nhật ký</Button>
                  {admin && <Button size="small" danger onClick={() => block(r.k)}>Chặn</Button>}
                </Space>
              ) }
            ]}
          />
        </Card>
      )}
    </>
  );
}

export default function Sites({ range, host, flows, sites, block, go, init }) {
  const admin = useAdmin();
  const [mode, setMode] = useState(init?.ip ? 'host' : 'site');
  const [ip, setIp] = useState(init?.ip);
  const [text, setText] = useState(init?.q || '');
  const [q, setQ] = useState(init?.q || '');
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 350); return () => clearTimeout(t); }, [text]);
  const { data: d, error, loading, refreshing, updatedAt, reload } = useApi(mode === 'site' && 'domains?' + qs({ range, q }), 30000);
  const search = <Input allowClear prefix={<SearchOutlined className="mut" />} placeholder="Tìm tên miền" style={{ width: 230 }} value={text} onChange={e => setText(e.target.value)} aria-label="Tìm tên miền" />;

  return (
    <>
      <PageHead
        title="Trang web"
        desc="Các tên miền mà máy trong bệnh viện truy cập, gộp theo tên miền chính. Bấm dấu + để xem từng tên miền con và máy truy cập."
        updatedAt={updatedAt}
        refreshing={refreshing}
        onRefresh={mode === 'site' ? reload : undefined}
        extra={<Button icon={<StopOutlined />} onClick={() => go('chan')}>Danh sách chặn</Button>}
      />
      <Segmented
        style={{ marginBottom: 12 }} value={mode} onChange={v => { setMode(v); setText(''); setQ(''); }} aria-label="Cách xem"
        options={[{ value: 'site', label: 'Theo trang web' }, { value: 'host', label: 'Theo máy trạm' }]}
      />
      {mode === 'host' ? <ByHost {...{ range, ip, setIp, host, flows, block, q, search }} /> : <>
      <Err e={error} onRetry={reload} />
      {d && !d.total && !d.rows.length && (
        <Note
          type="warning" showIcon style={{ marginBottom: 12 }}
          title="FortiGate chưa gửi log có tên miền"
          description="Log kết nối thông thường chỉ có IP. Cần bật Web Filter hoặc DNS Filter trên policy ra Internet, xem mục 6 trong README."
        />
      )}
      <Card title="Tên miền chính" sub={d && `${int(d.rows.length)} tên miền${d.rows.length === 1000 ? ' (chỉ hiện 1.000 mục đầu)' : ''}`}
        extra={search}>
        <Table
          size="small"
          rowKey="k"
          loading={loading && !d}
          dataSource={d?.rows}
          scroll={{ x: 980 }}
          pagination={{ pageSize: 30, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{ emptyText: 'Chưa có dữ liệu tên miền' }}
          expandable={{ defaultExpandedRowKeys: init?.q ? [init.q] : [], expandedRowRender: r => <Detail site={r.k} range={range} sites={sites} flows={flows} block={block} /> }}
          columns={[
            { title: 'Tên miền', dataIndex: 'k', render: (k, r) => <div><span className="mono" style={{ fontWeight: 600 }}>{k}</span>{r.c > 1 && <div className="mut" style={{ fontSize: 12 }}>{int(r.c)} tên miền con</div>}</div> },
            { title: 'Thuộc về', dataIndex: 'owner', render: v => v ? <Tag color="blue" style={{ margin: 0 }}>{v}</Tag> : <span className="mut" title="Không có trong danh sách tên miền phổ biến của NetWatch">Chưa rõ</span> },
            { title: 'Số máy', dataIndex: 'h', align: 'right', sorter: (a, b) => a.h - b.h, render: N },
            { title: 'Kết nối', dataIndex: 'n', align: 'right', sorter: (a, b) => a.n - b.n, render: N },
            { title: 'Vào', dataIndex: 'i', align: 'right', sorter: (a, b) => a.i - b.i, render: B },
            { title: 'Ra', dataIndex: 'o', align: 'right', sorter: (a, b) => a.o - b.o, render: B },
            { title: 'Bị chặn', dataIndex: 'd', align: 'right', sorter: (a, b) => a.d - b.d, render: D },
            { title: 'Thao tác', width: 180, align: 'right', render: (_, r) => (
              <Space size={6}>
                <Button size="small" icon={<FileTextOutlined />} onClick={() => flows({ domain: r.k, from: r.f, to: r.l + 36e5 })}>Nhật ký</Button>
                {admin && <Button size="small" danger onClick={() => block(r.k)}>Chặn</Button>}
              </Space>
            ) }
          ]}
        />
      </Card>
      </>}
    </>
  );
}
