import { ModalForm, ProFormText } from '@ant-design/pro-components';
import { Alert, App, Form, Typography } from 'antd';
import { useRef, useState } from 'react';
import PasswordFields from '@/components/PasswordFields';
import { changeAccountPassword } from '@/services/motor/account';

interface PasswordValues {
  oldPassword: string;
  newPassword: string;
  confirmation: string;
}
interface Props {
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export default function PasswordModal({ onClose, onSaved }: Props) {
  const { modal, message } = App.useApp();
  const [form] = Form.useForm<PasswordValues>();
  const [error, setError] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);

  const close = () => {
    if (pending) return;
    if (!dirty) {
      onClose();
      return;
    }
    modal.confirm({
      title: '放弃本次密码修改？',
      content: '尚未保存的密码输入将被清空。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      onOk: onClose,
    });
  };

  return (
    <ModalForm<PasswordValues>
      form={form}
      open
      title="修改登录密码"
      width={520}
      requiredMark={false}
      preserve={false}
      modalProps={{
        destroyOnHidden: true,
        mask: { closable: false },
        keyboard: !pending,
      }}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      onValuesChange={() => setDirty(true)}
      submitter={{
        searchConfig: { submitText: '确认修改', resetText: '取消' },
        submitButtonProps: { loading: pending, 'aria-label': '确认修改' },
        resetButtonProps: { disabled: pending },
      }}
      onFinish={async (values) => {
        if (submitting.current) return false;
        submitting.current = true;
        setPending(true);
        setError(undefined);
        try {
          await changeAccountPassword({
            oldPassword: values.oldPassword,
            newPassword: values.newPassword,
          });
          setDirty(false);
          form.resetFields();
          try {
            await onSaved();
            message.success('密码已修改，其他登录会话已失效');
          } catch {
            message.warning(
              '密码已修改，但账户信息暂未刷新。请刷新页面核对，勿重复提交修改。',
              6,
            );
          }
          onClose();
          return false;
        } catch (cause) {
          setError(
            cause instanceof Error ? cause.message : '修改失败，请稍后重试。',
          );
          return false;
        } finally {
          submitting.current = false;
          setPending(false);
        }
      }}
    >
      <Typography.Paragraph
        type="secondary"
        style={{ marginBottom: 24, lineHeight: 1.8 }}
      >
        修改后，你将继续保持当前登录，其他设备需要使用新密码重新登录。
      </Typography.Paragraph>
      {error && (
        <Alert
          type="error"
          title={error}
          showIcon
          style={{ marginBottom: 20 }}
        />
      )}
      <ProFormText.Password
        name="oldPassword"
        label="当前密码"
        placeholder="请输入当前密码"
        fieldProps={{ size: 'large', autoComplete: 'current-password' }}
        rules={[{ required: true, message: '请输入当前密码' }]}
      />
      <PasswordFields />
    </ModalForm>
  );
}
