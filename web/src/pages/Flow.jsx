import React, { useMemo, useState } from 'react';
import { Button, Empty, Input, Segmented, Table, Tag } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, SearchOutlined } from '@ant-design/icons';
import { bytes, pct, useApi } from '../util.js';
import { Chart, sankey } from '../charts.jsx';
import { Card, Err, PageHead, PageSkeleton } from '../components.jsx';

export default function Flow({ range, flows, dark }) {
  const [dir, setDir] = useState('out');
  const [search, setSearch] = useState('');
  const { data, error, loading, refreshing, updatedAt, reload } = useApi(`sankey?range=${range}&dir=${dir}`, 30000);

  const opt = useMemo(() => (data?.length ? sankey(data, dir, dark) : null), [data, dir, dark]);

  const rows = useMemo(() => {
    const list = (data || []).filter(l => l.s[0] === 'v').sort((a, b) => b.v - a.v);
    if (!search.trim()) return list;
    const q = search.trim().toLowerCase();
    return list.filter(r => r.s.slice(2).toLowerCase().includes(q) || r.t.slice(2).toLowerCase().includes(q));
  }, [data, search]);

  const totalBytes = useMemo(
    () => (data || []).filter(l => l.s[0] === 'v').reduce((s, r) => s + r.v, 0),
    [data]
  );

  return (
    <>
      <PageHead
        title="Luồng dữ liệu"
        desc="Phân bổ dung lượng từ từng VLAN qua ứng dụng tới quốc gia bên ngoài"
        updatedAt={updatedAt}
        refreshing={refreshing}
        onRefresh={reload}
        extra={
          <Segmented
            value={dir}
            onChange={setDir}
            options={[
              { value: 'out', label: <span><ArrowUpOutlined style={{ color: 'var(--out)' }} /> Dữ liệu ra</span> },
              { value: 'in', label: <span><ArrowDownOutlined style={{ color: 'var(--in)' }} /> Dữ liệu vào</span> }
            ]}
          />
        }
      />
      <Err e={error} onRetry={reload} />

      {loading && !data ? (
        <PageSkeleton cards={2} />
      ) : (
        <>
          <Card
            title={dir === 'out' ? 'Sơ đồ luồng dữ liệu ra Internet' : 'Sơ đồ luồng dữ liệu vào bệnh viện'}
            sub="Rê chuột vào nút hoặc nhánh để làm nổi bật đường đi và tỷ trọng dung lượng."
            extra={totalBytes > 0 && <Tag color={dir === 'in' ? 'blue' : 'volcano'} style={{ margin: 0 }}>Tổng: {bytes(totalBytes)}</Tag>}
          >
            {opt ? (
              <>
                <div className="sankey-cols" aria-hidden="true">
                  <span>1. VLAN nguồn</span>
                  <span>2. Ứng dụng</span>
                  <span>3. Quốc gia / Đích</span>
                </div>
                <Chart height={580} option={opt} label="Biểu đồ luồng dữ liệu theo VLAN, ứng dụng và quốc gia" />
              </>
            ) : (
              <Empty description="Chưa có dữ liệu luồng trong khoảng thời gian này" style={{ paddingBlock: 48 }} />
            )}
          </Card>

          <Card
            className="stack-gap"
            title="Chi tiết theo VLAN và ứng dụng"
            sub="Tỷ trọng trên tổng lưu lượng cùng chiều"
            extra={
              <Input
                allowClear
                size="small"
                prefix={<SearchOutlined className="mut" />}
                placeholder="Lọc VLAN hoặc ứng dụng"
                style={{ width: 220 }}
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            }
          >
            <Table
              size="small"
              rowKey={r => r.s + r.t}
              dataSource={rows}
              pagination={{ pageSize: 10, showSizeChanger: false, hideOnSinglePage: true }}
              columns={[
                { title: 'VLAN', dataIndex: 's', render: s => <Tag style={{ margin: 0 }}>{s.slice(2)}</Tag> },
                { title: 'Ứng dụng', dataIndex: 't', render: s => <strong>{s.slice(2)}</strong> },
                {
                  title: 'Tỷ trọng',
                  dataIndex: 'v',
                  width: 220,
                  render: v => (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div className="bar-track" style={{ flex: 1 }}>
                        <span
                          className="bar-seg"
                          style={{
                            width: `${totalBytes ? (v / totalBytes) * 100 : 0}%`,
                            background: dir === 'in' ? 'var(--in)' : 'var(--out)'
                          }}
                        />
                      </div>
                      <span className="num mut" style={{ minWidth: 38, textAlign: 'right', fontSize: 12 }}>
                        {pct(v, totalBytes)}
                      </span>
                    </div>
                  )
                },
                {
                  title: 'Dung lượng',
                  dataIndex: 'v',
                  align: 'right',
                  sorter: (a, b) => a.v - b.v,
                  render: v => <span className="num" style={{ fontWeight: 600 }}>{bytes(v)}</span>
                },
                {
                  title: '',
                  width: 90,
                  align: 'right',
                  render: (_, r) => {
                    const vlan = r.s.slice(2);
                    const app = r.t.slice(2);
                    const valid = vlan !== 'VLAN khác' && app !== 'Ứng dụng khác';
                    return (
                      <Button
                        size="small"
                        type="link"
                        onClick={() => flows({
                          ...(vlan !== 'VLAN khác' ? { vlan } : {}),
                          ...(app !== 'Ứng dụng khác' ? { app } : {}),
                          dir
                        })}
                        title={valid ? `Xem nhật ký ${vlan} – ${app}` : 'Xem nhật ký liên quan'}
                      >
                        Nhật ký
                      </Button>
                    );
                  }
                }
              ]}
            />
          </Card>
        </>
      )}
    </>
  );
}
