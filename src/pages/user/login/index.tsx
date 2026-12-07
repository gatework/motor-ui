import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { LoginForm, ProFormText } from '@ant-design/pro-components';
import { history, useModel } from '@umijs/max';
import { Alert, App, Button, Flex, Form, Input } from 'antd';
import { createStyles } from 'antd-style';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type Captcha,
  getCaptcha,
  getCurrentUser,
  login,
} from '@/services/motor/session';
import AuthShell, { AuthHeading } from '../shared/AuthShell';
import { currentRedirect } from '../shared/redirect';

interface LoginValues {
  username: string;
  password: string;
  captcha: string;
}

const useStyles = createStyles(({ token }) => ({
  captcha: {
    minWidth: 112,
    padding: 0,
    overflow: 'hidden',
    height: 40,
    color: token.colorPrimary,
    border: `1px solid ${token.colorPrimaryBorder}`,
    backgroundColor: token.colorPrimaryBg,
    backgroundImage: `repeating-linear-gradient(160deg, transparent 0 7px, ${token.colorPrimaryBorder} 7px 8px)`,
    fontSize: 21,
    fontWeight: 600,
    letterSpacing: 7,
    fontVariantNumeric: 'tabular-nums',
  },
  error: { marginBottom: 20 },
}));

export default function Login() {
  const { styles } = useStyles();
  const { message } = App.useApp();
  const { setInitialState } = useModel('@@initialState');
  const [form] = Form.useForm<LoginValues>();
  const [captcha, setCaptcha] = useState<Captcha>();
  const [loadingCaptcha, setLoadingCaptcha] = useState(false);
  const captchaRequest = useRef(0);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);

  const renewCaptcha = useCallback(async () => {
    const current = ++captchaRequest.current;
    setLoadingCaptcha(true);
    setCaptcha(undefined);
    form.setFields([{ name: 'captcha', value: '', errors: [] }]);
    try {
      const next = await getCaptcha();
      if (current === captchaRequest.current) setCaptcha(next);
    } catch (cause) {
      if (current === captchaRequest.current)
        setError(
          cause instanceof Error ? cause.message : '验证码加载失败，请点击刷新',
        );
    } finally {
      if (current === captchaRequest.current) setLoadingCaptcha(false);
    }
  }, [form]);

  useEffect(() => {
    void renewCaptcha();
    return () => {
      captchaRequest.current += 1;
    };
  }, [renewCaptcha]);

  const submit = async (values: LoginValues) => {
    if (submitting.current || !captcha) return false;
    submitting.current = true;
    setPending(true);
    setError(undefined);
    try {
      await setInitialState((previous) => ({
        ...previous,
        currentUser: undefined,
      }));
      const result = await login({ ...values, captchaId: captcha.id });
      if (result.status === 'mfa_required') {
        history.push(
          `/user/mfa?redirect=${encodeURIComponent(currentRedirect(history.location.search))}`,
        );
        return true;
      }
      const currentUser = await getCurrentUser();
      await setInitialState((previous) => ({ ...previous, currentUser }));
      message.success('登录成功');
      history.replace(currentRedirect(history.location.search));
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : '登录失败，请稍后重试。',
      );
      // A failed attempt also consumes the captcha; retain username/password.
      await renewCaptcha();
      return false;
    } finally {
      submitting.current = false;
      setPending(false);
    }
  };

  return (
    <AuthShell>
      <LoginForm<LoginValues>
        form={form}
        name="motor-login"
        containerStyle={{ padding: 0 }}
        contentStyle={{ width: '100%', minWidth: 0 }}
        requiredMark={false}
        submitter={{
          searchConfig: { submitText: '登录' },
          submitButtonProps: {
            loading: pending,
            disabled: !captcha,
            'aria-label': '登录',
          },
        }}
        onFinish={submit}
      >
        <AuthHeading title="账户登录" />
        {new URLSearchParams(history.location.search).get('reset') ===
          'success' && (
          <Alert
            style={{ marginBottom: 20 }}
            type="success"
            title="密码已重置，请使用新密码登录"
            showIcon
          />
        )}
        {error && (
          <Alert className={styles.error} type="error" title={error} showIcon />
        )}
        <ProFormText
          name="username"
          label="用户名"
          placeholder="请输入用户名"
          fieldProps={{
            size: 'large',
            prefix: <UserOutlined />,
            autoComplete: 'username',
            disabled: pending,
          }}
          rules={[{ required: true, message: '请输入用户名' }]}
        />
        <ProFormText.Password
          name="password"
          label="密码"
          placeholder="请输入密码"
          fieldProps={{
            size: 'large',
            prefix: <LockOutlined />,
            autoComplete: 'current-password',
            disabled: pending,
          }}
          rules={[{ required: true, message: '请输入密码' }]}
        />
        <Form.Item label="图形验证码" style={{ marginBottom: 12 }}>
          <Flex gap={12} align="flex-start">
            <Form.Item
              name="captcha"
              noStyle
              rules={[
                { required: true, message: '请输入图形验证码' },
                { pattern: /^\d{4}$/, message: '请输入 4 位图形验证码' },
              ]}
            >
              <Input
                size="large"
                placeholder="请输入验证码"
                aria-label="图形验证码"
                autoComplete="off"
                inputMode="numeric"
                maxLength={4}
                disabled={pending}
              />
            </Form.Item>
            <Button
              htmlType="button"
              type="text"
              className={styles.captcha}
              loading={loadingCaptcha}
              onClick={() => {
                setError(undefined);
                void renewCaptcha();
              }}
              disabled={pending}
              title="点击刷新验证码"
              aria-label="刷新图形验证码"
            >
              {captcha ? (
                <img
                  src={captcha.image}
                  width={112}
                  height={38}
                  alt="四位数字图形验证码"
                />
              ) : (
                !loadingCaptcha && '点击刷新'
              )}
            </Button>
          </Flex>
        </Form.Item>
        <Flex justify="flex-end" align="center" style={{ marginBottom: 24 }}>
          <Button
            type="link"
            size="small"
            onClick={() => history.push('/user/forgot-password')}
            disabled={pending}
            style={{ padding: 0 }}
          >
            忘记密码？
          </Button>
        </Flex>
      </LoginForm>
    </AuthShell>
  );
}
