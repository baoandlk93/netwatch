import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App as AntApp, Button, ConfigProvider, Dropdown, Segmented, Tooltip, theme } from 'antd';
import vi from 'antd/locale/vi_VN';
import dayjs from 'dayjs';
import 'dayjs/locale/vi';
import {
  ApartmentOutlined,
  BellOutlined,
  DashboardOutlined,
  DesktopOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  GlobalOutlined,
  MoonOutlined,
  NodeIndexOutlined,
  SettingOutlined,
  StopOutlined,
  SunOutlined,
  TeamOutlined,
  UserOutlined
} from '@ant-design/icons';
import '@xyflow/react/dist/style.css';
import './style.css';
import { api, AuthCtx, useAdmin, RANGE_MS, useApi, useStream, useStreamStatus } from './util.js';
import { Err, PageSkeleton } from './components.jsx';
import Overview from './pages/Overview.jsx';
import Topology from './pages/Topology.jsx';
import Flow from './pages/Flow.jsx';
import Logs from './pages/Logs.jsx';
import Hosts from './pages/Hosts.jsx';
import Alerts from './pages/Alerts.jsx';
import System from './pages/System.jsx';
import Accounts from './pages/Accounts.jsx';
import Login, { PasswordModal } from './pages/Login.jsx';
import Sites from './pages/Sites.jsx';
import Blocks from './pages/Blocks.jsx';
import BlockModal from './components/BlockModal.jsx';
import HostDrawer from './components/HostDrawer.jsx';

dayjs.locale('vi');

const RANGES = [
  { value: '1h', label: '1h' },
  { value: '6h', label: '6h' },
  { value: '24h', label: '24h' },
  { value: '7d', label: '7 ngày' },
  { value: '30d', label: '30 ngày' }
];

const PAGES = [
  { key: 'tong-quan', label: 'Tổng quan', icon: <DashboardOutlined /> },
  { key: 'so-do', label: 'Sơ đồ mạng', icon: <ApartmentOutlined /> },
  { key: 'luong', label: 'Luồng dữ liệu', icon: <NodeIndexOutlined /> },
  { key: 'nhat-ky', label: 'Nhật ký kết nối', icon: <FileTextOutlined /> },
  { key: 'trang-web', label: 'Trang web', icon: <GlobalOutlined /> },
  { key: 'may', label: 'Máy trong mạng', icon: <DesktopOutlined /> },
  { key: 'chan', label: 'Chặn truy cập', icon: <StopOutlined /> },
  { key: 'canh-bao', label: 'Cảnh báo', icon: <BellOutlined /> },
  { key: 'he-thong', label: 'Hệ thống', icon: <SettingOutlined /> },
  { key: 'tai-khoan', label: 'Tài khoản', icon: <TeamOutlined />, admin: true }
];

const RANGE_PAGES = new Set(['tong-quan', 'so-do', 'luong', 'may', 'trang-web']);

function readStoredScheme() {
  try {
    const v = localStorage.getItem('color-scheme');
    if (v === 'light' || v === 'dark') return v;
    // Tương thích khóa cũ nw_dark
    const legacy = localStorage.getItem('nw_dark');
    if (legacy === '1') return 'dark';
    if (legacy === '0') return 'light';
  } catch { /* storage blocked */ }
  return null;
}

function getSystemDark() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

function applySchemeMeta(stored, resolvedDark) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', stored || 'light dark');
  document.documentElement.dataset.theme = resolvedDark ? 'dark' : 'light';
}

