import React, { useEffect, useMemo, useState } from 'react';
import { App as AntApp, Badge, Button, DatePicker, Form, Input, InputNumber, Select, Space, Table, Tag } from 'antd';
import {
  ClearOutlined,
  DownloadOutlined,
  FilterOutlined,
  SearchOutlined,
  StopOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, bytes, DIR, dt, dur, int, qs } from '../util.js';
import { Card, CopyIp, DirBadge, PageHead } from '../components.jsx';

function initToForm(init = {}) {
  const out = { ...init };
  if (init.from && !init.time) {
    out.time = [dayjs(init.from), init.to ? dayjs(init.to) : dayjs()];
  }
  delete out.from;
  delete out.to;
  return out;
}

function formToQuery(v = {}) {
  const [a, b] = v.time || [];
  const { time, ...rest } = v;
  return {
    ...rest,
    from: a ? +a : Date.now() - 36e5,
    ...(b ? { to: +b } : {})
  };
}

export default function Logs({ meta, host, init, block }) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const initialForm = useMemo(() => initToForm(init || {}), [init]);
  const [q, setQ] = useState(() => formToQuery(initialForm));
  const [st, setSt] = useState({ rows: [], next: null });
  const [busy, setBusy] = useState(false);

  const load = async cursor => {
    setBusy(true);
    try {
      const r = await api('flows?' + qs({ ...q, cursor }));
      setSt(p => ({ rows: cursor ? [...p.rows, ...r.rows] : r.rows, next: r.next }));
    } catch (e) {
      message.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    load();
  }, [q]);

  const applyFilter = patch => {
    const next = { ...form.getFieldsValue(), ...patch };
    form.setFieldsValue(next);
    setQ(formToQuery(next));
  };

  const resetFilters = () => {
    form.resetFields();
    form.setFieldsValue({ time: null, ip: undefined, vlan: undefined, dir: undefined, app: undefined, domain: undefined, port: undefined, action: undefined });
    setQ(formToQuery({}));
  };

  const activeFilterCount = [q.ip, q.vlan, q.dir, q.app, q.domain, q.port, q.action].filter(Boolean).length;

  const columns = useMemo(() => [
    {
      title: 'Thời gian',
      dataIndex: 'ts',
      width: 138,
      render: t => <span className="mono">{dt(t)}</span>
    },
    {
      title: 'Chiều',
      dataIndex: 'dir',
      width: 100,
      render: d => <DirBadge d={d} />
    },
    {
      title: 'Máy nội bộ',
      dataIndex: 'host',
      width: 205,
      render: (h, r) => (
        <div>
          <a onClick={() => host(h)} style={{ fontWeight: 500 }}>{r.name || h}</a>
          <div className="mut" style={{ fontSize: 12 }}>
            {r.name ? <span className="mono" style={{ fontSize: 11.5 }}>{h} · </span> : null}
            {r.vlan}
          </div>
        </div>
      )
    },
    {
      title: 'Kết nối với',
      dataIndex: 'peer',
      width: 235,
      render: (p, r) => (
        <div>
          {r.domain && (
            <div style={{ fontWeight: 500, wordBreak: 'break-all' }} title={r.domain_src === 'dns' ? 'Suy từ lượt tra DNS trước đó, có thể sai khi nhiều trang dùng chung IP' : 'FortiGate ghi nhận trong phiên này'}>
              {r.domain}{r.domain_src === 'dns' && <span className="mut"> (theo DNS)</span>}
            </div>
          )}
          <span className="mono" style={r.domain ? { fontSize: 11.5 } : undefined}>{p}</span>
          <div className="mut" style={{ fontSize: 12 }}>{r.peer_label || '–'}</div>
        </div>
      )
    },
    {
      title: 'Cổng',
      dataIndex: 'dst_port',
      width: 100,
      render: (p, r) => <span className="mono">{p} <span className="mut">{r.proto}</span></span>
    },
    {
      title: 'Ứng dụng',
      dataIndex: 'app',
      width: 160,
      ellipsis: true,
      render: app => app ? <span style={{ fontWeight: 500 }}>{app}</span> : <span className="mut">–</span>
    },
    {
      title: 'Kết quả',
      dataIndex: 'denied',
      width: 112,
      render: (d, r) => d ? (
        <Tag color="error" icon={<StopOutlined />} style={{ margin: 0 }}>Chặn</Tag>
      ) : r.closed ? (
        <Tag color="success" style={{ margin: 0 }}>Cho phép</Tag>
      ) : (
        <Tag color="processing" style={{ margin: 0 }}><Badge status="processing" /> Đang chạy</Tag>
      )
    },
    {
      title: 'Policy',
      dataIndex: 'policy',
      width: 82,
      ellipsis: true,
      render: p => <span className="mono mut">{p || '–'}</span>
    },
    {
      title: 'Vào',
      width: 92,
      align: 'right',
      render: (_, r) => <span className="num">{r.dir === 'internal' ? '–' : bytes(r.bi)}</span>
    },
    {
      title: 'Ra',
      width: 92,
      align: 'right',
      render: (_, r) => <span className="num">{r.dir === 'internal' ? '–' : bytes(r.bo)}</span>
    },
    {
      title: 'Nội bộ',
      width: 92,
      align: 'right',
      render: (_, r) => <span className="num">{r.dir === 'internal' ? bytes(r.bl) : '–'}</span>
    }
  ], [host]);

  return (
    <>
      <PageHead
        title="Nhật ký kết nối"
        desc="Tra cứu chi tiết từng phiên mạng ghi nhận từ FortiGate. Bấm dấu + đầu dòng để xem đầy đủ cổng nguồn, thời lượng và lọc nhanh."
        refreshing={busy}
        onRefresh={() => load()}
        extra={
          <Button
            icon={<DownloadOutlined />}
            href={'/api/flows.csv?' + qs(q)}
            title="Xuất tối đa 100.000 dòng ra file CSV mở được bằng Excel"
          >
            Xuất CSV (Excel)
          </Button>
        }
      />

      <div className="filter-card">
        <div className="quick-pills" role="group" aria-label="Lọc nhanh">
          <span className="mut" style={{ fontSize: 12, marginRight: 2 }}><FilterOutlined /> Nhanh:</span>
          <button
            type="button"
            className={`pill-btn${!q.dir && !q.action ? ' active' : ''}`}
            onClick={() => applyFilter({ dir: undefined, action: undefined })}
          >
            Tất cả
          </button>
          <button
            type="button"
            className={`pill-btn crit${q.action === 'deny' ? ' active' : ''}`}
            onClick={() => applyFilter({ action: q.action === 'deny' ? undefined : 'deny' })}
          >
            <StopOutlined /> Chỉ bị chặn
          </button>
          <button
            type="button"
            className={`pill-btn${q.dir === 'out' ? ' active' : ''}`}
            onClick={() => applyFilter({ dir: q.dir === 'out' ? undefined : 'out' })}
          >
            Chiều ra
          </button>
          <button
            type="button"
            className={`pill-btn${q.dir === 'in' ? ' active' : ''}`}
            onClick={() => applyFilter({ dir: q.dir === 'in' ? undefined : 'in' })}
          >
            Chiều vào
          </button>
          <button
            type="button"
            className={`pill-btn${q.dir === 'internal' ? ' active' : ''}`}
            onClick={() => applyFilter({ dir: q.dir === 'internal' ? undefined : 'internal' })}
          >
            Nội bộ VLAN
          </button>
          {activeFilterCount > 0 && (
            <Button
              size="small"
              type="text"
              icon={<ClearOutlined />}
              onClick={resetFilters}
              style={{ marginInlineStart: 'auto' }}
            >
              Xóa bộ lọc ({activeFilterCount})
            </Button>
          )}
        </div>

        <div className="filter-divider" />

        <Form
          form={form}
          layout="inline"
          className="filter-row"
          initialValues={initialForm}
          onFinish={v => setQ(formToQuery(v))}
        >
          <Form.Item name="time" noStyle>
            <DatePicker.RangePicker
              showTime={{ format: 'HH:mm' }}
              format="DD/MM HH:mm"
              placeholder={['1 giờ gần nhất', 'Đến hiện tại']}
              presets={[1, 6, 24, 72].map(h => ({
                label: h < 24 ? `${h} giờ qua` : `${h / 24} ngày qua`,
                value: [dayjs().subtract(h, 'h'), dayjs()]
              }))}
            />
          </Form.Item>
          <Form.Item name="ip" noStyle>
            <Input
              allowClear
              prefix={<SearchOutlined className="mut" />}
              placeholder="IP, tên máy hoặc khoa"
              style={{ width: 205 }}
              aria-label="Tìm theo IP, tên máy hoặc khoa"
            />
          </Form.Item>
          <Form.Item name="vlan" noStyle>
            <Select
              allowClear
              showSearch
              placeholder="VLAN"
              style={{ width: 155 }}
              options={meta.vlans.map(v => ({ value: v, label: v }))}
              aria-label="Lọc theo VLAN"
            />
          </Form.Item>
          <Form.Item name="dir" noStyle>
            <Select
              allowClear
              placeholder="Chiều"
              style={{ width: 110 }}
              options={Object.entries(DIR).map(([value, label]) => ({ value, label }))}
              aria-label="Lọc theo chiều lưu lượng"
            />
          </Form.Item>
          <Form.Item name="app" noStyle>
            <Input allowClear placeholder="Ứng dụng" style={{ width: 140 }} aria-label="Lọc theo ứng dụng" />
          </Form.Item>
          <Form.Item name="domain" noStyle>
            <Input allowClear placeholder="Tên miền" style={{ width: 150 }} aria-label="Lọc theo tên miền" />
          </Form.Item>
          <Form.Item name="port" noStyle>
            <InputNumber
              min={0}
              max={65535}
              placeholder="Cổng đích"
              controls={false}
              style={{ width: 100 }}
              aria-label="Lọc theo cổng đích"
            />
          </Form.Item>
          <Form.Item name="action" noStyle>
            <Select
              allowClear
              placeholder="Kết quả"
              style={{ width: 118 }}
              options={[{ value: 'accept', label: 'Cho phép' }, { value: 'deny', label: 'Chặn' }]}
              aria-label="Lọc theo kết quả kết nối"
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>Lọc</Button>
        </Form>
      </div>

      <Card
        title="Danh sách kết nối"
        sub={`Đang hiển thị ${int(st.rows.length)} kết nối${st.next ? ' (còn thêm kết quả)' : ''}`}
      >
        <Table
          size="small"
          rowKey="id"
          loading={busy}
          dataSource={st.rows}
          columns={columns}
          pagination={false}
          scroll={{ x: 1380 }}
          locale={{ emptyText: 'Không có kết nối nào khớp với bộ lọc hiện tại' }}
          expandable={{
            expandedRowRender: r => (
              <div className="flow-expand">
                <div className="flow-expand-item">
                  <span className="k">Nguồn → Đích</span>
                  <span className="mono">
                    {r.src_ip}:{r.src_port} → {r.dst_ip}:{r.dst_port}
                  </span>
                </div>
                <div className="flow-expand-item">
                  <span className="k">Khoa / Phòng</span>
                  <span>{r.dept || <span className="mut">Chưa gán</span>}</span>
                </div>
                <div className="flow-expand-item">
                  <span className="k">Dịch vụ / Giao thức</span>
                  <span>{r.service || '–'} ({r.proto})</span>
                </div>
                <div className="flow-expand-item">
                  <span className="k">Thời lượng phiên</span>
                  <span className="num">{dur(r.duration)}</span>
                </div>
                <div className="flow-expand-item">
                  <span className="k">Thao tác nhanh</span>
                  <Space size={6} wrap>
                    <Button size="small" onClick={() => host(r.host)}>Hồ sơ máy</Button>
                    <Button size="small" onClick={() => applyFilter({ ip: r.host })}>Lọc máy này</Button>
                    {r.app && <Button size="small" onClick={() => applyFilter({ app: r.app })}>Lọc {r.app}</Button>}
                    {r.domain && <Button size="small" onClick={() => applyFilter({ domain: r.domain })}>Lọc {r.domain}</Button>}
                    {r.dir !== 'internal' && <Button size="small" danger onClick={() => block(r.peer)}>Chặn IP {r.peer}</Button>}
                    {r.domain && <Button size="small" danger onClick={() => block(r.domain)}>Chặn {r.domain}</Button>}
                    <CopyIp ip={r.peer} />
                  </Space>
                </div>
              </div>
            )
          }}
        />
        {st.next && (
          <div style={{ textAlign: 'center', paddingTop: 14 }}>
            <Button loading={busy} onClick={() => load(st.next)}>
              Tải thêm 200 kết nối
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
