import React, { useMemo, useState } from 'react';
import { Button, Space, Table, Tag } from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DesktopOutlined,
  FileTextOutlined,
  GlobalOutlined,
  SafetyCertificateOutlined,
  ShareAltOutlined,
  StopOutlined,
  WarningFilled
} from '@ant-design/icons';
import { Background, Controls, Handle, Position, ReactFlow } from '@xyflow/react';
import { bytes, int, useApi } from '../util.js';
import { css } from '../charts.jsx';
import { Card, Err, PageHead, PageSkeleton } from '../components.jsx';

const DEV_ICONS = {
  net: <GlobalOutlined />,
  mt: <ShareAltOutlined />,
  fg: <SafetyCertificateOutlined />
};

const DevNode = ({ data }) => (
  <div className={`topo-node dev${data.bad ? ' bad' : ''}`}>
    <Handle type="target" position={Position.Left} />
    <div className="dev-icon" aria-hidden="true">{DEV_ICONS[data.kind]}</div>
    <div><b>{data.t}</b></div>
    <div className="mut">{data.s}</div>
    {data.x && (
      <div className="bad-t" style={{ marginTop: 4 }}>
        <StopOutlined /> {data.x}
      </div>
    )}
    <Handle type="source" position={Position.Right} />
  </div>
);

const VlanNode = ({ data: v }) => (
  <div
    className={`topo-node${v.al ? ' bad' : ''}${v.selected ? ' selected' : ''}`}
    style={{ cursor: 'pointer' }}
  >
    <Handle type="target" position={Position.Left} />
    <div className="r">
      <b>{v.vlan}</b>
      {v.al ? (
        <span className="bad-t"><WarningFilled /> {v.al} cảnh báo</span>
      ) : (
        <span className="mut"><DesktopOutlined /> {v.h} máy</span>
      )}
    </div>
    <div className="r">
      <span><ArrowDownOutlined style={{ color: 'var(--in)' }} /> {bytes(v.i)}</span>
      <span><ArrowUpOutlined style={{ color: 'var(--out)' }} /> {bytes(v.o)}</span>
    </div>
    <div className="r mut">
      <span>Nội bộ: {bytes(v.l)}</span>
      <span><StopOutlined /> {int(v.d)}</span>
    </div>
  </div>
);

const nodeTypes = { dev: DevNode, vlan: VlanNode };

const wanTxt = m => m.ifaces.filter(i => i.role === 'wan').map(i => i.label).join(' + ') || 'WAN';