function Shell({ dark, toggleTheme, user }) {
  const admin = useAdmin();
  const pages = PAGES.filter(p => admin || !p.admin);
  const [pwOpen, setPwOpen] = useState(false);
  const logout = async () => { try { await api('logout', { method: 'POST' }); } finally { location.reload(); } };
  const { notification } = AntApp.useApp();
  const { data: meta, error, loading, reload: reloadMeta } = useApi('meta');
  const al = useApi('alerts', 20000);
  const streamOnline = useStreamStatus();

  const [page, setPage] = useState(() => location.hash.slice(1) || 'tong-quan');
  const [range, setRange] = useState('24h');
  const [ip, setIp] = useState(null);
  const [init, setInit] = useState({ k: 0 });
  const [siteInit, setSiteInit] = useState({ k: 0 });
  const [blockText, setBlockText] = useState(null);
  const [blockVersion, setBlockVersion] = useState(0);

  useEffect(() => {
    const onHash = () => setPage(location.hash.slice(1) || 'tong-quan');
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  useStream(m => {
    if (m.type === 'alert') {
      notification.warning({
        title: m.title,
        description: m.detail,
        placement: 'bottomRight',
        duration: 6
      });
      al.reload();
    }
  });

  const openAlertCount = al.data?.length || 0;
  const activePage = pages.find(p => p.key === page) || pages[0];

  useEffect(() => {
    const prefix = openAlertCount ? `(${openAlertCount}) ` : '';
    document.title = `${prefix}${activePage.label} | NetWatch`;
  }, [activePage.label, openAlertCount]);

  const go = p => {
    if (location.hash.slice(1) !== p) location.hash = p;
    else setPage(p);
  };

  const openFlows = v => {
    setIp(null);
    // Mở nhật ký đúng khoảng thời gian đang xem, để số liệu khớp với thống kê vừa bấm
    setInit(p => ({ v: { from: Date.now() - RANGE_MS[range], ...v }, k: p.k + 1 }));
    go('nhat-ky');
  };

  // v: { ip } xem các trang web của một máy, { q } tìm một trang web
  const openSites = v => {
    setIp(null);
    setSiteInit(p => ({ v, k: p.k + 1 }));
    go('trang-web');
  };

  const shared = { range, meta, go, host: setIp, flows: openFlows, sites: openSites, block: setBlockText, blockVersion, dark };

  return (
    <>
      <a href="#main-content" className="skip-link visually-hidden">Bỏ qua đến nội dung chính</a>

      {meta?.demo && (
        <div className="demo-banner" role="status">
          <ExperimentOutlined aria-hidden="true" />
          <span>CHẾ ĐỘ XEM THỬ: Dữ liệu mô phỏng, không kết nối với FortiGate của bệnh viện</span>
        </div>
      )}

      <header className="topbar">
        <div className="topbar-inner">
          <a
            href="#tong-quan"
            className="brand"
            onClick={e => { e.preventDefault(); go('tong-quan'); }}
          >
            <span className="brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 13h4l3-7 4 12 3-5h6" />
              </svg>
            </span>
            <span className="brand-text">
              <span className="brand-name">NetWatch</span>
              <span className="brand-sub">{meta?.hospital || 'Giám sát mạng'}</span>
            </span>
          </a>

          <nav className="primary-nav" aria-label="Điều hướng chính">
            <ul className="nav-list">
              {pages.map(item => {
                const isCurrent = activePage.key === item.key;
                return (
                  <li key={item.key}>
                    <a
                      href={`#${item.key}`}
                      className="nav-link"
                      aria-current={isCurrent ? 'page' : undefined}
                      onClick={e => {
                        e.preventDefault();
                        if (item.key === 'nhat-ky') setInit(x => ({ k: x.k + 1 }));
                        if (item.key === 'trang-web') setSiteInit(x => ({ k: x.k + 1 }));
                        go(item.key);
                      }}
                    >
                      <span aria-hidden="true">{item.icon}</span>
                      <span>{item.label}</span>
                      {item.key === 'canh-bao' && openAlertCount > 0 && (
                        <span className="nav-badge" aria-label={`${openAlertCount} cảnh báo chưa xử lý`}>
                          {openAlertCount > 99 ? '99+' : openAlertCount}
                        </span>
                      )}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="topbar-actions">
            {RANGE_PAGES.has(activePage.key) && (
              <Segmented
                size="small"
                value={range}
                onChange={setRange}
                options={RANGES}
                aria-label="Khoảng thời gian thống kê"
              />
            )}

            <Tooltip title={streamOnline ? 'Đang nhận cập nhật trực tiếp từ máy chủ' : 'Đang kết nối lại luồng trực tiếp'}>
              <span className={`live-pill${streamOnline ? '' : ' offline'}`} role="status">
                <span className="live-dot" aria-hidden="true" />
                <span>{streamOnline ? 'Trực tiếp' : 'Ngoại tuyến'}</span>
              </span>
            </Tooltip>

            <Tooltip title={dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}>
              <Button
                size="small"
                icon={dark ? <SunOutlined /> : <MoonOutlined />}
                onClick={toggleTheme}
                aria-label={dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              />
            </Tooltip>

            {!meta?.demo && (
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    { key: 'who', disabled: true, label: `${user.full || user.name} (${admin ? 'quản trị' : 'chỉ xem'})` },
                    { key: 'pw', label: 'Đổi mật khẩu' },
                    { key: 'out', label: 'Đăng xuất' }
                  ],
                  onClick: ({ key }) => key === 'pw' ? setPwOpen(true) : key === 'out' && logout()
                }}
              >
                <Button size="small" icon={<UserOutlined />} aria-label={`Tài khoản ${user.name}`}>{user.name}</Button>
              </Dropdown>
            )}
          </div>
        </div>
      </header>

      <main className="page-main">
        {!meta ? (
          error ? <Err e={error} onRetry={reloadMeta} /> : loading ? <PageSkeleton cards={5} /> : null
        ) : activePage.key === 'so-do' ? (
          <Topology {...shared} />
        ) : activePage.key === 'luong' ? (
          <Flow {...shared} />
        ) : activePage.key === 'nhat-ky' ? (
          <Logs key={init.k} {...shared} init={init.v} />
        ) : activePage.key === 'trang-web' ? (
          <Sites key={'s' + siteInit.k} {...shared} init={siteInit.v} />
        ) : activePage.key === 'chan' ? (
          <Blocks {...shared} />
        ) : activePage.key === 'may' ? (
          <Hosts {...shared} />
        ) : activePage.key === 'canh-bao' ? (
          <Alerts {...shared} onChanged={al.reload} />
        ) : activePage.key === 'tai-khoan' ? (
          <Accounts me={user} />
        ) : activePage.key === 'he-thong' ? (
          <System {...shared} />
        ) : (
          <Overview {...shared} />
        )}
      </main>

      <PasswordModal open={pwOpen} close={() => setPwOpen(false)} />
      <BlockModal text={blockText} close={() => setBlockText(null)} onDone={() => setBlockVersion(v => v + 1)} />

      {meta && (
        <HostDrawer
          ip={ip}
          close={() => setIp(null)}
          onAlertChanged={al.reload}
          {...shared}
        />
      )}
    </>
  );
}

function Gate(props) {
  const { data, error, reload } = useApi('auth');
  if (!data) return error ? <main className="page-main"><Err e={error} onRetry={reload} /></main> : null;
  if (!data.user) return <Login info={data} />;
  return <AuthCtx.Provider value={data.user}><Shell {...props} user={data.user} /></AuthCtx.Provider>;
}

function Root() {
  const [stored, setStored] = useState(readStoredScheme);
  const [sysDark, setSysDark] = useState(getSystemDark);
  const dark = stored ? stored === 'dark' : sysDark;

  applySchemeMeta(stored, dark);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = e => setSysDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onStorage = e => {
      if (e.key === 'color-scheme' || e.key === null) setStored(readStoredScheme());
    };
    addEventListener('storage', onStorage);
    return () => removeEventListener('storage', onStorage);
  }, []);

  const toggleTheme = () => {
    const target = dark ? 'light' : 'dark';
    const currentSys = getSystemDark() ? 'dark' : 'light';
    const nextStored = target === currentSys ? null : target;
    setStored(nextStored);
    try {
      if (nextStored) localStorage.setItem('color-scheme', nextStored);
      else localStorage.removeItem('color-scheme');
      localStorage.removeItem('nw_dark');
    } catch { /* ignore */ }
  };

  return (
    <ConfigProvider
      locale={vi}
      theme={{
        algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          colorPrimary: dark ? '#4f94ff' : '#1d63d6',
          colorBgContainer: dark ? '#111827' : '#ffffff',
          colorBgElevated: dark ? '#172033' : '#ffffff',
          colorBorderSecondary: dark ? '#233044' : '#e2e8f0',
          borderRadius: 8,
          fontFamily: '"Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif'
        }
      }}
    >
      <AntApp>
        <Gate dark={dark} toggleTheme={toggleTheme} />
      </AntApp>
    </ConfigProvider>
  );
}

createRoot(document.getElementById('root')).render(<Root />);
