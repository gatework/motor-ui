import {
  PlusOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import {
  type ActionType,
  PageContainer,
  type ProColumns,
  ProTable,
} from '@ant-design/pro-components';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { history, useAccess, useLocation } from '@umijs/max';
import {
  App,
  Avatar,
  Button,
  Space,
  Tag,
  Tooltip,
  Typography,
  theme,
} from 'antd';
import dayjs from 'dayjs';
import { type Key, useRef, useState } from 'react';
import { deleteRoles, type RoleRecord } from '@/services/motor/roles';
import RoleFormModal from './components/RoleFormModal';
import RoleGrantDrawer from './components/RoleGrantDrawer';
import styles from './index.less';
import { type RoleTableParams, requestRoleTable } from './service';

export default function RolesPage() {
  const { token } = theme.useToken();
  const { message, modal } = App.useApp();
  const access = useAccess();
  const location = useLocation();
  const queryClient = useQueryClient();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([]);
  const params = new URLSearchParams(location.search);
  const panel = params.get('panel');
  const roleId = Number(params.get('id'));
  const canQuery = Boolean(access.canRoleQuery);
  const canEdit = Boolean(access.canRoleEdit);
  const canCreate = Boolean(access.canRoleCreate);
  const canRemove = Boolean(access.canRoleRemove);
  const canReadPermissions = Boolean(access.canPermissionRead);
  const deleteMutation = useMutation({ mutationFn: deleteRoles, retry: false });

  const showPanel = (kind?: string, id?: number) => {
    const next = new URLSearchParams(location.search);
    if (kind) next.set('panel', kind);
    else next.delete('panel');
    if (id) next.set('id', String(id));
    else next.delete('id');
    history.replace({
      pathname: location.pathname,
      search: next.toString() ? `?${next}` : '',
    });
  };

  const remove = (ids: number[], label: string) =>
    modal.confirm({
      title: `删除${label}？`,
      content: '删除后，相关用户将失去该角色及其授权。此操作不可恢复。',
      okText: '确认删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await deleteMutation.mutateAsync({ ids });
          setSelectedRowKeys([]);
          await queryClient.invalidateQueries({ queryKey: ['roles-options'] });
          await queryClient.invalidateQueries({ queryKey: ['motor', 'roles'] });
          await actionRef.current?.reloadAndRest?.();
          message.success('角色已删除');
        } catch (error) {
          message.error(
            error instanceof Error
              ? error.message
              : '删除结果尚未确认，请核对后再试。',
          );
          throw error;
        }
      },
    });

  const columns: ProColumns<RoleRecord>[] = [
    {
      title: '关键词',
      dataIndex: 'keyword',
      hideInTable: true,
      fieldProps: { placeholder: '角色名称 / 角色标识' },
    },
    {
      title: '角色名称',
      dataIndex: 'name',
      search: false,
      width: 250,
      render: (_, row) => (
        <Space size={12} align="center">
          <Avatar
            shape="square"
            size={34}
            icon={
              row.builtin ? <SafetyCertificateOutlined /> : <TeamOutlined />
            }
            style={{
              background: row.builtin
                ? token.colorPrimaryBg
                : token.colorFillTertiary,
              color: row.builtin
                ? token.colorPrimary
                : token.colorTextSecondary,
              flexShrink: 0,
            }}
          />
          <div className={styles.roleName}>
            {canQuery && canReadPermissions ? (
              <Button
                type="link"
                size="small"
                style={{ padding: 0, height: 'auto', textAlign: 'start' }}
                onClick={() => showPanel('grants', row.id)}
              >
                {row.name}
              </Button>
            ) : (
              <Typography.Text strong>{row.name}</Typography.Text>
            )}
            <Typography.Text type="secondary" className={styles.roleKey}>
              {row.key}
            </Typography.Text>
          </div>
        </Space>
      ),
    },
    {
      title: '类型',
      dataIndex: 'builtin',
      search: false,
      width: 100,
      render: (_, row) => (
        <Tag color={row.builtin ? 'blue' : undefined}>
          {row.builtin ? '系统内置' : '自定义'}
        </Tag>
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
    { title: '排序', dataIndex: 'sort', search: false, width: 72 },
    { title: '职责说明', dataIndex: 'remark', search: false, ellipsis: true },
    {
      title: '更新时间',
      dataIndex: 'updatedAt',
      search: false,
      width: 162,
      renderText: (value: string) =>
        dayjs(value).utcOffset(8).format('YYYY-MM-DD HH:mm'),
    },
    {
      title: '操作',
      valueType: 'option',
      key: 'option',
      width: 190,
      fixed: 'right',
      render: (_, row) => [
        canEdit && (
          <Button
            key="edit"
            type="link"
            size="small"
            disabled={!canQuery}
            onClick={() => showPanel('edit', row.id)}
          >
            编辑
          </Button>
        ),
        <Button
          key="grants"
          type="link"
          size="small"
          disabled={!canQuery || !canReadPermissions}
          onClick={() => showPanel('grants', row.id)}
        >
          {row.builtin || !canEdit ? '查看权限' : '授权'}
        </Button>,
        canRemove && (
          <Tooltip
            key="delete"
            title={row.builtin ? '内置角色不可删除' : undefined}
          >
            <Button
              type="link"
              danger
              size="small"
              disabled={row.builtin}
              onClick={() => remove([row.id], `角色“${row.name}”`)}
            >
              删除
            </Button>
          </Tooltip>
        ),
      ],
    },
  ];

  return (
    <PageContainer
      title="角色管理"
      content="按职责配置角色与权限，统一管理系统访问范围。"
      extra={
        canReadPermissions ? (
          <Button
            icon={<SafetyCertificateOutlined />}
            onClick={() => history.push('/system/permissions')}
          >
            查看权限目录
          </Button>
        ) : undefined
      }
    >
      <ProTable<RoleRecord, RoleTableParams>
        actionRef={actionRef}
        rowKey="id"
        columns={columns}
        request={requestRoleTable}
        headerTitle="角色列表"
        form={{ name: 'motor-roles-search' }}
        search={{
          labelWidth: 'auto',
          defaultCollapsed: false,
          collapseRender: false,
          span: { xs: 24, sm: 12, md: 8, lg: 8, xl: 8, xxl: 8 },
        }}
        options={{
          density: true,
          fullScreen: false,
          reload: true,
          setting: true,
        }}
        pagination={{
          defaultPageSize: 20,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50, 100],
          showTotal: (total) => `共 ${total} 个角色`,
        }}
        scroll={{ x: 1050 }}
        rowSelection={
          canRemove
            ? {
                selectedRowKeys,
                onChange: setSelectedRowKeys,
                getCheckboxProps: (row) => ({ disabled: row.builtin }),
              }
            : false
        }
        tableAlertOptionRender={() => (
          <Space>
            <Button
              type="link"
              danger
              onClick={() =>
                remove(
                  selectedRowKeys.map(Number),
                  `选中的 ${selectedRowKeys.length} 个角色`,
                )
              }
            >
              批量删除
            </Button>
            <Button type="link" onClick={() => setSelectedRowKeys([])}>
              取消选择
            </Button>
          </Space>
        )}
        toolBarRender={() =>
          canCreate
            ? [
                <Button
                  key="create"
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => showPanel('new')}
                >
                  新建角色
                </Button>,
              ]
            : []
        }
        onRequestError={(error) =>
          message.error(error.message || '角色列表加载失败，请重试')
        }
      />
      {((panel === 'edit' && roleId > 0 && canQuery && canEdit) ||
        (panel === 'new' && canCreate)) && (
        <RoleFormModal
          roleId={panel === 'edit' ? roleId : undefined}
          canQuery={canQuery}
          canSave={panel === 'new' ? canCreate : canEdit}
          onClose={() => showPanel()}
          onSaved={() => {
            showPanel();
            actionRef.current?.reload();
          }}
        />
      )}
      {panel === 'grants' && roleId > 0 && canQuery && (
        <RoleGrantDrawer
          roleId={roleId}
          canQuery={canQuery}
          canEdit={canEdit}
          canReadPermissions={canReadPermissions}
          onClose={() => showPanel()}
          onSaved={() => {
            showPanel();
            actionRef.current?.reload();
          }}
        />
      )}
    </PageContainer>
  );
}
