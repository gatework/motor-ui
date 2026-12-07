import {
  ApartmentOutlined,
  IdcardOutlined,
  KeyOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  PageContainer,
  ProForm,
  ProFormText,
} from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import { history, useLocation, useModel } from '@umijs/max';
import {
  Alert,
  App,
  Avatar,
  Button,
  Card,
  Descriptions,
  Flex,
  Form,
  Grid,
  Menu,
  Result,
  Skeleton,
  Space,
  Tag,
  Typography,
} from 'antd';
import { createStyles } from 'antd-style';
import { useEffect, useRef, useState } from 'react';
import {
  getAccountMfa,
  getAccountProfile,
  type ProfileInput,
  updateAccountProfile,
} from '@/services/motor/account';
import { getCurrentUser } from '@/services/motor/session';
import MfaModal, { type MfaPanel } from './components/MfaModal';
import PasswordModal from './components/PasswordModal';

const useStyles = createStyles(({ token }) => ({
  shell: {
    display: 'grid',
    gridTemplateColumns: '224px minmax(0, 1fr)',
    minHeight: 600,
    '@media (max-width: 900px)': { gridTemplateColumns: '1fr' },
  },
  sidebar: {
    padding: '24px 12px',
    borderRight: `1px solid ${token.colorBorderSecondary}`,
    '@media (max-width: 900px)': {
      padding: '8px 0',
      borderRight: 0,
      borderBottom: `1px solid ${token.colorBorderSecondary}`,
    },
  },
  content: {
    padding: '28px 32px 32px',
    minWidth: 0,
    '@media (max-width: 700px)': { padding: 24 },
  },
  heading: { marginBottom: 24 },
  profile: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) minmax(240px, 300px)',
    gap: 32,
    '@media (max-width: 1200px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
  },
  identity: {
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadiusLG,
    padding: 24,
    background: token.colorFillQuaternary,
    alignSelf: 'start',
    minWidth: 0,
  },
  identityTitle: { marginTop: 16, marginBottom: 24 },
  sidebarCaption: {
    padding: '0 16px 20px',
    color: token.colorTextSecondary,
    fontSize: 12,
  },
  profileAvatar: {
    background: token.colorPrimaryBg,
    color: token.colorPrimary,
    fontSize: 24,
  },
  securityRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 24,
    padding: 20,
    marginTop: 16,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadiusLG,
    flexWrap: 'wrap',
  },
  rowIcon: {
    background: token.colorFillQuaternary,
    color: token.colorTextSecondary,
    width: 44,
    height: 44,
    borderRadius: 10,
    display: 'grid',
    placeItems: 'center',
    fontSize: 20,
    flexShrink: 0,
  },
}));

