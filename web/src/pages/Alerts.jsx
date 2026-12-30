import React, { useMemo, useState } from 'react';
import { App as AntApp, Button, Input, Popconfirm, Segmented, Space, Table, Tag } from 'antd';
import {
  CheckCircleFilled,
  CheckOutlined,
  ExclamationCircleFilled,
  FileTextOutlined,
  SearchOutlined,
  WarningFilled
} from '@ant-design/icons';
import { api, dt, int, relTime, useAdmin, useApi } from '../util.js';
import { Card, Err, PageHead, StatCard } from '../components.jsx';

const SEV = {
  critical: { color: 'error', label: 'Nghiêm trọng', icon: <ExclamationCircleFilled /> },
  serious: { color: 'volcano', label: 'Cao', icon: <WarningFilled /> },
  warning: { color: 'gold', label: 'Chú ý', icon: <WarningFilled /> }
};

export default function Alerts({ host, flows, onChanged }) {
  const { message } = AntApp.useApp();
  const admin = useAdmin();
  const [all, setAll] = useState(false);
  const [sevFilter, setSevFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [ackingAll, setAckingAll] = useState(false);
  const { data, error, loading, refreshing, updatedAt, reload } = useApi('alerts' + (all ? '?all=1' : ''), 15000);

  const counts = useMemo(() => {
    const c = { critical: 0, serious: 0, warning: 0, open: 0 };
    for (const r of data || []) {
      if (!r.acked) {
        c.open++;
        if (c[r.sev] !== undefined) c[r.sev]++;
      }
    }
    return c;
  }, [data]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data || []).filter(r => {
      if (sevFilter !== 'all' && r.sev !== sevFilter) return false;
      if (!q) return true;
      return [r.title, r.detail, r.host, r.rule].join(' ').toLowerCase().includes(q);
    });
  }, [data, sevFilter, search]);

  const ack = async id => {
    try {
      await api(`alerts/${id}/ack`, { method: 'POST' });
      message.success('Đã xác nhận xử lý cảnh báo');
      reload();
      onChanged?.();
    } catch (e) {
      message.error(e.message);
    }
  };

  const ackAllOpen = async () => {
    const targets = (data || []).filter(r => !r.acked);
    if (!targets.length) return;
    setAckingAll(true);
    try {
      for (const r of targets) {
        await api(`alerts/${r.id}/ack`, { method: 'POST' });
      }
      message.success(`Đã xác nhận xử lý ${targets.length} cảnh báo`);
      reload();
      onChanged?.();
    } catch (e) {
      message.error(e.message);
    } finally {
      setAckingAll(false);
    }
  };

  return (
    <>
      <PageHead
        title="Cảnh báo an toàn mạng"
        desc="Phát hiện tự động tải lên bất thường, VLAN hạn chế ra Internet, cổng nhạy cảm và đột biến chặn kết nối"
        updatedAt={updatedAt}
        refreshing={refreshing}
        onRefresh={reload}
        extra={
          admin && counts.open > 0 && (
            <Popconfirm
              title={`Đánh dấu tất cả ${counts.open} cảnh báo là đã xử lý?`}
              okText="Xác nhận"
              cancelText="Hủy"
              onConfirm={ackAllOpen}
            >
              <Button icon={<CheckOutlined />} loading={ackingAll}>
                Xử lý tất cả ({counts.open})
              </Button>
            </Popconfirm>
          )
        }
      />
      <Err e={error} onRetry={reload} />

      <div className="grid grid-kpi" style={{ marginBottom: 14 }}>
        <StatCard
          tone={counts.open ? 'crit' : 'good'}
          hot={Boolean(counts.open)}
          label="Chưa xử lý"
          value={int(counts.open)}
          icon={counts.open ? <WarningFilled /> : <CheckCircleFilled />}
          onClick={() => setSevFilter('all')}
          meta={<span>{counts.open ? 'Bấm để xem tất cả mức' : 'Mạng ổn định'}</span>}
        />
        <StatCard
          tone="crit"
          label="Mức nghiêm trọng"
          value={int(counts.critical)}
          icon={<ExclamationCircleFilled />}
          onClick={() => setSevFilter(sevFilter === 'critical' ? 'all' : 'critical')}
          meta={<span>{sevFilter === 'critical' ? 'Đang lọc mức này' : 'Bấm để lọc'}</span>}
        />
        <StatCard
          tone="out"
          label="Mức cao"
          value={int(counts.serious)}
          icon={<WarningFilled />}
          iconTone="warn"
          onClick={() => setSevFilter(sevFilter === 'serious' ? 'all' : 'serious')}
          meta={<span>{sevFilter === 'serious' ? 'Đang lọc mức này' : 'Bấm để lọc'}</span>}
        />
        <StatCard
          tone="int"
          label="Mức chú ý"
          value={int(counts.warning)}
          icon={<WarningFilled />}
          onClick={() => setSevFilter(sevFilter === 'warning' ? 'all' : 'warning')}
          meta={<span>{sevFilter === 'warning' ? 'Đang lọc mức này' : 'Bấm để lọc'}</span>}
        />
      </div>

      <div className="filter-card">
        <div className="filter-row">
          <Segmented
            value={all}
            onChange={setAll}
            options={[
              { value: false, label: `Chưa xử lý (${counts.open})` },
              { value: true, label: 'Tất cả lịch sử' }
            ]}
          />
          <div className="quick-pills" role="group" aria-label="Lọc theo mức độ">
            {[
              ['all', 'Mọi mức'],
              ['critical', 'Nghiêm trọng'],
              ['serious', 'Cao'],
              ['warning', 'Chú ý']
            ].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`pill-btn${k === 'critical' ? ' crit' : k === 'serious' ? ' warn' : ''}${sevFilter === k ? ' active' : ''}`}
                onClick={() => setSevFilter(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
          <Input
            allowClear
            prefix={<SearchOutlined className="mut" />}
            placeholder="Tìm nội dung hoặc IP..."
            style={{ width: 240, marginInlineStart: 'auto' }}
            value={search}
            onChange={e => setSearch(e.target.value)}
            aria-label="Tìm kiếm cảnh báo"
          />
        </div>
      </div>

      <Card>
        {!loading && !rows.length && !all && !search && sevFilter === 'all' ? (
          <div className="healthy-empty">
            <div className="healthy-empty-icon" aria-hidden="true">
              <CheckCircleFilled />
            </div>
            <h3 style={{ margin: '4px 0 0', fontSize: 16 }}>Mạng đang ổn định</h3>
            <p className="mut" style={{ margin: 0, maxWidth: 420 }}>
              Hiện không có cảnh báo nào chưa xử lý. Bạn có thể chuyển sang tab <b>Tất cả lịch sử</b> để xem lại các cảnh báo trước đó.
            </p>
          </div>
        ) : (
          <Table
            size="small"
            rowKey="id"
            loading={loading && !data}
            dataSource={rows}
            scroll={{ x: 860 }}
            rowClassName={r => !r.acked && (r.sev === 'critical' ? 'alert-row-critical' : r.sev === 'serious' ? 'alert-row-serious' : '')}
            locale={{ emptyText: 'Không có cảnh báo nào khớp bộ lọc' }}
            pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
            columns={[
              {
                title: 'Mức độ',
                dataIndex: 'sev',
                width: 135,
                render: s => {
                  const m = SEV[s] || SEV.warning;
                  return <Tag icon={m.icon} color={m.color} style={{ margin: 0 }}>{m.label}</Tag>;
                }
              },
              {
                title: 'Nội dung cảnh báo',
                render: (_, r) => (
                  <div>
                    <div style={{ fontWeight: 600 }}>{r.title}</div>
                    <div className="mut" style={{ fontSize: 12.5 }}>{r.detail}</div>
                  </div>
                )
              },
              {
                title: 'Máy liên quan',
                dataIndex: 'host',
                width: 145,
                render: h => h ? (
                  <a className="mono" onClick={() => host(h)}>{h}</a>
                ) : (
                  <span className="mut">Hệ thống</span>
                )
              },
              {
                title: 'Gần nhất',
                dataIndex: 'last_ts',
                width: 155,
                render: (t, r) => (
                  <div title={`Bắt đầu: ${dt(r.ts)} · Gần nhất: ${dt(t)}`}>
                    <div style={{ fontWeight: 500 }}>{relTime(t)}</div>
                    <div className="mono mut" style={{ fontSize: 11 }}>{dt(t)}</div>
                  </div>
                )
              },
              {
                title: 'Thao tác',
                width: 195,
                align: 'right',
                render: (_, r) => (
                  <Space size={6}>
                    {r.host && (
                      <Button size="small" icon={<FileTextOutlined />} onClick={() => flows({ ip: r.host })}>
                        Nhật ký
                      </Button>
                    )}
                    {r.acked ? (
                      <Tag icon={<CheckOutlined />} color="default" style={{ margin: 0 }}>Đã xử lý</Tag>
                    ) : admin && (
                      <Button size="small" type="primary" ghost onClick={() => ack(r.id)}>
                        Đã xử lý
                      </Button>
                    )}
                  </Space>
                )
              }
            ]}
          />
        )}
      </Card>
    </>
  );
}
