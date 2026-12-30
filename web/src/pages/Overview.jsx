import React, { useMemo, useState } from 'react';
import { Button, Segmented, Table, Tag } from 'antd';
import {
  ApiOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  CheckCircleFilled,
  CloudServerOutlined,
  RightOutlined,
  StopOutlined,
  SwapOutlined,
  WarningFilled
} from '@ant-design/icons';
import { bps, bytes, dt, int, pct, useApi, useStream } from '../util.js';
import { Chart, inOut } from '../charts.jsx';
import { BarLegend, Bars, Card, Err, PageHead, PageSkeleton, StatCard } from '../components.jsx';

const STEP_MS = { '1h': 6e4, '6h': 3e5, '24h': 36e5, '7d': 216e5, '30d': 864e5 };
const RANGE_TEXT = { '1h': '1 giờ qua', '6h': '6 giờ qua', '24h': '24 giờ qua', '7d': '7 ngày qua', '30d': '30 ngày qua' };

const METRIC = {
  b: { label: 'Dung lượng', of: r => r.b, show: bytes },
  n: { label: 'Số kết nối', of: r => r.n, show: int },
  h: { label: 'Số máy', of: r => r.h, show: int }
};

function TopSites({ range, host, sites }) {
  const { data: d, error, loading, reload } = useApi('top-sites?range=' + range, 60000);
  const [m, setM] = useState('b');
  const M = METRIC[m];
  const rows = d?.by[m] || [];
  const mx = Math.max(1, ...rows.map(M.of));
  return (
    <Card
      className="stack-gap"
      title="Trang web được truy cập nhiều nhất"
      sub={d && (d.sites
        ? `Gộp theo tên miền chính, tính từ ${dt(d.from).slice(0, -3)}. Nhận ra tên trang web của ${pct(d.known, d.total)} dung lượng Internet (${bytes(d.known)} / ${bytes(d.total)}).`
        : 'Cần bật Web Filter hoặc DNS Filter trên FortiGate, xem mục 6 trong README')}
      extra={
        <>
          <Segmented size="small" value={m} onChange={setM} options={Object.entries(METRIC).map(([value, x]) => ({ value, label: x.label }))} aria-label="Xếp hạng theo" />
          <Button size="small" onClick={() => sites()}>Xem tất cả</Button>
        </>
      }
    >
      <Err e={error} onRetry={reload} />
      <Table
        size="small"
        rowKey="k"
        loading={loading && !d}
        dataSource={rows}
        pagination={false}
        scroll={{ x: 860 }}
        locale={{ emptyText: 'Chưa có log tên miền trong khoảng thời gian này' }}
        columns={[
          { title: '#', width: 44, render: (_, r, i) => <span className={`bar-rank${i < 3 ? ' top' : ''}`}>{i + 1}</span> },
          {
            title: 'Trang web', dataIndex: 'k', render: (k, r) => (
              <div><a style={{ fontWeight: 600 }} onClick={() => sites({ q: k })}>{k}</a>{r.owner && <div className="mut" style={{ fontSize: 12 }}>{r.owner}</div>}</div>
            )
          },
          {
            title: M.label, width: 230, render: (_, r) => (
              <div>
                <span className="num" style={{ fontWeight: 600 }}>{M.show(M.of(r))}</span>
                <div aria-hidden="true" style={{ height: 6, borderRadius: 3, background: 'var(--in)', width: `${Math.max(1, M.of(r) / mx * 100)}%` }} />
              </div>
            )
          },
          { title: '% dung lượng', width: 115, align: 'right', render: (_, r) => <span className="num" title="Phần trong tổng dung lượng Internet">{pct(r.b, d.total)}</span> },
          ...Object.entries(METRIC).filter(([k]) => k !== m).map(([k, x]) => ({ title: x.label, key: k, width: 105, align: 'right', render: (_, r) => <span className="num">{x.show(x.of(r))}</span> })),
          { title: 'Máy dùng nhiều nhất', width: 200, render: (_, r) => r.top && <div><a onClick={() => host(r.top.ip)}>{r.top.name || r.top.ip}</a><div className="mut" style={{ fontSize: 12 }}>{bytes(r.top.b)}</div></div> }
        ]}
      />
    </Card>
  );
}

