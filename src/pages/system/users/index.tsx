import {
  ApartmentOutlined,
  MoreOutlined,
  PlusOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ModalForm, PageContainer, ProTable } from '@ant-design/pro-components';
import { useQueryClient } from '@tanstack/react-query';
import { history, useAccess, useLocation, useModel } from '@umijs/max';
import {
  Alert,
  App,
  Avatar,
  Button,
  Dropdown,
  Space,
  Tag,
  Typography,
  theme,
} from 'antd';
import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import PasswordFields from '@/components/PasswordFields';
import { getRoleLabel, getRoleStatus } from '@/services/motor/roles';
import type { UserRecord } from '@/services/motor/users';
import {
  deleteUsers,
  getUser,
  resetPassword,
  setUserStatus,
} from '@/services/motor/users';
import UserDetailDrawer from './components/UserDetailDrawer';
import UserEditor from './components/UserEditor';
import { useUserOptions } from './options';
import { queryUsersForTable } from './service';

export default function Users() {
  const { token } = theme.useToken();
  const actionRef = useRef<ActionType>(undefined);
  const queryClient = useQueryClient();
  const { message, modal } = App.useApp();
  const access = useAccess();
  const { initialState } = useModel('@@initialState');
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const departmentValue = Number(searchParams.get('departmentId'));
  const departmentId =
    Number.isSafeInteger(departmentValue) && departmentValue > 0
      ? departmentValue
      : undefined;
  const { departmentOptions: departmentChoices, roleOptions } = useUserOptions(
    true,
    false,
  );
  const departmentLabel = departmentChoices.find(
    (option) => option.value === departmentId,
  )?.label;
  const actorId = initialState?.currentUser?.id ?? 0;
  const requestedId = Number(searchParams.get('id'));
  const validId = Number.isSafeInteger(requestedId) && requestedId > 0;
  const [editing, setEditing] = useState<{ id?: number } | undefined>(() =>
    access.canUserEdit &&
    access.canUserQuery &&
    validId &&
    searchParams.get('panel') === 'edit'
      ? { id: requestedId }
      : undefined,
  );
  const [resetting, setResetting] = useState<UserRecord>();
  const [detailId, setDetailId] = useState<number | undefined>(() =>
    access.canUserQuery && validId && searchParams.get('panel') === 'detail'
      ? requestedId
      : undefined,
  );
  const [selected, setSelected] = useState<React.Key[]>([]);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (
      params.get('panel') !== 'reset' ||
      !access.canUserReset ||
      !access.canUserQuery ||
      !validId ||
      requestedId === actorId
    )
      return;
    let active = true;
    void getUser(requestedId)
      .then((user) => {
        if (active) setResetting(user);
      })
      .catch(() => message.error('无法读取目标账号，请重新选择'));
    return () => {
      active = false;
    };
  }, [
    location.search,
    access.canUserReset,
    access.canUserQuery,
    validId,
    requestedId,
    actorId,
    message,
  ]);
  const reload = async () => {
    await actionRef.current?.reload();
    await queryClient.invalidateQueries({ queryKey: ['user-detail'] });
  };
  const protectedRow = (row: UserRecord) =>
    row.id === actorId || row.username === 'admin';
  const remove = (ids: number[]) =>
    modal.confirm({
      title: ids.length > 1 ? `删除 ${ids.length} 个用户？` : '删除该用户？',
      content: '删除后账号无法继续使用，此操作不可恢复。',
      okText: '删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteUsers(ids);
          setSelected([]);
          await reload();
          message.success('用户已删除');
        } catch (e) {
          message.error(e instanceof Error ? e.message : '删除失败');
          throw e;
        }
      },
    });
  const columns: ProColumns<UserRecord>[] = [
    {
      title: '关键词',
      dataIndex: 'keyword',
      hideInTable: true,
      fieldProps: { placeholder: '用户名、姓名、电话' },
    },
    {
      title: '所属部门',
      dataIndex: 'departmentId',
      hideInTable: true,
      valueType: 'select',
      fieldProps: {
        options: departmentChoices.map(({ value, label }) => ({
          value,
          label,
        })),
        placeholder: '请选择部门',
        showSearch: true,
        optionFilterProp: 'label',
      },
    },
    {
      title: '用户',
      dataIndex: 'name',
      search: false,
      width: 175,
      render: (_, row) => (
        <div className="motor-inline-avatar">
          <Avatar
            size={32}
            style={{
              backgroundColor:
                row.id === 1 ? token.colorPrimaryBg : token.colorFillTertiary,
              color:
                row.id === 1 ? token.colorPrimary : token.colorTextSecondary,
            }}
          >
            {row.name.slice(-1)}
          </Avatar>
          <div className="motor-field-stack">
            <Space size={6}>
              {access.canUserQuery ? (
                <Button
                  type="link"
                  size="small"
                  style={{ padding: 0, height: 'auto' }}
                  onClick={() => setDetailId(row.id)}
                >
                  {row.name || row.username}
                </Button>
              ) : (
                <span>{row.name || row.username}</span>
              )}
              {row.id === actorId && (
                <Tag variant="filled" color="blue">
                  本人
                </Tag>
              )}
            </Space>
            <span className="motor-field-meta motor-mono">{row.username}</span>
          </div>
        </div>
      ),
    },
    {
      title: '所属部门',
      dataIndex: 'departmentName',
      search: false,
      width: 130,
      render: (_, row) =>
        access.canDepartmentRead && row.departmentId ? (
          <Button
            type="link"
            size="small"
            style={{ paddingInline: 0 }}
            onClick={() =>
              history.push(
                `/system/departments?departmentId=${row.departmentId}`,
              )
            }
          >
            {row.departmentName}
          </Button>
        ) : (
          row.departmentName || '未分配'
        ),
    },
    {
      title: '角色',
      dataIndex: 'roleIds',
      search: false,
      width: 180,
      render: (_, row) => (
        <Space size={[4, 4]} wrap>
          {row.roleIds.map((id) => (
            <Tag key={id} variant="filled">
              {getRoleLabel(id, roleOptions)}
              {getRoleStatus(id, roleOptions) === 'disabled' ? ' · 停用' : ''}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: '联系方式',
      dataIndex: 'phone',
      search: false,
      width: 200,
      render: (_, row) => (
        <div className="motor-field-stack">
          <span>{row.phone || '未填写电话'}</span>
          <Typography.Text
            type="secondary"
            style={{ fontSize: 12, maxWidth: 184 }}
            ellipsis={{ tooltip: row.email }}
          >
            {row.email || '未填写邮箱'}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      valueType: 'select',
      width: 90,
      valueEnum: {
        active: { text: '启用', status: 'Success' },
        disabled: { text: '停用', status: 'Default' },
      },
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      search: false,
      width: 155,
      renderText: (value: string) =>
        dayjs(value).utcOffset(8).format('YYYY-MM-DD HH:mm'),
    },
    {
      title: '操作',
      valueType: 'option',
      width: 110,
      fixed: 'right',
      render: (_, row) => [
        <Button
          type="link"
          size="small"
          key="edit"
          disabled={!access.canUserEdit || !access.canUserQuery}
          onClick={() => setEditing({ id: row.id })}
        >
          编辑
        </Button>,
        <Dropdown
          key="more"
          trigger={['click']}
          menu={{
            items: [
              {
                key: row.id === actorId ? 'self-password' : 'password',
                label: row.id === actorId ? '修改我的密码' : '重置密码',
                disabled: row.id !== actorId && !access.canUserReset,
              },
              {
                key: 'status',
                label: row.status === 'active' ? '停用账号' : '启用账号',
                disabled: !access.canUserEdit || protectedRow(row),
              },
              { type: 'divider' },
              {
                key: 'delete',
                label: '删除用户',
                danger: true,
                disabled: !access.canUserRemove || protectedRow(row),
              },
            ],
            onClick: ({ key }) => {
              if (key === 'self-password')
                history.push('/account/settings?tab=security&panel=password');
              if (key === 'password') setResetting(row);
              if (key === 'delete') remove([row.id]);
              if (key === 'status')
                modal.confirm({
                  title:
                    row.status === 'active'
                      ? `停用 ${row.name} 的账号？`
                      : `启用 ${row.name} 的账号？`,
                  content:
                    row.status === 'active'
                      ? '停用后将无法继续访问平台。'
                      : '启用后可根据分配的角色访问平台。',
                  onOk: async () => {
                    await setUserStatus(
                      row.id,
                      row.status === 'active' ? 'disabled' : 'active',
                    );
                    await reload();
                    message.success('账号状态已更新');
                  },
                });
            },
          }}
        >
          <Button
            type="text"
            size="small"
            icon={<MoreOutlined />}
            aria-label={`${row.name}的更多操作`}
          />
        </Dropdown>,
      ],
    },
  ];
  return (
    <PageContainer
      title="用户管理"
      content="管理平台账号、组织归属和角色分配。"
      extra={
        <Space wrap>
          {access.canDepartmentRead && (
            <Button
              icon={<ApartmentOutlined />}
              onClick={() =>
                history.push(
                  departmentId
                    ? `/system/departments?departmentId=${departmentId}`
                    : '/system/departments',
                )
              }
            >
              {departmentId
                ? `返回${departmentLabel || '部门详情'}`
                : '部门视图'}
            </Button>
          )}
          {access.canRoleRead && (
            <Button
              icon={<TeamOutlined />}
              onClick={() => history.push('/system/roles')}
            >
              角色管理
            </Button>
          )}
        </Space>
      }
    >
      <ProTable<UserRecord>
        key={departmentId ?? 'all-users'}
        headerTitle="用户列表"
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        request={queryUsersForTable}
        form={{ name: 'motor-users-search', initialValues: { departmentId } }}
        onReset={() => {
          const next = new URLSearchParams(location.search);
          next.delete('departmentId');
          history.replace({
            pathname: location.pathname,
            search: next.size ? `?${next}` : '',
          });
        }}
        search={{
          labelWidth: 64,
          span: { xs: 24, sm: 12, md: 8, lg: 6, xl: 6, xxl: 6 },
          defaultCollapsed: false,
          collapseRender: false,
        }}
        pagination={{
          defaultPageSize: 20,
          showSizeChanger: true,
          showTotal: (total) => `共 ${total} 条`,
        }}
        rowSelection={{
          selectedRowKeys: selected,
          onChange: setSelected,
          getCheckboxProps: (row) => ({
            disabled: protectedRow(row) || !access.canUserRemove,
          }),
        }}
        tableAlertOptionRender={() => (
          <Button
            type="link"
            danger
            onClick={() => remove(selected.map(Number))}
          >
            批量删除
          </Button>
        )}
        scroll={{ x: 1120 }}
        toolBarRender={() => [
          <Button
            key="create"
            type="primary"
            icon={<PlusOutlined />}
            disabled={!access.canUserCreate}
            onClick={() => setEditing({})}
          >
            新建用户
          </Button>,
        ]}
      />
      <UserEditor
        open={Boolean(editing)}
        id={editing?.id}
        actorId={actorId}
        onClose={() => setEditing(undefined)}
        onSaved={reload}
      />
      {detailId !== undefined && (
        <UserDetailDrawer
          id={detailId}
          onClose={() => setDetailId(undefined)}
          onEdit={
            access.canUserEdit
              ? () => {
                  setEditing({ id: detailId });
                  setDetailId(undefined);
                }
              : undefined
          }
        />
      )}
      <ModalForm<{ password: string; confirmation: string }>
        key={resetting?.id || 'password'}
        name="motor-admin-reset-password"
        title={`重置密码${resetting ? ` · ${resetting.name}` : ''}`}
        width={480}
        open={Boolean(resetting)}
        onOpenChange={(open) => {
          if (!open) setResetting(undefined);
        }}
        modalProps={{ destroyOnHidden: true, mask: { closable: false } }}
        submitter={{
          searchConfig: { submitText: '重置密码', resetText: '取消' },
          submitButtonProps: { 'aria-label': '重置密码' },
        }}
        onFinish={async (values) => {
          if (!resetting) return false;
          try {
            await resetPassword(resetting.id, values.password);
            message.success('密码已重置，该用户原有登录将失效');
            return true;
          } catch (e) {
            message.error(e instanceof Error ? e.message : '重置失败');
            return false;
          }
        }}
      >
        <Alert
          type="warning"
          showIcon
          title="重置后，该用户所有现有会话将失效"
          description="请先确认账号持有人身份，并通过已约定的安全方式交付新密码。"
          style={{ marginBottom: 24 }}
        />
        <Typography.Paragraph type="secondary">
          目标账号：{resetting?.name}（{resetting?.username}）
        </Typography.Paragraph>
        <PasswordFields passwordName="password" size="medium" />
      </ModalForm>
    </PageContainer>
  );
}
