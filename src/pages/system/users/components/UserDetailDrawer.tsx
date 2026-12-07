import {
  ApartmentOutlined,
  ArrowRightOutlined,
  ClockCircleOutlined,
  EditOutlined,
  IdcardOutlined,
  InfoCircleOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { ProDescriptions } from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import { history, useAccess } from '@umijs/max';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Drawer,
  Flex,
  Tag,
  Typography,
  theme,
} from 'antd';
import dayjs from 'dayjs';
import type { CSSProperties, ReactNode } from 'react';
import { getRoleLabel, getRoleStatus } from '@/services/motor/roles';
import { getUser } from '@/services/motor/users';
import { useUserOptions } from '../options';
import './user-detail.less';

interface Props {
  id: number;
  onClose: () => void;
  onEdit?: () => void;
}

function DetailSection({
  title,
  icon,
  extra,
  children,
}: {
  title: string;
  icon: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="motor-user-detail__section" aria-label={title}>
      <header className="motor-user-detail__section-header">
        <h3 className="motor-user-detail__section-title">
          <span className="motor-user-detail__section-icon" aria-hidden>
            {icon}
          </span>
          {title}
        </h3>
        {extra}
      </header>
      {children}
    </section>
  );
}

function formatTime(value: string) {
  const date = dayjs(value);
  return date.isValid() ? date.utcOffset(8).format('YYYY-MM-DD HH:mm') : '—';
}