export default function Topology({ range, meta, flows, go, dark }) {
  const { data, error, loading, refreshing, updatedAt, reload } = useApi('topology?range=' + range, 15000);
  const [sel, setSel] = useState(null);

  const g = useMemo(() => {
    if (!data) return null;
    const m = new Map(meta.vlans.map(v => [v, { vlan: v, i: 0, o: 0, l: 0, d: 0, h: 0 }]));
    data.vlans.forEach(v => m.set(v.vlan, v));
    const vs = [...m.values()].map(v => ({
      ...v,
      al: data.alerts.filter(a => a.vlan === v.vlan).reduce((s, a) => s + a.c, 0),
      selected: v.vlan === sel
    }));
    const mx = Math.max(1, ...vs.map(v => v.i + v.o));
    const H = 104;
    const mid = Math.max(0, ((vs.length - 1) * H) / 2);

    const nodes = [
      ['net', 'Internet', wanTxt(meta), 0],
      ['mt', 'MikroTik', 'Biên mạng', 260],
      ['fg', 'FortiGate 60F', 'Tường lửa', 520]
    ].map(([id, t, s, x]) => ({
      id,
      type: 'dev',
      position: { x, y: mid },
      data: {
        kind: id,
        t,
        s,
        x: id === 'fg' && data.blockedIn ? `${int(data.blockedIn)} chặn từ ngoài` : null
      }
    }));

    vs.forEach((v, k) => {
      nodes.push({ id: 'v' + k, type: 'vlan', position: { x: 1020, y: k * H }, data: v });
    });

    const mkEdge = (id, s, t, v, bad, highlight) => ({
      id,
      source: s,
      target: t,
      animated: Boolean(v > 0 && (bad || highlight)),
      style: {
        strokeWidth: 1.8 + 11 * Math.sqrt(Math.min(1, v / mx)),
        stroke: css(bad ? '--crit' : highlight ? '--brand' : '--int'),
        opacity: v ? (sel && !highlight && !bad && s === 'fg' ? 0.25 : 0.78) : 0.28
      }
    });

    const edges = [
      mkEdge('a', 'net', 'mt', mx, false, true),
      mkEdge('b', 'mt', 'fg', mx, false, true),
      ...vs.map((v, k) => mkEdge('e' + k, 'fg', 'v' + k, v.i + v.o, Boolean(v.al), v.vlan === sel))
    ];

    return { nodes, edges, n: vs.length, selectedVlan: vs.find(v => v.vlan === sel) };
  }, [data, meta, sel, dark]);

  const pairs = useMemo(
    () => (data?.internal || []).filter(p => !sel || p.a === sel || p.b === sel),
    [data, sel]
  );
  const maxPair = useMemo(() => Math.max(1, ...pairs.map(p => p.l || 0)), [pairs]);

  return (
    <>
      <PageHead
        title="Sơ đồ mạng"
        desc="Lưu lượng ra/vào Internet qua FortiGate và trao đổi giữa các VLAN"
        updatedAt={updatedAt}
        refreshing={refreshing}
        onRefresh={reload}
      />
      <Err e={error} onRetry={reload} />

      {loading && !data ? (
        <PageSkeleton cards={3} />
      ) : g && (
        <>
          <Card
            title="Sơ đồ lưu lượng theo VLAN"
            sub="Bấm vào một VLAN để tô sáng và lọc bảng trao đổi nội bộ bên dưới."
            extra={
              <div className="topo-legend">
                <span className="topo-legend-item">
                  <span className="legend-dot" style={{ background: 'var(--int)' }} />Độ dày = dung lượng
                </span>
                <span className="topo-legend-item">
                  <span className="legend-dot" style={{ background: 'var(--crit)' }} />Có cảnh báo
                </span>
                <span className="topo-legend-item">
                  <span className="legend-dot" style={{ background: 'var(--brand)' }} />Đang chọn
                </span>
              </div>
            }
          >
            {sel && g.selectedVlan && (
              <div className="filter-row" style={{ marginBottom: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--card-subtle)', border: '1px solid var(--line)' }}>
                <Tag color="blue" style={{ margin: 0, fontWeight: 600 }}>Đang chọn: {sel}</Tag>
                <span className="mut" style={{ fontSize: 12 }}>
                  Vào {bytes(g.selectedVlan.i)} · Ra {bytes(g.selectedVlan.o)} · Nội bộ {bytes(g.selectedVlan.l)} · {g.selectedVlan.h} máy
                </span>
                <Space size={6} style={{ marginInlineStart: 'auto' }}>
                  <Button size="small" type="primary" icon={<FileTextOutlined />} onClick={() => flows({ vlan: sel })}>
                    Nhật ký VLAN
                  </Button>
                  <Button size="small" onClick={() => setSel(null)}>Bỏ chọn</Button>
                </Space>
              </div>
            )}

            <div className="topo-wrap" style={{ height: Math.max(440, Math.min(880, g.n * 82)) }}>
              <ReactFlow
                key={g.n}
                nodes={g.nodes}
                edges={g.edges}
                nodeTypes={nodeTypes}
                nodeOrigin={[0, 0.5]}
                fitView
                fitViewOptions={{ padding: 0.06 }}
                minZoom={0.3}
                nodesDraggable={false}
                nodesConnectable={false}
                zoomOnScroll={false}
                preventScrolling={false}
                colorMode={dark ? 'dark' : 'light'}
                onNodeClick={(_, n) => n.type === 'vlan' && setSel(n.data.vlan === sel ? null : n.data.vlan)}
                style={{ background: 'transparent' }}
              >
                <Background gap={20} size={1} color={dark ? '#233044' : '#cbd5e1'} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
          </Card>

          <Card
            className="stack-gap"
            title={sel ? `Trao đổi nội bộ của ${sel}` : 'Trao đổi giữa các VLAN'}
            sub="Lưu lượng giữa các máy trong cùng một VLAN không đi qua FortiGate nên không có trong bảng này."
            extra={
              sel && (
                <Space size={6}>
                  <Button size="small" onClick={() => flows({ vlan: sel, dir: 'internal' })}>Xem nhật ký nội bộ</Button>
                  <Button size="small" onClick={() => setSel(null)}>Hiện tất cả VLAN</Button>
                </Space>
              )
            }
          >
            <Table
              size="small"
              rowKey={r => r.a + '|' + r.b}
              dataSource={pairs}
              locale={{ emptyText: 'Không có lưu lượng liên VLAN trong khoảng thời gian này' }}
              pagination={{ pageSize: 10, hideOnSinglePage: true, showSizeChanger: false }}
              columns={[
                { title: 'VLAN khởi tạo', dataIndex: 'a', render: v => <Tag style={{ margin: 0 }}>{v}</Tag> },
                { title: 'VLAN đích', dataIndex: 'b', render: v => <Tag style={{ margin: 0 }}>{v}</Tag> },
                {
                  title: 'Dung lượng',
                  dataIndex: 'l',
                  width: 220,
                  sorter: (a, b) => a.l - b.l,
                  defaultSortOrder: 'descend',
                  render: v => (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div className="bar-track" style={{ flex: 1 }}>
                        <span className="bar-seg" style={{ width: `${(v / maxPair) * 100}%`, background: 'var(--brand)' }} />
                      </div>
                      <span className="num" style={{ minWidth: 74, textAlign: 'right', fontWeight: 600 }}>{bytes(v)}</span>
                    </div>
                  )
                },
                { title: 'Kết nối', dataIndex: 'n', align: 'right', render: int, sorter: (a, b) => a.n - b.n },
                {
                  title: 'Bị chặn',
                  dataIndex: 'd',
                  align: 'right',
                  sorter: (a, b) => a.d - b.d,
                  render: d => d ? <Tag color="error" style={{ margin: 0 }}>{int(d)}</Tag> : <span className="mut">0</span>
                },
                {
                  title: '',
                  width: 95,
                  align: 'right',
                  render: (_, r) => (
                    <Button size="small" type="link" onClick={() => flows({ vlan: r.a, dir: 'internal' })}>
                      Nhật ký
                    </Button>
                  )
                }
              ]}
            />
          </Card>
        </>
      )}
    </>
  );
}
