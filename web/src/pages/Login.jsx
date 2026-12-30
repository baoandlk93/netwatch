import React, { useState } from 'react';
import { Alert as Note, App as AntApp, Button, Form, Input, Modal } from 'antd';
import { api } from '../util.js';

const same = field => ({ getFieldValue }) => ({
  validator: (_, v) => !v || v === getFieldValue(field) ? Promise.resolve() : Promise.reject(new Error('Hai mật khẩu không giống nhau'))
});
const need = message => ({ required: true, message });

export default function Login({ info }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const setup = info.setup;

  const submit = async v => {
    setBusy(true);
    setErr('');
    try {
      await api(setup ? 'setup' : 'login', { method: 'POST', body: JSON.stringify({ name: v.name, password: v.password }) });
      location.reload();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16 }}>
      <section className="card" style={{ width: 'min(400px, 100%)', padding: 24 }}>
        <h1 className="page-title">{setup ? 'Tạo tài khoản quản trị' : 'Đăng nhập NetWatch'}</h1>
        <p className="mut" style={{ margin: '4px 0 18px' }}>{info.hospital}</p>
        {setup && !info.local ? (
          <Note type="info" showIcon title="NetWatch chưa có tài khoản" description="Hãy mở http://127.0.0.1:3000 tại máy cài NetWatch để tạo tài khoản quản trị đầu tiên." />
        ) : (
          <Form layout="vertical" requiredMark={false} onFinish={submit}>
            {err && <Note type="error" showIcon title={err} style={{ marginBottom: 14 }} />}
            <Form.Item name="name" label="Tên đăng nhập" rules={[need('Nhập tên đăng nhập')]}>
              <Input autoFocus autoComplete="username" />
            </Form.Item>
            <Form.Item name="password" label="Mật khẩu" extra={setup ? 'Từ 10 ký tự' : undefined} rules={[need('Nhập mật khẩu')]}>
              <Input.Password autoComplete={setup ? 'new-password' : 'current-password'} />
            </Form.Item>
            {setup && (
              <Form.Item name="again" label="Nhập lại mật khẩu" dependencies={['password']} rules={[need('Nhập lại mật khẩu'), same('password')]}>
                <Input.Password autoComplete="new-password" />
              </Form.Item>
            )}
            <Button type="primary" htmlType="submit" block loading={busy}>{setup ? 'Tạo tài khoản' : 'Đăng nhập'}</Button>
          </Form>
        )}
      </section>
    </main>
  );
}

export function PasswordModal({ open, close }) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const save = async v => {
    try {
      await api('password', { method: 'POST', body: JSON.stringify({ old: v.old, password: v.password }) });
      message.success('Đã đổi mật khẩu');
      close();
    } catch (e) {
      message.error(e.message);
    }
  };
  return (
    <Modal open={open} title="Đổi mật khẩu" okText="Đổi mật khẩu" cancelText="Hủy" onCancel={close} onOk={form.submit} afterClose={() => form.resetFields()} forceRender>
      <Form form={form} layout="vertical" requiredMark={false} onFinish={save}>
        <Form.Item name="old" label="Mật khẩu hiện tại" rules={[need('Nhập mật khẩu hiện tại')]}><Input.Password autoComplete="current-password" /></Form.Item>
        <Form.Item name="password" label="Mật khẩu mới" extra="Từ 10 ký tự" rules={[need('Nhập mật khẩu mới')]}><Input.Password autoComplete="new-password" /></Form.Item>
        <Form.Item name="again" label="Nhập lại mật khẩu mới" dependencies={['password']} rules={[need('Nhập lại mật khẩu mới'), same('password')]}><Input.Password autoComplete="new-password" /></Form.Item>
      </Form>
    </Modal>
  );
}