export default function UserDetailDrawer({ id, onClose, onEdit }: Props) {
  const access = useAccess();
  const { token } = theme.useToken();
  const { roleOptions, postOptions } = useUserOptions(Boolean(id));
  const query = useQuery({
    queryKey: ['user-detail', id],
    queryFn: () => getUser(id),
  });
  const user = query.data;
  const detailStyle = {
    '--motor-detail-bg': token.colorBgContainer,
    '--motor-detail-border': token.colorBorderSecondary,
    '--motor-detail-fill': token.colorFillQuaternary,
    '--motor-detail-text': token.colorText,
    '--motor-detail-secondary': token.colorTextSecondary,
    '--motor-detail-tertiary': token.colorTextTertiary,
    '--motor-detail-radius': `${token.borderRadiusLG}px`,
  } as CSSProperties;

  return (
    <Drawer
      title="用户详情"
      open
      size={720}
      loading={query.isPending}
      onClose={onClose}
      closable={{ 'aria-label': '收起用户详情' }}
      destroyOnHidden
      styles={{
        wrapper: { maxWidth: '100vw' },
        body: {
          padding: query.isPending ? 24 : 0,
          background: token.colorBgLayout,
        },
        footer: { padding: '16px 24px' },
      }}
      footer={
        <Flex justify="flex-end" gap={8} wrap>
          <Button onClick={onClose} aria-label="关闭用户详情">
            关闭
          </Button>
          {onEdit && user && (
            <Button
              type="primary"
              icon={<EditOutlined />}
              onClick={onEdit}
              aria-label="编辑用户"
            >
              编辑用户
            </Button>
          )}
        </Flex>
      }
    >
      <div
        className="motor-user-detail"
        style={detailStyle}
        aria-busy={query.isFetching}
      >
        {query.isError && (
          <div className="motor-user-detail__feedback">
            <Alert
              type={user ? 'warning' : 'error'}
              showIcon
              title={user ? '用户资料暂未刷新' : '暂时无法读取用户资料'}
              description={
                user
                  ? '当前保留上次读取的资料，请重试以获取最新信息。'
                  : '请重新加载资料；若仍无法读取，请返回用户列表核对该账号。'
              }
              action={
                <Button
                  loading={query.isFetching}
                  onClick={() => void query.refetch()}
                >
                  重试
                </Button>
              }
            />
          </div>
        )}
        {user && (
          <>
            <div className="motor-user-detail__identity">
              <Avatar
                size={64}
                src={user.avatar || undefined}
                className="motor-user-detail__avatar"
                style={{
                  background: token.colorPrimaryBg,
                  color: token.colorPrimary,
                }}
              >
                {(user.name || user.username).slice(-1)}
              </Avatar>
              <div className="motor-user-detail__identity-content">
                <div className="motor-user-detail__identity-heading">
                  <h2 className="motor-user-detail__name">
                    {user.name || user.username}
                  </h2>
                  <Badge
                    status={user.status === 'active' ? 'success' : 'default'}
                    text={user.status === 'active' ? '账号启用' : '账号停用'}
                  />
                </div>
                <div className="motor-user-detail__account">
                  <Typography.Text
                    className="motor-user-detail__username motor-mono"
                    copyable={{
                      text: user.username,
                      tooltips: ['复制用户名', '已复制'],
                    }}
                  >
                    {user.username}
                  </Typography.Text>
                  <span className="motor-user-detail__account-id">
                    ID {user.id}
                  </span>
                </div>
                <p className="motor-user-detail__identity-caption">
                  用户资料、组织归属与角色授权
                </p>
              </div>
            </div>

            <div className="motor-user-detail__content">
              <DetailSection title="基本资料" icon={<IdcardOutlined />}>
                <ProDescriptions
                  column={{ xs: 1, sm: 2, md: 2, lg: 2, xl: 2, xxl: 2 }}
                  layout="vertical"
                  colon={false}
                  styles={{
                    label: { color: token.colorTextSecondary, fontSize: 12 },
                  }}
                  size="small"
                  dataSource={user}
                  columns={[
                    {
                      title: '邮箱',
                      dataIndex: 'email',
                      className: 'motor-user-detail__description-cell',
                      render: (_, row) => (
                        <span className="motor-user-detail__value">
                          {row.email || '未填写'}
                        </span>
                      ),
                    },
                    {
                      title: '联系电话',
                      dataIndex: 'phone',
                      className: 'motor-user-detail__description-cell',
                      render: (_, row) => (
                        <span className="motor-user-detail__value">
                          {row.phone || '未填写'}
                        </span>
                      ),
                    },
                  ]}
                />
                <div className="motor-user-detail__remark">
                  <span className="motor-user-detail__field-label">备注</span>
                  <p
                    className={
                      user.remark
                        ? 'motor-user-detail__remark-value'
                        : 'motor-user-detail__remark-value motor-user-detail__muted'
                    }
                  >
                    {user.remark || '暂无备注'}
                  </p>
                </div>
              </DetailSection>

              <DetailSection title="组织归属" icon={<ApartmentOutlined />}>
                <ProDescriptions
                  column={{ xs: 1, sm: 2, md: 2, lg: 2, xl: 2, xxl: 2 }}
                  layout="vertical"
                  colon={false}
                  styles={{
                    label: { color: token.colorTextSecondary, fontSize: 12 },
                  }}
                  size="small"
                  dataSource={user}
                  columns={[
                    {
                      title: '所属部门',
                      dataIndex: 'departmentName',
                      className: 'motor-user-detail__description-cell',
                      render: (_, row) =>
                        access.canDepartmentRead && row.departmentId ? (
                          <Button
                            type="link"
                            className="motor-user-detail__department-link"
                            aria-label={`查看${row.departmentName || '所属部门'}`}
                            onClick={() => {
                              onClose();
                              history.push(
                                `/system/departments?departmentId=${row.departmentId}`,
                              );
                            }}
                          >
                            <span className="motor-user-detail__value">
                              {row.departmentName || '查看所属部门'}
                            </span>
                            <ArrowRightOutlined aria-hidden />
                          </Button>
                        ) : (
                          <span className="motor-user-detail__value">
                            {row.departmentName || '未分配'}
                          </span>
                        ),
                    },
                    {
                      title: '岗位',
                      dataIndex: 'postId',
                      className: 'motor-user-detail__description-cell',
                      render: (_, row) => (
                        <span className="motor-user-detail__value">
                          {postOptions.find((item) => item.value === row.postId)
                            ?.label ||
                            (row.postId ? `岗位 #${row.postId}` : '未分配')}
                        </span>
                      ),
                    },
                  ]}
                />
              </DetailSection>

              <DetailSection
                title="角色与授权"
                icon={<SafetyCertificateOutlined />}
                extra={
                  <span className="motor-user-detail__section-meta">
                    {user.roleIds.length} 个已绑定角色
                  </span>
                }
              >
                {user.roleIds.length > 0 ? (
                  <ul className="motor-user-detail__roles">
                    {user.roleIds.map((roleId) => {
                      const status = getRoleStatus(roleId, roleOptions);
                      return (
                        <li key={roleId} className="motor-user-detail__role">
                          <span
                            className="motor-user-detail__role-icon"
                            aria-hidden
                          >
                            <UserOutlined />
                          </span>
                          <span className="motor-user-detail__role-name">
                            {getRoleLabel(roleId, roleOptions)}
                          </span>
                          <Tag
                            variant="filled"
                            color={status === 'active' ? 'blue' : undefined}
                            style={{ marginInlineEnd: 0, flexShrink: 0 }}
                          >
                            {status === 'active'
                              ? '启用'
                              : status === 'disabled'
                                ? '已停用'
                                : '状态未确认'}
                          </Tag>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="motor-user-detail__empty-roles">
                    尚未分配角色
                  </div>
                )}
                <p className="motor-user-detail__role-note">
                  <InfoCircleOutlined aria-hidden />
                  <span>角色停用后，其权限不再生效；已有绑定仍保留。</span>
                </p>
              </DetailSection>

              <section
                className="motor-user-detail__record"
                aria-label="账号记录，时间为北京时间"
              >
                <ClockCircleOutlined aria-hidden />
                <div className="motor-user-detail__record-content">
                  <span>
                    创建时间
                    <time dateTime={user.createdAt}>
                      {formatTime(user.createdAt)}
                    </time>
                  </span>
                  <span>
                    最近更新
                    <time dateTime={user.updatedAt}>
                      {formatTime(user.updatedAt)}
                    </time>
                  </span>
                  <span className="motor-user-detail__record-timezone">
                    北京时间
                  </span>
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </Drawer>
  );
}
