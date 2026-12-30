import React, { useEffect, useId, useMemo, useState } from 'react';
import { Alert as Note, App as AntApp, Button, Drawer, Form, Input, Skeleton, Space, Table, Tag } from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CheckOutlined,
  FileTextOutlined,
  SaveOutlined,
  SwapOutlined,
  WarningFilled
} from '@ant-design/icons';
import { api, bytes, relTime, useAdmin, useApi } from '../util.js';
import { Chart, inOut } from '../charts.jsx';
import { BarLegend, Bars, Card, CopyIp, Err, StatCard } from '../components.jsx';

export default function HostDrawer({ ip, close, range, flows, sites, onAlertChanged, dark }) {
  const { message } = AntApp.useApp();
  const admin = useAdmin();
  const { data: d, error, loading, reload } = useApi(ip && `hosts/${encodeURIComponent(ip)}?range=${range}`, 15000);
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const uid = useId();
  const ok = Boolean(d && d.host.ip === ip);

  const opt = useMemo(() => ok && inOut(d.series, { type: 'bar', range }), [d, range, dark, ok]);

  const totals = useMemo(() => {
    if (!ok) return { i: 0, o: 0, l: 0, openAlerts: 0 };
    return {
      i: d.series.reduce((s, r) => s + (r.i || 0), 0),
      o: d.series.reduce((s, r) => s + (r.o || 0), 0),
      l: d.series.reduce((s, r) => s + (r.l || 0), 0),
      openAlerts: d.alerts.filter(a => !a.acked).length
    };
  }, [d, ok]);

  useEffect(() => {
    if (ok) {
      form.setFieldsValue({
        name: d.host.name || '',
        dept: d.host.dept || '',
        note: d.host.note || ''
      });
    }
  }, [ip, ok]);

  const save = async v => {
    setSaving(true);
    try {
      await api('hosts/' + encodeURIComponent(ip), { method: 'PUT', body: JSON.stringify(v) });
      message.success('Đã lưu thông tin máy');
      reload();
    } catch (e) {
      message.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const ack = async id => {
    try {
      await api(`alerts/${id}/ack`, { method: 'POST' });
      message.success('Đã xác nhận xử lý cảnh báo');
      reload();
      onAlertChanged?.();
    } catch (e) {
      message.error(e.message);
    }
  };

  const openAlerts = ok ? d.alerts.filter(a => !a.acked) : [];

  return (
    <Drawer
      open={Boolean(ip)}
      onClose={close}
      size={Math.min(820, typeof window !== 'undefined' ? window.innerWidth : 820)}
      title={
        <Space size={8} wrap>
          <span>{ok ? (d.host.name || d.host.auto_name || ip) : ip}</span>
          {ip && (
            <Tag className="mono" style={{ margin: 0 }}>
              {ip} <CopyIp ip={ip} subtle />
            </Tag>
          )}
          {ok && d.host.dept && <Tag color="blue" style={{ margin: 0 }}>{d.host.dept}</Tag>}
        </Space>
      }
      extra={
        <Button type="primary" icon={<FileTextOutlined />} onClick={() => flows({ ip })}>
          Xem nhật ký
        </Button>
      }
      forceRender
    >
      <Err e={error} onRetry={reload} />

      <Card title="Thông tin định danh" headingLevel={3} style={{ marginBottom: 12 }}>
        <Form form={form} onFinish={save} disabled={!admin} className="drawer-form-grid">
          <div className="drawer-form-field">
            <label htmlFor={`${uid}-name`}>Tên máy</label>
            <Form.Item name="name" noStyle>
              <Input id={`${uid}-name`} placeholder="VD: PC-TIEPNHAN-01" />
            </Form.Item>
          </div>
          <div className="drawer-form-field">
            <label htmlFor={`${uid}-dept`}>Khoa / Phòng</label>
            <Form.Item name="dept" noStyle>
              <Input id={`${uid}-dept`} placeholder="VD: Khoa Khám bệnh" />
            </Form.Item>
          </div>
          <div className="drawer-form-field">
            <label htmlFor={`${uid}-note`}>Ghi chú</label>
            <Form.Item name="note" noStyle>
              <Input id={`${uid}-note`} placeholder="Vị trí, người phụ trách..." />
            </Form.Item>
          </div>
          {admin && <div>
            <Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={saving} block>
              Lưu
            </Button>
          </div>}
        </Form>
      </Card>

      {loading && !ok ? (
        <Skeleton active paragraph={{ rows: 6 }} />
      ) : ok && (
        <>
          <div className="grid grid-kpi" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))' }}>
            <StatCard tone="in" label="Vào" value={bytes(totals.i)} icon={<ArrowDownOutlined />} />
            <StatCard tone="out" label="Ra" value={bytes(totals.o)} icon={<ArrowUpOutlined />} />
            <StatCard tone="int" label="Nội bộ" value={bytes(totals.l)} icon={<SwapOutlined />} />
            <StatCard
              tone={totals.openAlerts ? 'crit' : 'good'}
              hot={Boolean(totals.openAlerts)}
              label="Cảnh báo mở"
              value={totals.openAlerts}
              icon={<WarningFilled />}
            />
          </div>

          {openAlerts.length > 0 && (
            <div className="stack-gap" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {openAlerts.map(a => (
                <Note
                  key={a.id}
                  type={a.sev === 'critical' ? 'error' : 'warning'}
                  showIcon
                  title={`${a.title} · ${relTime(a.last_ts)}`}
                  description={a.detail}
                  action={admin &&
                    <Button size="small" icon={<CheckOutlined />} onClick={() => ack(a.id)}>
                      Đã xử lý
                    </Button>
                  }
                />
              ))}
            </div>
          )}

          <Card className="stack-gap" title="Dung lượng vào và ra theo thời gian" headingLevel={3}>
            <Chart height={210} option={opt} label="Biểu đồ dung lượng của máy" />
          </Card>

          <div className="grid grid-drawer-2 stack-gap">
            <Card title="Ứng dụng sử dụng" headingLevel={3} extra={<BarLegend />}>
              <Bars
                rows={d.apps.filter(r => r.i + r.o)}
                onClick={r => flows({ ip, app: r.k })}
              />
            </Card>
            <Card title="Quốc gia kết nối" headingLevel={3} extra={<BarLegend />}>
              <Bars rows={d.dest.filter(r => r.i + r.o)} />
            </Card>
          </div>

          <Card className="stack-gap" title="Trang web truy cập" sub="10 trang dùng nhiều nhất, gộp theo tên miền chính" headingLevel={3} extra={<Space size={10}><BarLegend /><Button size="small" onClick={() => sites({ ip })}>Xem chi tiết</Button></Space>}>
            <Bars rows={d.sites} sub={r => r.owner} onClick={r => flows({ ip, domain: r.k })} emptyText="Chưa có log tên miền cho máy này" />
          </Card>

          <Card
            className="stack-gap"
            title="Địa chỉ trao đổi nhiều nhất"
            sub="Tính trong khoảng nhật ký chi tiết còn lưu"
            headingLevel={3}
          >
            <Table
              size="small"
              rowKey="k"
              dataSource={d.peers}
              pagination={false}
              locale={{ emptyText: 'Chưa có dữ liệu trao đổi' }}
              columns={[
                {
                  title: 'Địa chỉ',
                  dataIndex: 'k',
                  render: k => (
                    <Space size={4}>
                      <span className="mono">{k}</span>
                      <CopyIp ip={k} subtle />
                    </Space>
                  )
                },
                { title: 'Nơi / VLAN', dataIndex: 'c', render: c => c || <span className="mut">–</span> },
                { title: 'Vào', dataIndex: 'i', align: 'right', render: v => <span className="num">{bytes(v)}</span> },
                { title: 'Ra', dataIndex: 'o', align: 'right', render: v => <span className="num">{bytes(v)}</span> },
                { title: 'Nội bộ', dataIndex: 'l', align: 'right', render: v => <span className="num">{bytes(v)}</span> }
              ]}
            />
          </Card>
        </>
      )}
    </Drawer>
  );
}