export default function AccountSettings() {
  const { styles } = useStyles();
  const screens = Grid.useBreakpoint();
  const location = useLocation();
  const query = new URLSearchParams(location.search);
  const activeTab = query.get('tab') === 'security' ? 'security' : 'basic';
  const panel = query.get('panel');
  const { initialState, setInitialState } = useModel('@@initialState');
  const { modal, message } = App.useApp();
  const [form] = Form.useForm<ProfileInput>();
  const editedEmail = Form.useWatch('email', form);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [refreshWarning, setRefreshWarning] = useState(false);
  const submitting = useRef(false);
  const profile = useQuery({
    queryKey: ['account-profile', initialState?.currentUser?.id],
    queryFn: getAccountProfile,
    enabled: Boolean(initialState?.currentUser),
    staleTime: 0,
  });
  const mfa = useQuery({
    queryKey: ['account-mfa', initialState?.currentUser?.id],
    queryFn: getAccountMfa,
    enabled: Boolean(initialState?.currentUser),
    staleTime: 0,
  });

  useEffect(() => {
    if (profile.data && !dirty)
      form.setFieldsValue({
        name: profile.data.name,
        email: profile.data.email,
        phone: profile.data.phone,
        currentPassword: undefined,
      });
  }, [profile.data, dirty, form]);

  useEffect(() => {
    if (!dirty) return;
    let confirming = false;
    const unblock = history.block((transition) => {
      if (confirming) return;
      confirming = true;
      modal.confirm({
        title: '离开并放弃未保存的修改？',
        content: '个人资料尚未保存，离开后本次修改将被清空。',
        okText: '放弃修改',
        cancelText: '继续编辑',
        onOk: () => {
          setDirty(false);
          setError(undefined);
          form.resetFields();
          unblock();
          transition.retry();
        },
        onCancel: () => {
          confirming = false;
        },
      });
    });
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      unblock();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [dirty, form, modal]);

  const navigate = (tab: string, nextPanel?: string) => {
    const next = new URLSearchParams(location.search);
    next.set('tab', tab);
    if (nextPanel) next.set('panel', nextPanel);
    else next.delete('panel');
    history.replace(`/account/settings?${next.toString()}`);
  };

  const refreshIdentity = async () => {
    const currentUser = await getCurrentUser();
    await setInitialState((previous) => ({ ...previous, currentUser }));
    await profile.refetch({ throwOnError: true });
    setRefreshWarning(false);
  };

  const saveProfile = async (values: ProfileInput) => {
    if (submitting.current || !dirty) return false;
    submitting.current = true;
    setPending(true);
    setError(undefined);
    setRefreshWarning(false);
    try {
      await updateAccountProfile({
        name: values.name ?? '',
        email: values.email ?? '',
        phone: values.phone ?? '',
        currentPassword: values.currentPassword,
      });
      setDirty(false);
      try {
        await refreshIdentity();
      } catch {
        setRefreshWarning(true);
      }
      message.success('个人资料已更新');
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : '保存失败，请稍后重试。',
      );
      return false;
    } finally {
      submitting.current = false;
      setPending(false);
    }
  };

  const data = profile.data;
  return (
    <PageContainer
      title="个人设置"
      content="维护个人资料与账户安全。组织和角色信息由管理员统一管理。"
    >
      <Card styles={{ body: { padding: 0 } }}>
        <div className={styles.shell}>
          <aside className={styles.sidebar} aria-label="个人设置导航">
            <div className={styles.sidebarCaption}>账户管理</div>
            <Menu
              mode={screens.md ? 'inline' : 'horizontal'}
              selectedKeys={[activeTab]}
              style={{ border: 0 }}
              items={[
                { key: 'basic', icon: <UserOutlined />, label: '基本资料' },
                {
                  key: 'security',
                  icon: <SafetyCertificateOutlined />,
                  label: '安全设置',
                },
              ]}
              onSelect={({ key }) => navigate(key)}
            />
          </aside>
          <section className={styles.content}>
            {profile.isPending ? (
              <Skeleton active paragraph={{ rows: 8 }} />
            ) : profile.isError || !data ? (
              <Result
                status="error"
                title="无法加载账户资料"
                subTitle="请稍后重试。"
                extra={
                  <Button onClick={() => void profile.refetch()}>
                    重新加载
                  </Button>
                }
              />
            ) : activeTab === 'basic' ? (
              <>
                <div className={styles.heading}>
                  <Typography.Title level={4} style={{ margin: '0 0 8px' }}>
                    基本资料
                  </Typography.Title>
                  <Typography.Text type="secondary">
                    更新你的姓名和联系方式，方便团队协作。
                  </Typography.Text>
                </div>
                <div className={styles.profile}>
                  <ProForm<ProfileInput>
                    name="motor-account-profile"
                    form={form}
                    autoFocusFirstInput={false}
                    layout="vertical"
                    requiredMark={false}
                    initialValues={{
                      name: data.name,
                      email: data.email,
                      phone: data.phone,
                    }}
                    disabled={pending}
                    onValuesChange={() => setDirty(true)}
                    onFinish={saveProfile}
                    submitter={{
                      searchConfig: { submitText: '保存更改' },
                      resetButtonProps: false,
                      submitButtonProps: {
                        disabled: !dirty,
                        loading: pending,
                        'aria-label': '保存更改',
                      },
                      render: (_, buttons) => (
                        <Space size={16} wrap>
                          {buttons}
                          {dirty && (
                            <Button
                              type="text"
                              disabled={pending}
                              onClick={() => {
                                form.setFieldsValue({
                                  name: data.name,
                                  email: data.email,
                                  phone: data.phone,
                                });
                                setDirty(false);
                                setError(undefined);
                              }}
                            >
                              取消修改
                            </Button>
                          )}
                          {dirty && (
                            <Typography.Text
                              type="warning"
                              style={{ fontSize: 12 }}
                            >
                              有未保存的修改
                            </Typography.Text>
                          )}
                        </Space>
                      ),
                    }}
                  >
                    {refreshWarning && (
                      <Alert
                        type="warning"
                        title="资料已保存，最新状态暂未刷新"
                        description="无需重复保存。你可以稍后重新加载账户信息。"
                        action={
                          <Button
                            size="small"
                            onClick={() =>
                              void refreshIdentity().catch(() =>
                                setRefreshWarning(true),
                              )
                            }
                          >
                            重新加载
                          </Button>
                        }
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
                    <ProFormText
                      name="name"
                      label="姓名"
                      placeholder="请输入姓名"
                      fieldProps={{ maxLength: 64, autoComplete: 'name' }}
                      rules={[{ max: 64, message: '姓名最多 64 个字符' }]}
                    />
                    <ProFormText
                      name="email"
                      label="邮箱"
                      placeholder="请输入工作邮箱"
                      fieldProps={{ maxLength: 128, autoComplete: 'email' }}
                      rules={[
                        { type: 'email', message: '请输入有效的邮箱地址' },
                        { max: 128, message: '邮箱最多 128 个字符' },
                      ]}
                    />
                    {editedEmail !== undefined &&
                      editedEmail.toLowerCase() !==
                        data.email.toLowerCase() && (
                        <ProFormText.Password
                          name="currentPassword"
                          label="当前密码"
                          placeholder="修改找回邮箱时请验证当前密码"
                          fieldProps={{ autoComplete: 'current-password' }}
                          rules={[
                            { required: true, message: '请输入当前密码' },
                          ]}
                          preserve={false}
                        />
                      )}
                    <ProFormText
                      name="phone"
                      label="联系电话"
                      placeholder="请输入联系电话"
                      fieldProps={{ maxLength: 32, autoComplete: 'tel' }}
                      rules={[{ max: 32, message: '联系电话最多 32 个字符' }]}
                    />
                    <Typography.Paragraph
                      type="secondary"
                      style={{ margin: '0 0 28px', fontSize: 12 }}
                    >
                      联系方式用于个人资料展示，不代表已完成邮箱或手机验证。
                    </Typography.Paragraph>
                  </ProForm>
                  <aside className={styles.identity} aria-label="组织身份">
                    <Avatar
                      size={64}
                      src={data.avatar || undefined}
                      className={styles.profileAvatar}
                    >
                      {data.name.slice(0, 1) || <UserOutlined />}
                    </Avatar>
                    <div className={styles.identityTitle}>
                      <Typography.Title level={5} style={{ margin: '0 0 4px' }}>
                        {data.name || data.username}
                      </Typography.Title>
                      <Typography.Text type="secondary">
                        @{data.username}
                      </Typography.Text>
                    </div>
                    <Descriptions
                      column={1}
                      size="small"
                      layout="vertical"
                      items={[
                        {
                          key: 'department',
                          label: (
                            <Space size={6}>
                              <ApartmentOutlined />
                              所属部门
                            </Space>
                          ),
                          children: data.departmentName || '未分配',
                        },
                        {
                          key: 'post',
                          label: (
                            <Space size={6}>
                              <IdcardOutlined />
                              所属岗位
                            </Space>
                          ),
                          children: data.postName || '未分配',
                        },
                        {
                          key: 'roles',
                          label: '已分配角色',
                          children: (
                            <Space size={4} wrap>
                              {data.roles.length
                                ? data.roles.map((role) => (
                                    <Tag
                                      key={role}
                                      color="blue"
                                      variant="filled"
                                    >
                                      {role}
                                    </Tag>
                                  ))
                                : '暂无角色'}
                            </Space>
                          ),
                        },
                      ]}
                    />
                    <Typography.Paragraph
                      type="secondary"
                      style={{ fontSize: 12, marginTop: 20, marginBottom: 0 }}
                    >
                      如需调整组织或角色，请联系管理员。
                    </Typography.Paragraph>
                  </aside>
                </div>
              </>
            ) : (
              <>
                <div className={styles.heading}>
                  <Typography.Title level={4} style={{ margin: '0 0 8px' }}>
                    安全设置
                  </Typography.Title>
                  <Typography.Text type="secondary">
                    管理登录凭证与二次验证，保护你的账户访问。
                  </Typography.Text>
                </div>
                {mfa.isError ? (
                  <Alert
                    type="error"
                    title="无法获取二次验证状态"
                    action={
                      <Button size="small" onClick={() => void mfa.refetch()}>
                        重试
                      </Button>
                    }
                    showIcon
                  />
                ) : (
                  mfa.data && (
                    <Alert
                      type={mfa.data.enabled ? 'success' : 'warning'}
                      showIcon
                      title={
                        mfa.data.enabled
                          ? '账户已启用二次验证'
                          : '建议启用二次验证'
                      }
                      description={
                        mfa.data.enabled
                          ? '登录时需要密码与动态验证码。请妥善保存恢复码，以备无法使用验证器时恢复访问。'
                          : '绑定身份验证器后，即使密码泄露，账户仍有额外保护。'
                      }
                    />
                  )
                )}
                <div className={styles.securityRow}>
                  <Flex gap={16} align="center">
                    <div className={styles.rowIcon}>
                      <LockOutlined />
                    </div>
                    <div>
                      <Typography.Text strong>登录密码</Typography.Text>
                      <Typography.Paragraph
                        type="secondary"
                        style={{ margin: '6px 0 0' }}
                      >
                        修改密码后，其他设备的登录会话将失效。
                      </Typography.Paragraph>
                    </div>
                  </Flex>
                  <Button onClick={() => navigate('security', 'password')}>
                    修改密码
                  </Button>
                </div>

                <div className={styles.securityRow}>
                  <Flex gap={16} align="center">
                    <div className={styles.rowIcon}>
                      <SafetyCertificateOutlined />
                    </div>
                    <div>
                      <Space>
                        <Typography.Text strong>身份验证器</Typography.Text>
                        {mfa.data && (
                          <Tag
                            color={mfa.data.enabled ? 'success' : 'default'}
                            variant="filled"
                          >
                            {mfa.data.enabled ? '已启用' : '未启用'}
                          </Tag>
                        )}
                      </Space>
                      <Typography.Paragraph
                        type="secondary"
                        style={{ margin: '6px 0 0' }}
                      >
                        {mfa.data?.enabled
                          ? '使用身份验证器生成的动态验证码完成登录验证。'
                          : '通过动态验证码，进一步保护登录安全。'}
                      </Typography.Paragraph>
                    </div>
                  </Flex>
                  <Space>
                    <Button
                      disabled={!mfa.data}
                      onClick={() => navigate('security', 'mfa-setup')}
                    >
                      {mfa.data?.enabled ? '更换验证器' : '立即设置'}
                    </Button>
                    {mfa.data?.enabled && (
                      <Button
                        type="link"
                        danger
                        onClick={() => navigate('security', 'mfa-disable')}
                      >
                        关闭
                      </Button>
                    )}
                  </Space>
                </div>

                <div className={styles.securityRow}>
                  <Flex gap={16} align="center">
                    <div className={styles.rowIcon}>
                      <KeyOutlined />
                    </div>
                    <div>
                      <Space>
                        <Typography.Text strong>恢复码</Typography.Text>
                        {mfa.data?.enabled && (
                          <Typography.Text
                            type={
                              mfa.data.recoveryCodesLeft < 3
                                ? 'warning'
                                : 'secondary'
                            }
                            style={{ fontSize: 12 }}
                          >
                            剩余 {mfa.data.recoveryCodesLeft} 个
                          </Typography.Text>
                        )}
                      </Space>
                      <Typography.Paragraph
                        type="secondary"
                        style={{ margin: '6px 0 0' }}
                      >
                        无法使用验证器时，可使用一次性恢复码登录。
                      </Typography.Paragraph>
                    </div>
                  </Flex>
                  <Button
                    disabled={!mfa.data?.enabled}
                    onClick={() => navigate('security', 'mfa-recovery')}
                  >
                    重新生成
                  </Button>
                </div>

                <Typography.Paragraph
                  type="secondary"
                  style={{ margin: '24px 0 0', fontSize: 12 }}
                >
                  新的恢复码会替换全部旧码；每个恢复码只能使用一次。
                </Typography.Paragraph>
              </>
            )}
          </section>
        </div>
      </Card>
      {panel === 'password' && (
        <PasswordModal
          onClose={() => navigate('security')}
          onSaved={refreshIdentity}
        />
      )}
      {['mfa-setup', 'mfa-disable', 'mfa-recovery'].includes(panel ?? '') && (
        <MfaModal
          mode={panel as MfaPanel}
          onClose={() => navigate('security')}
          onSaved={async () => {
            await mfa.refetch({ throwOnError: true });
          }}
        />
      )}
    </PageContainer>
  );
}
