import { ArrowLeftOutlined, KeyOutlined } from '@ant-design/icons';
import { LoginForm, ProFormText } from '@ant-design/pro-components';
import { history, useModel } from '@umijs/max';
import { Alert, App, Button, Form, Input, Typography } from 'antd';
import { createStyles } from 'antd-style';
import { useEffect, useRef, useState } from 'react';
import { MotorApiError } from '@/services/motor/http';
import {
  getCurrentUser,
  getSessionState,
  type MfaChallenge,
  signOut,
  verifyMfa,
} from '@/services/motor/session';
import AuthShell, { AuthHeading } from '../shared/AuthShell';
import { currentRedirect, loginPath } from '../shared/redirect';

interface MfaValues {
  code: string;
}

const useStyles = createStyles(() => ({
  secondaryActions: { marginTop: 16, textAlign: 'center' },
}));

export default function Mfa() {
  const { styles } = useStyles();
  const { message } = App.useApp();
  const { setInitialState } = useModel('@@initialState');
  const [form] = Form.useForm<MfaValues>();
  const query = new URLSearchParams(history.location.search);
  const [challenge, setChallenge] = useState<MfaChallenge>();
  const [method, setMethod] = useState<'totp' | 'recovery'>(
    query.get('method') === 'recovery' ? 'recovery' : 'totp',
  );
  const [error, setError] = useState<string>();
  const [expired, setExpired] = useState(false);
  const [pending, setPending] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(300);
  const submitting = useRef(false);
  useEffect(() => {
    const snapshot = getSessionState();
    if (snapshot.status === 'authenticated') {
      history.replace(currentRedirect(history.location.search));
    } else if (snapshot.status === 'mfa_required') {
      setChallenge(snapshot.challenge);
    } else {
      history.replace(loginPath(history.location.search));
    }
  }, []);

  useEffect(() => {
    if (!challenge || expired) return;
    const update = () => {
      const remaining = Math.max(
        0,
        Math.ceil((challenge.expiresAt - Date.now()) / 1000),
      );
      setSecondsLeft(remaining);
      if (remaining === 0) setExpired(true);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [challenge, expired]);

  const goBack = async () => {
    await signOut();
    await setInitialState((previous) => ({
      ...previous,
      currentUser: undefined,
    }));
    history.replace(loginPath(history.location.search));
  };

  const changeMethod = () => {
    setMethod((current) => (current === 'totp' ? 'recovery' : 'totp'));
    form.resetFields();
    setError(undefined);
  };

  const submit = async ({ code }: MfaValues) => {
    if (!challenge || expired || submitting.current) return false;
    submitting.current = true;
    setPending(true);
    setError(undefined);
    try {
      await verifyMfa({ challengeId: challenge.id, method, code });
      const currentUser = await getCurrentUser();
      await setInitialState((previous) => ({ ...previous, currentUser }));
      message.success('登录成功');
      history.replace(currentRedirect(history.location.search));
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : '验证失败，请稍后重试。',
      );
      if (
        cause instanceof MotorApiError &&
        cause.reason === 'iam.mfa_challenge_expired'
      )
        setExpired(true);
      return false;
    } finally {
      submitting.current = false;
      setPending(false);
    }
  };

  return (
    <AuthShell>
      <LoginForm<MfaValues>
        form={form}
        name="motor-mfa"
        containerStyle={{ padding: 0 }}
        contentStyle={{ width: '100%', minWidth: 0 }}
        requiredMark={false}
        preserve={false}
        submitter={{
          searchConfig: { submitText: '验证并登录' },
          submitButtonProps: {
            disabled: expired || !challenge,
            loading: pending,
            'aria-label': '验证并登录',
          },
        }}
        onFinish={submit}
        actions={
          <div className={styles.secondaryActions}>
            <Button
              type="link"
              onClick={changeMethod}
              disabled={expired || pending}
            >
              {method === 'totp' ? '使用恢复码' : '使用动态验证码'}
            </Button>
            <div style={{ marginTop: 8 }}>
              <Button
                type="text"
                icon={<ArrowLeftOutlined />}
                onClick={goBack}
                disabled={pending}
              >
                返回登录
              </Button>
            </div>
          </div>
        }
      >
        <AuthHeading
          title={method === 'totp' ? '二次验证' : '使用恢复码'}
          extra={
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              2 / 2
            </Typography.Text>
          }
          description={
            method === 'totp'
              ? `输入 ${challenge?.username ?? '你的账户'} 的 6 位动态验证码。`
              : '输入已保存的一次性恢复码。'
          }
        />
        {(error || expired) && (
          <Alert
            style={{ marginBottom: 20 }}
            type="error"
            title={expired ? '验证已超时，请返回登录后重试。' : error}
            showIcon
          />
        )}
        {method === 'totp' ? (
          <Form.Item
            key="totp"
            label="动态验证码"
            name="code"
            trigger="onInput"
            getValueFromEvent={(digits: string[]) => digits.join('')}
            rules={[
              { required: true, message: '请输入动态验证码' },
              { pattern: /^\d{6}$/, message: '请输入完整的 6 位验证码' },
            ]}
          >
            <Input.OTP
              length={6}
              size="large"
              variant="filled"
              inputMode="numeric"
              autoComplete="one-time-code"
              formatter={(value) => value.replace(/\D/g, '')}
              disabled={expired || pending}
              aria-label="六位动态验证码"
              styles={{
                root: {
                  width: '100%',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
                  columnGap: 8,
                },
                input: {
                  width: '100%',
                  minWidth: 0,
                  height: 48,
                  fontSize: 20,
                },
              }}
            />
          </Form.Item>
        ) : (
          <ProFormText
            key="recovery"
            name="code"
            label="恢复码"
            placeholder="请输入恢复码"
            fieldProps={{
              size: 'large',
              prefix: <KeyOutlined />,
              autoComplete: 'off',
              disabled: expired || pending,
              maxLength: 16,
            }}
            rules={[
              { required: true, message: '请输入恢复码' },
              { max: 16, message: '恢复码最多 16 位' },
            ]}
          />
        )}
        <Typography.Paragraph
          type="secondary"
          style={{ fontSize: 12, margin: '0 0 24px' }}
        >
          {expired
            ? '验证会话已结束'
            : `本次验证将在 ${Math.floor(secondsLeft / 60)}:${(secondsLeft % 60).toString().padStart(2, '0')} 后失效`}
        </Typography.Paragraph>
      </LoginForm>
    </AuthShell>
  );
}
