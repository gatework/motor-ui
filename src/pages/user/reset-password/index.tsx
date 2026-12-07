import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
} from '@ant-design/icons';
import { LoginForm } from '@ant-design/pro-components';
import { history, useModel } from '@umijs/max';
import { Alert, Button, Form, Result, Spin, theme } from 'antd';
import { useEffect, useRef, useState } from 'react';
import PasswordFields from '@/components/PasswordFields';
import { resetPassword, validateRecoveryLink } from '@/services/motor/account';
import { MotorApiError } from '@/services/motor/http';
import AuthShell, { AuthHeading } from '../shared/AuthShell';

interface ResetValues {
  newPassword: string;
  confirmation: string;
}

export default function ResetPassword() {
  const { token: designToken } = theme.useToken();
  const { setInitialState } = useModel('@@initialState');
  const [form] = Form.useForm<ResetValues>();
  const [token, setToken] = useState(() =>
    new URLSearchParams(window.location.hash.slice(1)).get('token'),
  );
  const [status, setStatus] = useState<
    'checking' | 'valid' | 'invalid' | 'expired' | 'complete'
  >(token ? 'checking' : 'invalid');
  const [error, setError] = useState<string>();
  const submitting = useRef(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const followLink = () => {
      const incoming = new URLSearchParams(window.location.hash.slice(1)).get(
        'token',
      );
      setToken(incoming);
      setStatus(incoming ? 'checking' : 'invalid');
      setError(undefined);
      setAttempt((previous) => previous + 1);
    };
    window.addEventListener('hashchange', followLink);
    return () => window.removeEventListener('hashchange', followLink);
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    validateRecoveryLink(token)
      .then(() => {
        if (active) setStatus('valid');
      })
      .catch((cause) => {
        if (!active) return;
        if (
          cause instanceof MotorApiError &&
          cause.reason === 'iam.recovery_link_invalid'
        )
          setStatus('expired');
        else
          setError(cause instanceof Error ? cause.message : '暂时无法验证链接');
      });
    return () => {
      active = false;
    };
  }, [token, attempt]);

  const submit = async (values: ResetValues) => {
    if (!token || submitting.current || status !== 'valid') return false;
    submitting.current = true;
    setError(undefined);
    try {
      await resetPassword({
        token,
        password: values.newPassword,
      });
      await setInitialState((previous) => ({
        ...previous,
        currentUser: undefined,
      }));
      form.resetFields();
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search,
      );
      setStatus('complete');
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : '密码重置失败，请稍后重试。',
      );
      if (
        cause instanceof MotorApiError &&
        cause.reason === 'iam.recovery_link_invalid'
      )
        setStatus('expired');
      return false;
    } finally {
      submitting.current = false;
    }
  };

  return (
    <AuthShell>
      <LoginForm<ResetValues>
        form={form}
        name="motor-reset-password"
        containerStyle={{ padding: 0 }}
        contentStyle={{ width: '100%', minWidth: 0 }}
        requiredMark={false}
        submitter={
          status === 'valid'
            ? {
                searchConfig: { submitText: '确认重置密码' },
                submitButtonProps: { 'aria-label': '确认重置密码' },
              }
            : false
        }
        onFinish={submit}
        actions={
          status !== 'complete' && (
            <div style={{ textAlign: 'center', marginTop: 20 }}>
              <Button
                type="text"
                icon={<ArrowLeftOutlined />}
                onClick={() => history.push('/user/login')}
              >
                返回登录
              </Button>
            </div>
          )
        }
      >
        {status === 'checking' ? (
          error ? (
            <Alert
              type="error"
              title={error}
              action={
                <Button
                  onClick={() => {
                    setError(undefined);
                    setAttempt(attempt + 1);
                  }}
                >
                  重试
                </Button>
              }
            />
          ) : (
            <Spin aria-label="正在验证重置链接" />
          )
        ) : status === 'complete' ? (
          <>
            <Result
              icon={
                <CheckCircleOutlined
                  style={{ color: designToken.colorSuccess, fontSize: 40 }}
                />
              }
              title="密码重置成功"
              subTitle="请使用新密码重新登录。"
              style={{ padding: '8px 0 28px' }}
            />
            <Button
              type="primary"
              size="large"
              block
              onClick={() => history.replace('/user/login?reset=success')}
            >
              返回登录
            </Button>
          </>
        ) : status !== 'valid' ? (
          <>
            <Result
              icon={
                <ClockCircleOutlined
                  style={{ color: designToken.colorWarning, fontSize: 40 }}
                />
              }
              title={
                status === 'expired' ? '重置链接已失效' : '无法使用此重置链接'
              }
              subTitle="请重新获取重置链接，或联系管理员。"
              style={{ padding: '8px 0 28px' }}
            />
            <Button
              type="primary"
              size="large"
              block
              onClick={() => history.replace('/user/forgot-password')}
            >
              重新获取重置说明
            </Button>
          </>
        ) : (
          <>
            <AuthHeading title="设置新密码" />
            {error && (
              <Alert
                type="error"
                title={error}
                showIcon
                style={{ marginBottom: 20 }}
              />
            )}
            <PasswordFields />
          </>
        )}
      </LoginForm>
    </AuthShell>
  );
}
