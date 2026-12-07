import { DownloadOutlined } from '@ant-design/icons';
import { ModalForm, ProFormText } from '@ant-design/pro-components';
import {
  Alert,
  App,
  Button,
  Checkbox,
  Flex,
  Form,
  QRCode,
  Space,
  Steps,
  Typography,
  theme,
} from 'antd';
import { useRef, useState } from 'react';
import {
  cancelAccountMfa,
  disableAccountMfa,
  enableAccountMfa,
  regenerateAccountRecoveryCodes,
  setupAccountMfa,
} from '@/services/motor/account';

export type MfaPanel = 'mfa-setup' | 'mfa-disable' | 'mfa-recovery';
interface MfaValues {
  password: string;
  code: string;
}
interface Props {
  mode: MfaPanel;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export default function MfaModal({ mode, onClose, onSaved }: Props) {
  const { token } = theme.useToken();
  const { modal, message } = App.useApp();
  const [form] = Form.useForm<MfaValues>();
  const [step, setStep] = useState<'verify' | 'scan' | 'codes'>('verify');
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string }>();
  const [codes, setCodes] = useState<string[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [refreshWarning, setRefreshWarning] = useState(false);
  const submitting = useRef(false);
  const isSetup = mode === 'mfa-setup';
  const isDisable = mode === 'mfa-disable';
  const submitText = isDisable
    ? '确认关闭'
    : isSetup && step === 'verify'
      ? '下一步'
      : isSetup
        ? '确认启用'
        : '生成新的恢复码';

  const discard = async () => {
    if (isSetup && step === 'scan') await cancelAccountMfa();
    try {
      await onSaved();
    } catch {
      message.warning('设置已完成，安全状态暂未刷新，请稍后重新加载。');
    }
    setSetup(undefined);
    setCodes([]);
    form.resetFields();
    onClose();
  };

  const close = () => {
    if (pending) return;
    if (!dirty && step === 'verify') {
      void discard();
      return;
    }
    modal.confirm({
      title: step === 'codes' ? '确认已保存恢复码？' : '退出本次安全设置？',
      content:
        step === 'codes'
          ? '关闭后无法再次查看这一组恢复码，请先保存到安全的位置。'
          : '尚未完成的设置与输入将被清空。',
      okText: step === 'codes' ? '已保存，关闭' : '退出设置',
      cancelText: '继续设置',
      onOk: discard,
    });
  };

  const downloadCodes = () => {
    const blob = new Blob(
      [`Motor 账户恢复码\n每个恢复码仅可使用一次\n\n${codes.join('\n')}\n`],
      { type: 'text/plain;charset=utf-8' },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'motor-recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ModalForm<MfaValues>
      open
      form={form}
      title={
        step === 'codes'
          ? '保存恢复码'
          : isSetup
            ? '设置身份验证器'
            : isDisable
              ? '关闭二次验证'
              : '重新生成恢复码'
      }
      width={560}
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
      submitter={
        step === 'codes'
          ? false
          : {
              searchConfig: {
                submitText,
                resetText: '取消',
              },
              submitButtonProps: {
                loading: pending,
                danger: isDisable,
                'aria-label': submitText,
              },
              resetButtonProps: { disabled: pending },
            }
      }
      onFinish={async (values) => {
        if (submitting.current) return false;
        submitting.current = true;
        setPending(true);
        setError(undefined);
        try {
          if (isSetup && step === 'verify') {
            setSetup(await setupAccountMfa(values.password));
            form.resetFields();
            setStep('scan');
            setDirty(false);
            return false;
          }
          if (isDisable) {
            await disableAccountMfa({
              password: values.password,
              code: values.code,
            });
            form.resetFields();
            setDirty(false);
            try {
              await onSaved();
              message.success('已关闭二次验证');
            } catch {
              message.warning(
                '二次验证已关闭，状态暂未刷新，请稍后重新加载。',
                6,
              );
            }
            onClose();
            return false;
          }
          const nextCodes = isSetup
            ? await enableAccountMfa(values.code)
            : await regenerateAccountRecoveryCodes(values.code);
          setCodes(nextCodes);
          setSetup(undefined);
          form.resetFields();
          setStep('codes');
          try {
            await onSaved();
          } catch {
            setRefreshWarning(true);
          }
          return false;
        } catch (cause) {
          setError(
            cause instanceof Error ? cause.message : '操作失败，请稍后重试。',
          );
          return false;
        } finally {
          submitting.current = false;
          setPending(false);
        }
      }}
    >
      {isSetup && step !== 'codes' && (
        <Steps
          size="small"
          current={step === 'verify' ? 0 : 1}
          items={[
            { title: '验证身份' },
            { title: '绑定验证器' },
            { title: '保存恢复码' },
          ]}
          style={{ margin: '8px 0 28px' }}
        />
      )}
      {step === 'codes' ? (
        <>
          {refreshWarning && (
            <Alert
              type="info"
              title="设置已保存，安全状态暂未刷新"
              description="请先保存下方恢复码，再重新加载安全设置。不要重复生成。"
              showIcon
              style={{ marginBottom: 16 }}
            />
          )}
          <Alert
            type="warning"
            title="这一组恢复码仅展示一次"
            description="每个恢复码只能使用一次。新恢复码已替换全部旧码，请保存到安全的位置。"
            showIcon
            style={{ marginBottom: 24 }}
          />
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: 8,
              padding: 20,
              borderRadius: token.borderRadiusLG,
              background: token.colorFillQuaternary,
            }}
          >
            {codes.map((code) => (
              <Typography.Text key={code} code style={{ fontSize: 13 }}>
                {code}
              </Typography.Text>
            ))}
          </div>
          <Flex
            justify="space-between"
            align="center"
            style={{ margin: '16px 0 24px' }}
          >
            <Button icon={<DownloadOutlined />} onClick={downloadCodes}>
              下载恢复码
            </Button>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              共 {codes.length} 个恢复码
            </Typography.Text>
          </Flex>
          <Checkbox
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
          >
            我已将恢复码保存在安全位置
          </Checkbox>
          <Flex justify="flex-end" style={{ marginTop: 24 }}>
            <Button
              type="primary"
              disabled={!acknowledged}
              onClick={() => void discard()}
            >
              完成设置
            </Button>
          </Flex>
        </>
      ) : (
        <>
          <Typography.Paragraph
            type="secondary"
            style={{ lineHeight: 1.8, marginBottom: 24 }}
          >
            {isDisable
              ? '关闭后，登录将不再需要动态验证码，现有恢复码也将失效。请验证当前密码及身份验证器中的动态验证码。'
              : isSetup && step === 'verify'
                ? '请先验证当前密码。新验证器完成绑定前，原有验证方式保持有效。'
                : isSetup
                  ? '在身份验证器中添加账户，然后输入 6 位动态验证码。'
                  : '请输入身份验证器中的动态验证码。生成后，所有旧恢复码立即失效。'}
          </Typography.Paragraph>
          {isDisable && (
            <Alert
              type="warning"
              title="关闭后将降低账户保护强度"
              showIcon
              style={{ marginBottom: 20 }}
            />
          )}
          {error && (
            <Alert
              type="error"
              title={error}
              showIcon
              style={{ marginBottom: 20 }}
            />
          )}
          {isSetup && step === 'scan' && setup && (
            <Flex align="center" gap={24} wrap style={{ marginBottom: 24 }}>
              <QRCode value={setup.otpauthUrl} size={152} />
              <div>
                <Typography.Text strong>手动输入设置密钥</Typography.Text>
                <Typography.Paragraph code style={{ margin: '8px 0' }}>
                  {setup.secret}
                </Typography.Paragraph>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  在身份验证器中扫码或手动输入密钥，再填写动态验证码。
                </Typography.Text>
              </div>
            </Flex>
          )}
          {(isDisable || (isSetup && step === 'verify')) && (
            <ProFormText.Password
              name="password"
              label="当前密码"
              placeholder="请输入当前密码"
              fieldProps={{ size: 'large', autoComplete: 'current-password' }}
              rules={[{ required: true, message: '请输入当前密码' }]}
            />
          )}
          {(!isSetup || step === 'scan') && (
            <ProFormText
              name="code"
              label="动态验证码"
              placeholder="请输入 6 位动态验证码"
              fieldProps={{
                size: 'large',
                autoComplete: 'one-time-code',
                inputMode: 'numeric',
                maxLength: 6,
              }}
              rules={[
                { required: true, message: '请输入动态验证码' },
                { pattern: /^\d{6}$/, message: '请输入 6 位数字验证码' },
              ]}
            />
          )}
          {!isSetup && (
            <Space style={{ marginBottom: 8 }}>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                此操作需要动态验证码，不能使用恢复码。
              </Typography.Text>
            </Space>
          )}
        </>
      )}
    </ModalForm>
  );
}
