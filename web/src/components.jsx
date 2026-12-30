import React, { useState } from 'react';
import { Alert as Note, Button, Empty, Skeleton, Tooltip } from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CheckOutlined,
  CopyOutlined,
  ReloadOutlined,
  RightOutlined,
  SwapOutlined
} from '@ant-design/icons';
import { bytes, DIR, timeShort } from './util.js';

export function PageHead({ title, desc, updatedAt, refreshing, onRefresh, extra }) {
  return (
    <div className="page-head">
      <div className="page-title-group">
        <h1 id="main-content" tabIndex={-1} className="page-title">{title}</h1>
        {desc && <p className="page-desc">{desc}</p>}
      </div>
      <div className="page-controls">
        {extra}
        {onRefresh && (
          <Tooltip title={updatedAt ? `Cập nhật lúc ${timeShort(updatedAt)}` : 'Làm mới dữ liệu'}>
            <Button
              size="small"
              icon={<ReloadOutlined spin={refreshing} />}
              onClick={onRefresh}
              aria-label="Làm mới dữ liệu"
            >
              {updatedAt ? timeShort(updatedAt) : 'Làm mới'}
            </Button>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

export function Card({ title, sub, extra, children, className = '', style, headingLevel = 2 }) {
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <section className={`card ${className}`.trim()} style={style}>
      {(title || extra) && (
        <div className="card-head">
          <div>
            {title && <Heading>{title}</Heading>}
            {sub && <div className="card-sub">{sub}</div>}
          </div>
          {extra && <div className="card-extra">{extra}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({ label, value, meta, icon, tone, iconTone, onClick, hot, children }) {
  const Tag = onClick ? 'button' : 'div';
  const cls = [
    'stat-card',
    tone && `tone-${tone}`,
    onClick && 'interactive',
    hot && 'alert-hot'
  ].filter(Boolean).join(' ');

  return (
    <Tag className={cls} {...(onClick ? { type: 'button', onClick } : {})}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {icon && <span className={`stat-icon ${iconTone || tone || ''}`} aria-hidden="true">{icon}</span>}
      </div>
      {children || <div className="stat-value">{value}</div>}
      {meta && <div className="stat-meta">{meta}</div>}
    </Tag>
  );
}

export function Err({ e, onRetry }) {
  if (!e) return null;
  return (
    <Note
      type="error"
      showIcon
      title="Không tải được dữ liệu"
      description={e}
      style={{ marginBottom: 12 }}
      action={onRetry && <Button size="small" onClick={onRetry}>Thử lại</Button>}
    />
  );
}

export function DirBadge({ d }) {
  return (
    <span className={`dir-pill ${d}`}>
      {d === 'in' ? <ArrowDownOutlined /> : d === 'out' ? <ArrowUpOutlined /> : <SwapOutlined />}
      {DIR[d] || d}
    </span>
  );
}

export function BarLegend() {
  return (
    <span className="bar-legend" aria-label="Chú thích màu">
      <span><span className="legend-dot" style={{ background: 'var(--in)' }} />Vào</span>
      <span><span className="legend-dot" style={{ background: 'var(--out)' }} />Ra</span>
    </span>
  );
}

export function Bars({ rows, name, sub, onClick, emptyText = 'Chưa có dữ liệu' }) {
  if (!rows?.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} style={{ marginBlock: 20 }} />;
  }
  const mx = Math.max(1, ...rows.map(r => (r.i || 0) + (r.o || 0)));
  return (
    <div className="bar-list">
      {rows.map((r, idx) => {
        const total = (r.i || 0) + (r.o || 0);
        const Tag = onClick ? 'button' : 'div';
        return (
          <Tag
            key={r.k}
            className="bar-row"
            {...(onClick ? { type: 'button', onClick: () => onClick(r) } : {})}
            title={`Vào ${bytes(r.i)} · Ra ${bytes(r.o)}`}
          >
            <span className={`bar-rank${idx < 3 ? ' top' : ''}`}>{idx + 1}</span>
            <span className="bar-name">
              {name ? name(r) : r.k}
              {sub && sub(r) ? <span className="bar-name-sub">{sub(r)}</span> : null}
            </span>
            <span className="bar-val">
              <span>{bytes(total)}</span>
              {onClick && <RightOutlined style={{ fontSize: 10, color: 'var(--mut)' }} aria-hidden="true" />}
            </span>
            <span className="bar-track" aria-hidden="true">
              {r.i > 0 && <span className="bar-seg" style={{ width: `${(r.i / mx) * 100}%`, background: 'var(--in)' }} />}
              {r.o > 0 && <span className="bar-seg" style={{ width: `${(r.o / mx) * 100}%`, background: 'var(--out)' }} />}
            </span>
          </Tag>
        );
      })}
    </div>
  );
}

export function CopyIp({ ip, subtle = false }) {
  const [copied, setCopied] = useState(false);
  const copy = async e => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(ip);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable */ }
  };
  return (
    <Tooltip title={copied ? 'Đã sao chép' : 'Sao chép IP'}>
      <Button
        type="text"
        size="small"
        onClick={copy}
        icon={copied ? <CheckOutlined style={{ color: 'var(--good)' }} /> : <CopyOutlined />}
        aria-label={`Sao chép địa chỉ ${ip}`}
        style={{ paddingInline: 4, height: 22, color: subtle ? 'var(--mut)' : undefined }}
      />
    </Tooltip>
  );
}

export function PageSkeleton({ cards = 5 }) {
  return (
    <>
      <div className="grid grid-kpi">
        {Array.from({ length: cards }, (_, i) => (
          <div key={i} className="card">
            <Skeleton active title={{ width: '55%' }} paragraph={{ rows: 1, width: '80%' }} />
          </div>
        ))}
      </div>
      <div className="card stack-gap">
        <Skeleton active paragraph={{ rows: 5 }} />
      </div>
    </>
  );
}
