import { ProDescriptions } from '@ant-design/pro-components';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Drawer,
  Empty,
  Flex,
  Space,
  Tag,
  Typography,
} from 'antd';
import { type Key, useEffect, useMemo, useState } from 'react';
import {
  getPermissionCatalogue,
  permissionLeaves,
} from '@/services/motor/permissions';
import {
  getRole,
  type RoleDetail,
  setRolePermissions,
} from '@/services/motor/roles';
import {
  SystemTree,
  TreeNodeTitle,
  TreePanel,
} from '../../components/SystemTree';
import styles from '../index.less';

interface Props {
  roleId: number;
  canQuery: boolean;
  canEdit: boolean;
  canReadPermissions: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export default function RoleGrantDrawer({
  roleId,
  canQuery,
  canEdit,
  canReadPermissions,
  onClose,
  onSaved,
}: Props) {
  const { message, modal } = App.useApp();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Key[]>();
  const [searchExpandedKeys, setSearchExpandedKeys] = useState<Key[]>();
  const [snapshot, setSnapshot] = useState<RoleDetail>();
  const roleQuery = useQuery({
    queryKey: ['motor', 'roles', roleId],
    queryFn: () => getRole(roleId),
    enabled: canQuery,
    retry: false,
  });
  const directoryQuery = useQuery({
    queryKey: ['motor', 'permission-groups'],
    queryFn: getPermissionCatalogue,
    enabled: canReadPermissions,
    retry: false,
  });
  const latestRole = roleQuery.data;
  const role = snapshot;
  const catalogue = directoryQuery.data;
  const groups = catalogue?.groups ?? [];
  const permissionDirectoryKeys = catalogue?.directoryKeys ?? [];
  const leaves = useMemo(
    () => groups.flatMap((group) => group.permissions),
    [groups],
  );
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const visibleGroups = groups
    .map((group) => ({
      ...group,
      permissions: group.permissions.filter((permission) =>
        `${group.name} ${permission.name} ${permission.key} ${permission.description}`
          .toLocaleLowerCase()
          .includes(normalizedSearch),
      ),
    }))
    .filter((group) => group.permissions.length > 0);
  const visibleKeys = new Set(
    visibleGroups.flatMap((group) =>
      group.permissions.map((permission) => permission.key),
    ),
  );
  const visibleBranchKeys = visibleGroups.map((group) => group.key);
  const setVisibleExpandedKeys = (keys: Key[]) => {
    if (normalizedSearch) setSearchExpandedKeys(keys);
    else setExpandedKeys(keys);
  };
  const builtin = role?.builtin ?? false;
  const complete =
    !!role &&
    !!directoryQuery.data &&
    !roleQuery.isError &&
    !directoryQuery.isError;
  const unknown =
    role?.permissions.filter(
      (key) =>
        key !== '*' &&
        !permissionDirectoryKeys.includes(key) &&
        !leaves.some((leaf) => leaf.key === key),
    ) ?? [];
  const editable =
    complete &&
    canQuery &&
    canEdit &&
    canReadPermissions &&
    !builtin &&
    unknown.length === 0;
  const dirty = role
    ? JSON.stringify(permissionLeaves(role.permissions, catalogue)) !==
      JSON.stringify(permissionLeaves(selected, catalogue))
    : false;
  const preservedDirectoryKeys =
    role?.permissions.filter((key) =>
      permissionDirectoryKeys.some((directory) => directory === key),
    ) ?? [];
  const original = permissionLeaves(role?.permissions ?? [], catalogue);
  const added = selected.filter((key) => !original.includes(key));
  const removed = original.filter((key) => !selected.includes(key));
  const saveMutation = useMutation({
    mutationFn: (keys: string[]) => setRolePermissions(roleId, keys),
    retry: false,
  });
  const close = () => {
    if (saveMutation.isPending) return;
    if (!dirty) {
      onClose();
      return;
    }
    modal.confirm({
      title: '放弃本次授权修改？',
      content: '尚未保存的权限调整将被丢弃。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      onOk: onClose,
    });
  };
  const save = async () => {
    try {
      await saveMutation.mutateAsync([
        ...preservedDirectoryKeys,
        ...permissionLeaves(selected, catalogue),
      ]);
    } catch (error) {
      message.error(
        error instanceof Error
          ? error.message
          : '保存结果尚未确认，请核对后再试。',
      );
      return;
    }
    message.success('角色权限已保存');
    try {
      await queryClient.invalidateQueries({
        queryKey: ['motor', 'roles', roleId],
      });
    } catch {
      message.warning('授权已保存，详情暂未刷新，请重新打开查看。');
    }
    onSaved();
  };

  useEffect(() => {
    if (latestRole && catalogue && snapshot?.id !== latestRole.id) {
      setSnapshot(structuredClone(latestRole));
      setSelected(
        latestRole.builtin
          ? leaves.map((item) => item.key)
          : permissionLeaves(latestRole.permissions, catalogue),
      );
    }
  }, [latestRole, catalogue, leaves, snapshot?.id]);

  const treeData = visibleGroups.map((group) => ({
    key: group.key,
    title: (
      <TreeNodeTitle label={group.name} count={group.permissions.length} />
    ),
    children: group.permissions.map((permission) => ({
      key: permission.key,
      title: (
        <TreeNodeTitle
          label={permission.name}
          secondary={<span className={styles.grantCode}>{permission.key}</span>}
        />
      ),
    })),
  }));

  return (
    <Drawer
      title="角色授权"
      size={920}
      open
      destroyOnHidden
      loading={
        (canQuery && roleQuery.isPending) ||
        (canReadPermissions && directoryQuery.isPending)
      }
      mask={{ closable: !saveMutation.isPending }}
      closable={!saveMutation.isPending}
      keyboard={!saveMutation.isPending}
      onClose={close}
      extra={
        builtin ? <Tag>内置角色 · 只读</Tag> : <Tag color="blue">权限配置</Tag>
      }
      footer={
        <Flex justify="space-between" align="center" gap={12} wrap>
          <Typography.Text type="secondary">
            {builtin
              ? '内置角色具有系统全部权限'
              : `已选 ${selected.length} 项操作权限${dirty ? ` · 新增 ${added.length} / 移除 ${removed.length}` : ''}`}
          </Typography.Text>
          <Space>
            <Button
              aria-label="取消"
              onClick={close}
              disabled={saveMutation.isPending}
            >
              {editable ? '取消' : '关闭'}
            </Button>
            {editable && (
              <Button
                type="primary"
                aria-label="保存授权"
                loading={saveMutation.isPending}
                disabled={!dirty}
                onClick={() => {
                  if (selected.length === 0) {
                    modal.confirm({
                      title: '清空该角色的操作权限？',
                      content:
                        '角色绑定仍保留，但它将不再授予此页面管理范围内的操作权限。',
                      okText: '确认清空',
                      okButtonProps: { danger: true },
                      cancelText: '继续配置',
                      onOk: save,
                    });
                  } else void save();
                }}
              >
                保存授权
              </Button>
            )}
          </Space>
        </Flex>
      }
    >
      {!canQuery ||
      !canReadPermissions ||
      roleQuery.isError ||
      directoryQuery.isError ? (
        <Alert
          type="error"
          showIcon
          title="暂时无法配置授权"
          description="需要读取角色详情和权限目录。完整授权尚未确认，请重试或联系管理员。"
        />
      ) : complete && role ? (
        <>
          <ProDescriptions<RoleDetail>
            title={role.name}
            dataSource={role}
            column={2}
            size="small"
            columns={[
              { title: '角色标识', dataIndex: 'key', copyable: true },
              {
                title: '状态',
                dataIndex: 'status',
                valueEnum: {
                  active: { text: '启用', status: 'Success' },
                  disabled: { text: '停用', status: 'Default' },
                },
              },
            ]}
          />
          <Alert
            style={{ margin: '8px 0 24px' }}
            type={unknown.length ? 'warning' : 'info'}
            showIcon
            title={
              unknown.length
                ? '权限目录尚未覆盖该角色的完整授权，暂不能保存。'
                : builtin
                  ? '内置角色的权限由系统维护，以下展示一期管理范围。'
                  : '勾选具体操作后统一保存。修改将影响使用此角色的所有用户。'
            }
          />
          {preservedDirectoryKeys.length > 0 && (
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
              title="已保留原有目录权限"
              description={`${preservedDirectoryKeys.join('、')}。这些标识不自动授予子操作。`}
            />
          )}
          <div className={styles.grantLayout}>
            <TreePanel
              title="可分配权限"
              count={leaves.length}
              subtitle="按模块配置操作权限，调整后统一保存"
              search={{
                value: search,
                onChange: (value) => {
                  setSearch(value);
                  setSearchExpandedKeys(undefined);
                },
                placeholder: '搜索权限名称或标识',
              }}
              onExpandAll={
                treeData.length
                  ? () => setVisibleExpandedKeys(visibleBranchKeys)
                  : undefined
              }
              onCollapseAll={
                treeData.length ? () => setVisibleExpandedKeys([]) : undefined
              }
              footer={
                normalizedSearch
                  ? `当前显示 ${visibleKeys.size} 项操作。勾选分组仅调整可见项，其他已选权限保持不变。`
                  : '勾选分组可批量选择组内操作。新增与移除的权限将在保存后生效。'
              }
            >
              {treeData.length ? (
                <SystemTree
                  aria-label="可分配权限"
                  checkable
                  showIcon={false}
                  selectable={false}
                  expandedKeys={
                    normalizedSearch
                      ? (searchExpandedKeys ?? visibleBranchKeys)
                      : (expandedKeys ?? groups.map((group) => group.key))
                  }
                  onExpand={setVisibleExpandedKeys}
                  autoExpandParent={
                    !!normalizedSearch && searchExpandedKeys === undefined
                  }
                  disabled={!editable || saveMutation.isPending}
                  checkedKeys={selected}
                  treeData={treeData}
                  onCheck={(keys) => {
                    // Filtering changes visibility, never the permissions outside the result.
                    // Native cascading applies only to synthetic groups in the visible tree.
                    const checked = permissionLeaves(
                      Array.isArray(keys) ? keys : keys.checked,
                      catalogue,
                    );
                    setSelected([
                      ...selected.filter((key) => !visibleKeys.has(key)),
                      ...checked.filter((key) => visibleKeys.has(key)),
                    ]);
                  }}
                />
              ) : (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="没有匹配的权限"
                >
                  <Button size="small" onClick={() => setSearch('')}>
                    清除搜索
                  </Button>
                </Empty>
              )}
            </TreePanel>
            <Card
              title="已选权限"
              className={styles.grantSummary}
              extra={
                <Typography.Text type="secondary">
                  {selected.length} 项
                </Typography.Text>
              }
            >
              {selected.length ? (
                <Flex vertical gap={20}>
                  {groups
                    .filter((group) =>
                      group.permissions.some((permission) =>
                        selected.includes(permission.key),
                      ),
                    )
                    .map((group) => (
                      <div key={group.key}>
                        <Flex align="center" justify="space-between" gap={8}>
                          <Typography.Text strong>{group.name}</Typography.Text>
                          <Typography.Text type="secondary">
                            {
                              group.permissions.filter((permission) =>
                                selected.includes(permission.key),
                              ).length
                            }{' '}
                            / {group.permissions.length}
                          </Typography.Text>
                        </Flex>
                        <Flex wrap gap={8} style={{ marginTop: 10 }}>
                          {group.permissions
                            .filter((permission) =>
                              selected.includes(permission.key),
                            )
                            .map((permission) => (
                              <Tag
                                key={permission.key}
                                color={
                                  added.includes(permission.key)
                                    ? 'green'
                                    : undefined
                                }
                              >
                                {permission.name}
                                {added.includes(permission.key)
                                  ? ' · 新增'
                                  : ''}
                              </Tag>
                            ))}
                        </Flex>
                      </div>
                    ))}
                </Flex>
              ) : (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="尚未选择权限"
                />
              )}
              {removed.length > 0 && (
                <div className={styles.removedPermissions}>
                  <Typography.Text type="danger">
                    待移除 {removed.length} 项
                  </Typography.Text>
                  <Flex wrap gap={8} style={{ marginTop: 10 }}>
                    {leaves
                      .filter((permission) => removed.includes(permission.key))
                      .map((permission) => (
                        <Tag key={permission.key} color="red">
                          {permission.name}
                        </Tag>
                      ))}
                  </Flex>
                </div>
              )}
            </Card>
          </div>
        </>
      ) : null}
    </Drawer>
  );
}