export default function Overview({ range, meta, go, host, flows, sites, dark }) {
  const { data: s, error, loading, refreshing, updatedAt, reload } = useApi('summary?range=' + range, 10000);
  const sn = useApi('snmp?minutes=30', 30000);
  const [live, setLive] = useState({});

  useStream(m => m.type === 'snmp' && setLive(p => ({ ...p, [m.iface]: m })));

  const wans = useMemo(() => meta.ifaces.filter(i => i.role === 'wan').map(i => i.label), [meta]);
  const opt = useMemo(
    () => s && inOut(s.series, { type: 'bar', range, clickable: true }),
    [s, range, dark]
  );

  const wanStats = useMemo(() => {
    return Object.fromEntries(wans.map(w => {
      const rows = (sn.data || []).filter(r => r.iface === w);
      const peakIn = rows.reduce((m, r) => Math.max(m, r.i || 0), 0);
      const peakOut = rows.reduce((m, r) => Math.max(m, r.o || 0), 0);
      return [w, {
        opt: inOut(rows, { unit: 'bps' }),
        peakIn,
        peakOut,
        lastRow: rows.at(-1)
      }];
    }));
  }, [wans, sn.data, dark]);

  const handleBarClick = p => {
    const row = s?.series?.[p.dataIndex];
    if (!row?.t) return;
    const step = STEP_MS[range] || 36e5;
    flows({ from: row.t, to: row.t + step });
  };

  const lastWan = w => {
    if (live[w]) return live[w];
    const r = wanStats[w]?.lastRow;
    return r ? { in_bps: r.i, out_bps: r.o } : null;
  };

  const extTotal = (s?.total?.i || 0) + (s?.total?.o || 0);

  return (
    <>
      <PageHead
        title="Tổng quan lưu lượng"
        desc={`Toàn cảnh mạng ${meta.hospital} trong ${RANGE_TEXT[range] || range}`}
        updatedAt={updatedAt}
        refreshing={refreshing}
        onRefresh={() => { reload(); sn.reload(); }}
      />
      <Err e={error} onRetry={reload} />

      {loading && !s ? (
        <PageSkeleton cards={5 + wans.length} />
      ) : s && (
        <>
          <div className="grid grid-kpi">
            {wans.map(w => {
              const cur = lastWan(w);
              return (
                <StatCard
                  key={w}
                  tone="brand"
                  label={`${w} trực tiếp`}
                  icon={<CloudServerOutlined />}
                  iconTone="in"
                  meta={<span>Đo qua SNMP · 5 giây/lần</span>}
                >
                  {cur ? (
                    <div className="stat-wan-rows">
                      <div className="stat-wan-row">
                        <span><ArrowDownOutlined style={{ color: 'var(--in)' }} /> Tải xuống</span>
                        <span style={{ color: 'var(--in)' }}>{bps(cur.in_bps)}</span>
                      </div>
                      <div className="stat-wan-row">
                        <span><ArrowUpOutlined style={{ color: 'var(--out)' }} /> Tải lên</span>
                        <span style={{ color: 'var(--out)' }}>{bps(cur.out_bps)}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="stat-value mut">–</div>
                  )}
                </StatCard>
              );
            })}

            <StatCard
              tone="in"
              label="Dữ liệu vào bệnh viện"
              value={bytes(s.total.i)}
              icon={<ArrowDownOutlined />}
              meta={
                <>
                  <span>Từ Internet</span>
                  <strong>{pct(s.total.i, extTotal)} tổng ngoài</strong>
                </>
              }
            />

            <StatCard
              tone="out"
              label="Dữ liệu ra khỏi bệnh viện"
              value={bytes(s.total.o)}
              icon={<ArrowUpOutlined />}
              meta={
                <>
                  <span>Tới Internet</span>
                  <strong>{pct(s.total.o, extTotal)} tổng ngoài</strong>
                </>
              }
            />

            <StatCard
              tone="int"
              label="Lưu lượng giữa các VLAN"
              value={bytes(s.total.l)}
              icon={<SwapOutlined />}
              meta={<span>Đi qua tường lửa FortiGate</span>}
            />

            <StatCard
              label="Tổng số kết nối"
              value={int(s.total.n)}
              icon={<ApiOutlined />}
              onClick={() => flows({})}
              meta={
                <>
                  <span style={{ color: s.total.d ? 'var(--crit)' : undefined }}>
                    <StopOutlined /> {int(s.total.d)} bị chặn ({pct(s.total.d, s.total.n)})
                  </span>
                  <RightOutlined style={{ fontSize: 10 }} />
                </>
              }
            />

            <StatCard
              tone={s.openAlerts ? 'crit' : 'good'}
              hot={Boolean(s.openAlerts)}
              label="Cảnh báo chưa xử lý"
              value={int(s.openAlerts)}
              icon={s.openAlerts ? <WarningFilled /> : <CheckCircleFilled />}
              onClick={() => go('canh-bao')}
              meta={
                <>
                  <span>{s.openAlerts ? 'Cần kiểm tra ngay' : 'Hệ thống ổn định'}</span>
                  <RightOutlined style={{ fontSize: 10 }} />
                </>
              }
            />
          </div>

          {!!wans.length && (
            <div className="grid grid-c2 stack-gap">
              {wans.map(w => (
                <Card
                  key={w}
                  title={`Băng thông ${w}`}
                  sub="30 phút gần nhất, đo trực tiếp bằng SNMP"
                  extra={
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <Tag color="blue" style={{ margin: 0 }}>Đỉnh vào: {bps(wanStats[w].peakIn)}</Tag>
                      <Tag color="volcano" style={{ margin: 0 }}>Đỉnh ra: {bps(wanStats[w].peakOut)}</Tag>
                    </div>
                  }
                >
                  <Chart height={195} option={wanStats[w].opt} label={`Băng thông ${w}`} />
                </Card>
              ))}
            </div>
          )}

          <Card
            className="stack-gap"
            title="Dung lượng vào và ra theo thời gian"
            sub="Tính từ log FortiGate (không gồm lưu lượng nội bộ). Bấm vào một cột để mở nhật ký khung giờ đó."
          >
            <Chart
              height={250}
              option={opt}
              onClick={handleBarClick}
              label="Dung lượng vào ra theo thời gian"
            />
          </Card>

          <TopSites range={range} host={host} sites={sites} />

          <div className="grid grid-c3 stack-gap">
            <Card
              title="Máy dùng nhiều nhất"
              sub="Bấm vào máy để xem hồ sơ & lưu lượng"
              extra={<BarLegend />}
            >
              <Bars
                rows={s.hosts}
                name={r => r.name || r.k}
                sub={r => [r.name ? r.k : '', r.dept].filter(Boolean).join(' · ')}
                onClick={r => host(r.k)}
              />
            </Card>

            <Card
              title="Ứng dụng hàng đầu"
              sub="Theo nhận diện của FortiGate · Bấm để lọc nhật ký"
              extra={<BarLegend />}
            >
              <Bars
                rows={s.apps}
                onClick={r => flows({ app: r.k })}
              />
            </Card>

            <Card
              title="Quốc gia kết nối"
              sub="Theo vị trí địa chỉ IP bên ngoài"
              extra={<BarLegend />}
            >
              <Bars rows={s.peers} />
            </Card>
          </div>
        </>
      )}
    </>
  );
}
