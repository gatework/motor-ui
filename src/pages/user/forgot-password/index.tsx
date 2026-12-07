import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  MailOutlined,
} from '@ant-design/icons';
import { LoginForm, ProFormText } from '@ant-design/pro-components';
import { history } from '@umijs/max';
import { Alert, Button, Result, Spin, Typography, theme } from 'antd';
import { useEffect, useRef, useState } from 'react';
import {
  getPasswordRecoveryOptions,
  RECOVERY_NEUTRAL_MESSAGE,
  requestPasswordRecovery,
} from '@/services/motor/account';
import AuthShell, { AuthHeading } from '../shared/AuthShell';

interface RecoveryValues {
  email: string;
}

export default function ForgotPassword() {
  const { token } = theme.useToken();
  const [available, setAvailable] = useState<boolean>();
  const [emailMode, setEmailMode] = useState(true);
  const [sent, setSent] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const submitting = useRef(false);

  useEffect(() => {
    if (!cooldownUntil) return;
    const update = () =>
      setSeconds(Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000)));
    update();
    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, [cooldownUntil]);

  const submit = async ({ email: value }: RecoveryValues) => {
    if (submitting.current || seconds > 0) return false;
    submitting.current = true;
    setError(undefined);
    try {
      const response = await requestPasswordRecovery(value);
      setEmail(value);
      setSent(true);
      setCooldownUntil(Date.now() + response.cooldownSeconds * 1000);
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : '暂时无法处理，请稍后重试。',
      );
      return false;
    } finally {
      submitting.current = false;
    }
  };

  useEffect(() => {
    let active = true;
    getPasswordRecoveryOptions()
      .then(({ enabled }) => {
        if (active) {
          setAvailable(enabled);
          setEmailMode(enabled);
        }
      })
      .catch((cause) => {
        if (active) {
          setAvailable(false);
          setEmailMode(false);
          setError(
            cause instanceof Error ? cause.message : '暂时无法读取找回设置',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <AuthShell>
      <LoginForm<RecoveryValues>
        name="motor-recovery"
        containerStyle={{ padding: 0 }}
        contentStyle={{ width: '100%', minWidth: 0 }}
        requiredMark={false}
        submitter={
          available && emailMode && !sent
            ? {
                searchConfig: { submitText: '发送重置说明' },
                submitButtonProps: {
                  disabled: seconds > 0,
                  'aria-label': '发送重置说明',
                },
              }
            : false
        }
        onFinish={submit}
        actions={
          <>
            {emailMode && (
              <div style={{ textAlign: 'center', marginTop: 16 }}>
                <Button
                  type="text"
                  icon={<ArrowLeftOutlined />}
                  onClick={() => history.push('/user/login')}
                >
                  返回登录
                </Button>
              </div>
            )}
            {available && (
              <div style={{ textAlign: 'center', marginTop: 8 }}>
                <Button
                  type="link"
                  size="small"
                  onClick={() => {
                    setEmailMode(!emailMode);
                    setError(undefined);
                  }}
                >
                  {emailMode ? '联系组织管理员' : '使用邮箱找回'}
                </Button>
              </div>
            )}
          </>
        }
      >
        {available === undefined ? (
          <Spin aria-label="正在读取找回设置" />
        ) : !emailMode ? (
          <>
            <AuthHeading
              title="找回密码"
              description="请联系组织管理员重置密码，提供你的用户名与所属部门。"
            />
            {error && (
              <Alert
                type="error"
                title={error}
                showIcon
                style={{ marginBottom: 16 }}
              />
            )}
            <Typography.Paragraph
              type="secondary"
              style={{ fontSize: 13, lineHeight: 1.8, marginBottom: 24 }}
            >
              获取新密码后返回登录，再前往个人设置修改密码。
            </Typography.Paragraph>
            <Button
              type="primary"
              size="large"
              block
              onClick={() => history.push('/user/login')}
            >
              返回登录
            </Button>
          </>
        ) : sent ? (
          <>
            <Result
              icon={
                <CheckCircleOutlined
                  style={{ color: token.colorSuccess, fontSize: 40 }}
                />
              }
              title="请检查你的邮箱"
              subTitle={RECOVERY_NEUTRAL_MESSAGE}
              style={{ padding: '4px 0 24px' }}
            />
            <Typography.Paragraph
              type="secondary"
              style={{ fontSize: 12, textAlign: 'center', marginBottom: 20 }}
            >
              重置链接 15 分钟内有效，每个链接仅可使用一次。
            </Typography.Paragraph>
            {error && (
              <Alert
                type="error"
                title={error}
                showIcon
                style={{ marginBottom: 16 }}
              />
            )}
            <Button
              block
              size="large"
              disabled={seconds > 0 || !email}
              onClick={() => void submit({ email })}
            >
              {seconds > 0 ? `${seconds} 秒后可重新发送` : '重新发送说明'}
            </Button>
            <div style={{ textAlign: 'center', marginTop: 12 }}>
              <Button
                type="link"
                onClick={() => {
                  setSent(false);
                  setError(undefined);
                }}
              >
                返回修改邮箱
              </Button>
            </div>
          </>
        ) : (
          <>
            <AuthHeading
              title="找回密码"
              description="输入账户关联邮箱，获取密码重置链接。"
            />
            {error && (
              <Alert
                type="error"
                title={error}
                showIcon
                style={{ marginBottom: 20 }}
              />
            )}
            <ProFormText
              name="email"
              label="账户邮箱"
              placeholder="请输入账户关联邮箱"
              initialValue={email}
              fieldProps={{
                size: 'large',
                prefix: <MailOutlined />,
                autoComplete: 'email',
                maxLength: 128,
              }}
              rules={[
                { required: true, message: '请输入邮箱地址' },
                { type: 'email', message: '请输入有效的邮箱地址' },
              ]}
            />
            <Typography.Paragraph
              type="secondary"
              style={{ fontSize: 12, margin: '0 0 20px' }}
            >
              无法访问账户邮箱时，请联系组织管理员。
            </Typography.Paragraph>
            {seconds > 0 && (
              <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
                请在 {seconds} 秒后再次申请。
              </Typography.Paragraph>
            )}
          </>
        )}
      </LoginForm>
    </AuthShell>
  );
}
