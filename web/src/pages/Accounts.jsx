import React, { useState } from 'react';
import { App as AntApp, Button, Form, Input, Modal, Popconfirm, Select, Space, Switch, Table } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { api, dt, relTime, useApi } from '../util.js';
import { Card, Err, PageHead } from '../components.jsx';

const ROLES = [{ value: 'viewer', label: 'Chỉ xem' }, { value: 'admin', label: 'Quản trị' }];

export default function Accounts({ me }) {
  const { message } = AntApp.useApp();
  const users = useApi('users', 30000);
  const audit = useApi('audit', 30000);
  const [edit, setEdit] = useState(null); // {} = tạo mới, có id = đặt lại mật khẩu
  const [form] = Form.useForm();

  const run = async (p, ok) => {
    try { await p; message.success(ok); users.reload(); audit.reload(); return true; } catch (e) { message.error(e.message); return false; }
  };
  const put = (id, b, ok) => run(api('users/' + id, { method: 'PUT', body: JSON.stringify(b) }), ok);
  const save = async v => {
    const ok = edit.id
      ? await put(edit.id, { password: v.password }, 'Đã đặt lại mật khẩu')
      : await run(api('users', { method: 'POST', body: JSON.stringify(v) }), 'Đã tạo tài khoản');
    if (ok) setEdit(null);
  };

  return (
    <>
      <PageHead
        title="Tài khoản"
        desc="Quản trị được chặn, sửa và quản lý tài khoản. Chỉ xem thì thấy mọi trang, gồm cả lịch sử truy cập web của các máy, nhưng không sửa được."
        updatedAt={users.updatedAt}
        refreshing={users.refreshing}
        onRefresh={() => { users.reload(); audit.reload(); }}
        extra={<Button type="primary" icon={<PlusOutlined />} onClick={() => setEdit({})}>Tạo tài khoản</Button>}
      />
      <Err e={users.error || audit.error} onRetry={users.reload} />
      <Card title="Danh sách tài khoản">
        <Table
          size="small" rowKey="id" loading={users.loading} dataSource={users.data} scroll={{ x: 820 }}
          pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{ emptyText: 'Chưa có tài khoản' }}
          columns={[
            { title: 'Bật', width: 64, render: (_, r) => <Switch size="small" checked={!!r.enabled} disabled={r.id === me.id} aria-label={`Bật tài khoản ${r.name}`} onChange={v => put(r.id, { enabled: v }, v ? 'Đã mở khóa' : 'Đã khóa tài khoản')} /> },
            { title: 'Tên đăng nhập', dataIndex: 'name', render: (n, r) => <b>{n}{r.id === me.id && <span className="mut"> (bạn)</span>}</b> },
            { title: 'Họ tên, khoa/phòng', dataIndex: 'full', render: v => v || <span className="mut">–</span> },
            { title: 'Quyền', width: 150, render: (_, r) => <Select size="small" style={{ width: 120 }} value={r.role} options={ROLES} disabled={r.id === me.id} aria-label={`Quyền của ${r.name}`} onChange={v => put(r.id, { role: v }, 'Đã đổi quyền')} /> },
            { title: 'Hoạt động gần nhất', width: 160, render: (_, r) => r.seen ? relTime(r.seen) : <span className="mut">–</span> },
            { title: 'Thao tác', width: 190, align: 'right', render: (_, r) => r.id !== me.id && (
              <Space size={6}>
                <Button size="small" onClick={() => setEdit(r)}>Đặt lại mật khẩu</Button>
                <Popconfirm title={`Xóa tài khoản ${r.name}?`} okText="Xóa" cancelText="Hủy" onConfirm={() => run(api('users/' + r.id, { method: 'DELETE' }), 'Đã xóa tài khoản')}>
                  <Button size="small" icon={<DeleteOutlined />} aria-label={`Xóa ${r.name}`} />
                </Popconfirm>
              </Space>
            ) }
          ]}
        />
      </Card>
      <Card className="stack-gap" title="Nhật ký thao tác" sub="Đăng nhập, chặn, bỏ chặn và các thay đổi khác">
        <Table
          size="small" rowKey="id" loading={audit.loading} dataSource={audit.data} scroll={{ x: 700 }}
          pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{ emptyText: 'Chưa có thao tác nào' }}
          columns={[
            { title: 'Thời gian', dataIndex: 'ts', width: 150, render: t => <span className="mono">{dt(t)}</span> },
            { title: 'Tài khoản', dataIndex: 'user', width: 160 },
            { title: 'Từ máy', dataIndex: 'ip', width: 150, render: v => <span className="mono">{v}</span> },
            { title: 'Thao tác', dataIndex: 'action' }
          ]}
        />
      </Card>
      <Modal
        open={Boolean(edit)} title={edit?.id ? `Đặt lại mật khẩu cho ${edit.name}` : 'Tạo tài khoản'}
        okText={edit?.id ? 'Đặt lại' : 'Tạo'} cancelText="Hủy" onCancel={() => setEdit(null)} onOk={form.submit} afterClose={() => form.resetFields()} forceRender
      >
        <Form form={form} layout="vertical" requiredMark={false} initialValues={{ role: 'viewer' }} onFinish={save}>
          {!edit?.id && (
            <>
              <Form.Item name="name" label="Tên đăng nhập" extra="Chữ không dấu, số và . _ -" rules={[{ required: true, message: 'Nhập tên đăng nhập' }]}><Input autoComplete="off" /></Form.Item>
              <Form.Item name="full" label="Họ tên, khoa/phòng"><Input maxLength={100} /></Form.Item>
              <Form.Item name="role" label="Quyền"><Select options={ROLES} /></Form.Item>
            </>
          )}
          <Form.Item name="password" label="Mật khẩu" extra="Từ 10 ký tự" rules={[{ required: true, message: 'Nhập mật khẩu' }]}><Input.Password autoComplete="new-password" /></Form.Item>
        </Form>
      </Modal>
    </>
  );
}
