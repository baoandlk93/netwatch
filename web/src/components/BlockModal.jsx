import React, { useEffect, useState } from 'react';
import { Alert as Note, App as AntApp, Input, Modal, Table, Tag } from 'antd';
import { api, int } from '../util.js';

// Hộp thoại thêm mục chặn, mở được từ mọi trang. text: nội dung điền sẵn, null = đóng
export default function BlockModal({ text, close, onDone }) {
  const { message } = AntApp.useApp();
  const [v, setV] = useState('');
  const [note, setNote] = useState('');
  const [chk, setChk] = useState(null);
  const [busy, setBusy] = useState(false);
  const open = text !== null;

  useEffect(() => { if (open) { setV(text); setNote(''); setChk(null); } }, [text]);

  // Kiểm tra trước để thấy máy nào sẽ bị ảnh hưởng
  useEffect(() => {
    if (!open) return;
    setChk(null);
    if (!v.trim()) return;
    let live = true;
    const t = setTimeout(() => {
      api('blocks/check', { method: 'POST', body: JSON.stringify({ text: v }) })
        .then(r => live && setChk(r), e => live && message.error(e.message));
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [v, open]);

  const good = (chk || []).filter(r => !r.error);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api('blocks', { method: 'POST', body: JSON.stringify({ text: v, note }) });
      if (r.bad.length) message.warning(`Đã thêm ${r.n} mục, bỏ qua ${r.bad.length} dòng không hợp lệ`);
      else if (r.n) message.success(`Đã thêm ${r.n} mục vào danh sách chặn`);
      else message.info('Các mục này đã có trong danh sách');
      onDone();
      close();
    } catch (e) {
      message.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={close}
      onOk={save}
      width={680}
      title="Chặn IP, dải IP hoặc trang web"
      okText="Chặn"
      okButtonProps={{ danger: true, disabled: !good.length, loading: busy }}
      cancelText="Hủy"
    >
      <label htmlFor="block-text">Mỗi dòng một mục</label>
      <Input.TextArea
        id="block-text"
        className="mono"
        value={v}
        onChange={e => setV(e.target.value)}
        autoSize={{ minRows: 3, maxRows: 10 }}
        placeholder={'203.0.113.10\n203.0.113.0/24\n203.0.113.10-203.0.113.50\nfacebook.com'}
      />
      <p className="mut" style={{ fontSize: 12.5, margin: '6px 0 12px' }}>
        Chặn một trang web là chặn cả các tên miền con. Không chặn được riêng một đường dẫn trong trang.
      </p>
      <label htmlFor="block-note">Lý do (không bắt buộc)</label>
      <Input id="block-note" value={note} maxLength={200} onChange={e => setNote(e.target.value)} />

      {chk?.length > 0 && (
        <Table
          size="small"
          style={{ marginTop: 14 }}
          rowKey="raw"
          dataSource={chk}
          pagination={{ pageSize: 6, hideOnSinglePage: true, showSizeChanger: false }}
          columns={[
            { title: 'Sẽ chặn', render: (_, r) => <span className="mono">{r.value || r.raw}</span> },
            {
              title: 'Ảnh hưởng (24 giờ qua)',
              render: (_, r) => r.error ? <Tag color="error">{r.error}</Tag>
                : r.exists ? <Tag>Đã có trong danh sách</Tag>
                : r.hosts ? <span title={r.sample.join(', ')}>{int(r.hosts)} máy, {int(r.a)} kết nối</span>
                : <span className="mut">Không thấy máy nào dùng</span>
            }
          ]}
        />
      )}
      {good.some(r => r.hosts > 0) && (
        <Note type="warning" showIcon style={{ marginTop: 12 }} title="Có máy đang dùng địa chỉ này. Hãy chắc chắn đây không phải dịch vụ bệnh viện cần." />
      )}
    </Modal>
  );
}
