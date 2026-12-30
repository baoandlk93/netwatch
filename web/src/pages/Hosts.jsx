import React, { useMemo, useState } from 'react';
import { App as AntApp, Button, Input, Modal, Select, Space, Table, Tag } from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CheckCircleOutlined,
  DesktopOutlined,
  SearchOutlined,
  StopOutlined,
  UploadOutlined
} from '@ant-design/icons';
import { api, bytes, dt, int, relTime, useAdmin, useApi } from '../util.js';
import { Card, CopyIp, Err, PageHead, StatCard } from '../components.jsx';

export default function Hosts({ range, meta, host }) {
  const admin = useAdmin();
  const { message } = AntApp.useApp();
  const { data, error, loading, refreshing, updatedAt, reload } = useApi('hosts?range=' + range, 30000);
  const [search, setSearch] = useState('');
  const [vlanFilter, setVlanFilter] = useState(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [importing, setImporting] = useState(false);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data || []).filter(r => {
      if (vlanFilter && r.vlan !== vlanFilter) return false;
      if (!q) return true;
      return [r.ip, r.name, r.auto_name, r.dept, r.vlan, r.note].join(' ').toLowerCase().includes(q);
    });
  }, [data, search, vlanFilter]);

  const stats = useMemo(() => {
    const list = data || [];
    let active = 0, named = 0, totalBytes = 0, blocked = 0;
    for (const r of list) {
      if (r.i + r.o + r.l > 0) active++;
      if (r.name || r.dept) named++;
      totalBytes += (r.i || 0) + (r.o || 0);
      blocked += r.d || 0;
    }
    return { total: list.length, active, named, totalBytes, blocked };
  }, [data]);

  const imp = async () => {
    setImporting(true);
    try {
      const r = await api('hosts/import', { method: 'POST', body: JSON.stringify({ text }) });
      message.success(
        `Đã nhập ${r.n} máy` +
        (r.bad.length ? `, bỏ qua dòng ${r.bad.slice(0, 8).join(', ')} vì cột đầu không phải IP` : '')
      );
      setOpen(false);
      setText('');
      reload();
    } catch (e) {
      message.error(e.message);
    } finally {
      setImporting(false);
    }
  };

  const numCol = k => ({
    dataIndex: k,
    align: 'right',
    render: v => <span className="num">{v ? bytes(v) : <span className="mut">0 B</span>}</span>,
    sorter: (a, b) => a[k] - b[k]
  });

  return (
    <>
      <PageHead
        title="Máy trong mạng"
        desc="Danh bạ thiết bị nội bộ và thống kê lưu lượng. Bấm vào một dòng để xem hồ sơ chi tiết hoặc cập nhật tên, khoa/phòng."
        updatedAt={updatedAt}
        refreshing={refreshing}
        onRefresh={reload}
        extra={admin &&
          <Button type="primary" icon={<UploadOutlined />} onClick={() => setOpen(true)}>
            Nhập từ Excel
          </Button>
        }
      />
      <Err e={error} onRetry={reload} />

      <div className="grid grid-kpi" style={{ marginBottom: 14 }}>
        <StatCard
          tone="brand"
          label="Tổng số máy đã biết"
          value={int(stats.total)}
          icon={<DesktopOutlined />}
          iconTone="in"
          meta={<span>{int(stats.active)} máy phát sinh lưu lượng</span>}
        />
        <StatCard
          tone="good"
          label="Đã gán tên / khoa"
          value={int(stats.named)}
          icon={<CheckCircleOutlined />}
          meta={<span>{stats.total ? Math.round((stats.named / stats.total) * 100) : 0}% danh bạ</span>}
        />
        <StatCard
          tone="in"
          label="Tổng vào + ra Internet"
          value={bytes(stats.totalBytes)}
          icon={<ArrowDownOutlined />}
          meta={<span>Cộng dồn toàn bộ máy trong kỳ</span>}
        />
        <StatCard
          tone={stats.blocked ? 'crit' : 'int'}
          label="Lượt kết nối bị chặn"
          value={int(stats.blocked)}
          icon={<StopOutlined />}
          meta={<span>Trên tất cả thiết bị nội bộ</span>}
        />
      </div>

      <div className="filter-card">
        <div className="filter-row">
          <Input
            allowClear
            prefix={<SearchOutlined className="mut" />}
            placeholder="Tìm theo IP, tên máy, khoa/phòng, ghi chú..."
            style={{ width: 320 }}
            value={search}
            onChange={e => setSearch(e.target.value)}
            aria-label="Tìm kiếm máy trong mạng"
          />
          <Select
            allowClear
            showSearch
            placeholder="Lọc theo VLAN"
            style={{ width: 190 }}
            value={vlanFilter}
            onChange={setVlanFilter}
            options={meta.vlans.map(v => ({ value: v, label: v }))}
            aria-label="Lọc theo VLAN"
          />
          <span className="mut" style={{ marginInlineStart: 'auto', fontSize: 12.5 }}>
            Hiển thị <b>{int(rows.length)}</b> / {int(stats.total)} máy
          </span>
        </div>
      </div>

      <Card>
        <Table
          size="small"
          rowKey="ip"
          dataSource={rows}
          loading={loading && !data}
          rowClassName={() => 'ant-table-row-clickable'}
          onRow={r => ({ onClick: () => host(r.ip) })}
          pagination={{ defaultPageSize: 25, showSizeChanger: true, pageSizeOptions: ['25', '50', '100'] }}
          scroll={{ x: 960 }}
          columns={[
            {
              title: 'Địa chỉ IP',
              dataIndex: 'ip',
              width: 155,
              render: ip => (
                <Space size={4}>
                  <span className="mono" style={{ fontWeight: 600 }}>{ip}</span>
                  <CopyIp ip={ip} subtle />
                </Space>
              )
            },
            {
              title: 'Tên máy',
              render: (_, r) => r.name ? (
                <span style={{ fontWeight: 500 }}>{r.name}</span>
              ) : r.auto_name ? (
                <span className="mut">{r.auto_name}</span>
              ) : (
                <span className="mut">–</span>
              )
            },
            {
              title: 'Khoa / Phòng',
              dataIndex: 'dept',
              render: d => d || <span className="mut">Chưa gán</span>
            },
            {
              title: 'VLAN',
              dataIndex: 'vlan',
              render: v => v ? <Tag style={{ margin: 0 }}>{v}</Tag> : <span className="mut">–</span>
            },
            { title: <><ArrowDownOutlined style={{ color: 'var(--in)' }} /> Vào</>, ...numCol('i') },
            { title: <><ArrowUpOutlined style={{ color: 'var(--out)' }} /> Ra</>, ...numCol('o') },
            { title: 'Nội bộ', ...numCol('l') },
            {
              title: 'Bị chặn',
              dataIndex: 'd',
              align: 'right',
              sorter: (a, b) => a.d - b.d,
              render: d => d ? <Tag color="error" style={{ margin: 0 }}>{int(d)}</Tag> : <span className="mut">0</span>
            },
            {
              title: 'Hoạt động gần nhất',
              dataIndex: 'last_ts',
              width: 155,
              sorter: (a, b) => (a.last_ts || 0) - (b.last_ts || 0),
              render: t => t ? (
                <span title={dt(t)}>
                  <div>{relTime(t)}</div>
                  <div className="mono mut" style={{ fontSize: 11 }}>{dt(t)}</div>
                </span>
              ) : '–'
            }
          ]}
        />
      </Card>

      <Modal
        title="Nhập danh sách máy từ Excel"
        open={open}
        onCancel={() => setOpen(false)}
        onOk={imp}
        confirmLoading={importing}
        okText="Nhập danh sách"
        cancelText="Hủy"
        okButtonProps={{ disabled: !text.trim() }}
        width={580}
      >
        <p style={{ marginTop: 0 }}>
          Trong Excel, chọn 4 cột theo đúng thứ tự <b>IP · Tên máy · Khoa/Phòng · Ghi chú</b>, sao chép (Ctrl+C) rồi dán vào ô bên dưới. IP đã tồn tại sẽ được cập nhật thông tin mới.
        </p>
        <Input.TextArea
          rows={9}
          value={text}
          onChange={e => setText(e.target.value)}
          className="mono"
          placeholder={'192.168.30.15\tPC-TIEPNHAN-01\tKhoa Khám bệnh\tQuầy số 1\n192.168.20.10\tSRV-HIS\tPhòng CNTT\tMáy chủ bệnh án'}
        />
      </Modal>
    </>
  );
}
