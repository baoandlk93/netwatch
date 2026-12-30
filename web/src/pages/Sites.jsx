import React, { useEffect, useState } from 'react';
import { Alert as Note, Button, Input, Skeleton, Space, Table, Tag } from 'antd';
import { FileTextOutlined, SearchOutlined, StopOutlined } from '@ant-design/icons';
import { bytes, int, qs, useApi } from '../util.js';
import { Card, Err, PageHead } from '../components.jsx';

const N = v => <span className="num">{int(v)}</span>;
const B = v => <span className="num">{bytes(v)}</span>;
const D = v => v ? <Tag color="error" style={{ margin: 0 }}>{int(v)}</Tag> : <span className="mut">0</span>;

function Detail({ site, range, host, flows, block }) {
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
          { title: '', width: 70, render: (_, r) => <Button size="small" onClick={() => block(r.k)}>Chặn</Button> }
        ]}
      />
      <Table
        size="small" rowKey="k" dataSource={data.hosts} pagination={{ pageSize: 10, hideOnSinglePage: true, showSizeChanger: false }}
        columns={[
          { title: 'Máy truy cập', dataIndex: 'k', render: (k, r) => <div><a onClick={() => host(k)}>{r.name || k}</a><div className="mut" style={{ fontSize: 12 }}>{[r.name && k, r.dept].filter(Boolean).join(' · ')}</div></div> },
          { title: 'Kết nối', dataIndex: 'n', align: 'right', render: N },
          { title: 'Dung lượng', align: 'right', render: (_, r) => B(r.i + r.o) }
        ]}
      />
    </div>
  );
}

export default function Sites({ range, host, flows, block, go }) {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 350); return () => clearTimeout(t); }, [text]);
  const { data: d, error, loading, refreshing, updatedAt, reload } = useApi('domains?' + qs({ range, q }), 30000);

  return (
    <>
      <PageHead
        title="Trang web"
        desc="Các tên miền mà máy trong bệnh viện truy cập, gộp theo tên miền chính. Bấm dấu + để xem từng tên miền con và máy truy cập."
        updatedAt={updatedAt}
        refreshing={refreshing}
        onRefresh={reload}
        extra={<Button icon={<StopOutlined />} onClick={() => go('chan')}>Danh sách chặn</Button>}
      />
      <Err e={error} onRetry={reload} />
      {d && !d.total && !d.rows.length && (
        <Note
          type="warning" showIcon style={{ marginBottom: 12 }}
          title="FortiGate chưa gửi log có tên miền"
          description="Log kết nối thông thường chỉ có IP. Cần bật Web Filter hoặc DNS Filter trên policy ra Internet, xem mục 6 trong README."
        />
      )}
      <Card title="Tên miền chính" sub={d && `${int(d.rows.length)} tên miền${d.rows.length === 1000 ? ' (chỉ hiện 1.000 mục đầu)' : ''}`}
        extra={<Input allowClear prefix={<SearchOutlined className="mut" />} placeholder="Tìm tên miền" style={{ width: 230 }} value={text} onChange={e => setText(e.target.value)} aria-label="Tìm tên miền" />}>
        <Table
          size="small"
          rowKey="k"
          loading={loading && !d}
          dataSource={d?.rows}
          scroll={{ x: 980 }}
          pagination={{ pageSize: 30, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{ emptyText: 'Chưa có dữ liệu tên miền' }}
          expandable={{ expandedRowRender: r => <Detail site={r.k} range={range} host={host} flows={flows} block={block} /> }}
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
                <Button size="small" icon={<FileTextOutlined />} onClick={() => flows({ domain: r.k })}>Nhật ký</Button>
                <Button size="small" danger onClick={() => block(r.k)}>Chặn</Button>
              </Space>
            ) }
          ]}
        />
      </Card>
    </>
  );
}
