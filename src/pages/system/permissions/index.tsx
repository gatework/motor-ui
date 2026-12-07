import {
  ApartmentOutlined,
  AppstoreOutlined,
  AuditOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  type ActionType,
  PageContainer,
  type ProColumns,
  ProDescriptions,
  ProTable,
} from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import { history, useAccess } from '@umijs/max';
import {
  Alert,
  App,
  Avatar,
  Button,
  Card,
  Drawer,
  Empty,
  Flex,
  Input,
  Space,
  Tag,
  Typography,
  theme,
} from 'antd';
import { type Key, type ReactNode, useRef, useState } from 'react';
import {
  getPermissionCatalogue,
  type PermissionDomain,
  type PermissionRecord,
} from '@/services/motor/permissions';
import { SystemTree, TreeNodeTitle, TreePanel } from '../components/SystemTree';
import styles from './index.less';
import { type PermissionTableParams, requestPermissionTable } from './service';

const domainIcons: Record<string, ReactNode> = {
  users: <UserOutlined />,
  departments: <ApartmentOutlined />,
  roles: <TeamOutlined />,
  permissions: <SafetyCertificateOutlined />,
  audit: <AuditOutlined />,
};

export default function PermissionsPage() {
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const access = useAccess();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const catalogue = useQuery({
    queryKey: ['motor', 'permission-groups'],
    queryFn: getPermissionCatalogue,
  });
  const permissionGroups = catalogue.data?.groups ?? [];
  const permissions = catalogue.data?.permissions ?? [];
  const [domain, setDomain] = useState<PermissionDomain | undefined>('users');
  const [keyword, setKeyword] = useState('');
  const [scopeKeyword, setScopeKeyword] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Key[]>(['catalogue:all']);
  const [searchExpandedKeys, setSearchExpandedKeys] = useState<Key[]>();
  const isScopeSearching = scopeKeyword.trim().length > 0;
  const setVisibleExpandedKeys = (keys: Key[]) => {
    if (isScopeSearching) setSearchExpandedKeys(keys);
    else setExpandedKeys(keys);
  };
  const [detail, setDetail] = useState<PermissionRecord>();
  const group = permissionGroups.find((item) => item.domain === domain);
  const scopedPermissions = group?.permissions ?? permissions;
  const readCount = scopedPermissions.filter(
    (item) => item.action === 'read',
  ).length;
  const visibleGroups = permissionGroups.filter((item) =>
    `${item.name} ${item.domain} ${item.description}`
      .toLocaleLowerCase()
      .includes(scopeKeyword.trim().toLocaleLowerCase()),
  );
  const treeData = [
    {
      key: 'catalogue:all',
      title: <TreeNodeTitle label="全部权限" count={permissions.length} />,
      icon: <AppstoreOutlined />,
      children: visibleGroups.map((item) => ({
        key: item.domain,
        icon: domainIcons[item.domain] ?? <AppstoreOutlined />,
        title: (
          <TreeNodeTitle label={item.name} count={item.permissions.length} />
        ),
      })),
    },
  ];
  const columns: ProColumns<PermissionRecord>[] = [
    {
      title: '权限名称',
      dataIndex: 'name',
      width: 150,
      render: (_, record) => (
        <Button
          type="link"
          size="small"
          style={{ paddingInline: 0 }}
          onClick={() => setDetail(record)}
        >
          {record.name}
        </Button>
      ),
    },
    {
      title: '权限标识',
      dataIndex: 'key',
      width: 220,
      render: (_, record) => (
        <Typography.Text
          copyable={{ tooltips: ['复制权限标识', '权限标识已复制'] }}
          className={styles.permissionCode}
        >
          {record.key}
        </Typography.Text>
      ),
    },
    { title: '所属模块', dataIndex: 'domainName', width: 88 },
    {
      title: '操作类型',
      dataIndex: 'action',
      width: 90,
      render: (_, record) => (
        <Tag color={record.action === 'read' ? 'blue' : undefined}>
          {record.action === 'read' ? '查询' : '写入'}
        </Tag>
      ),
    },
    { title: '能力说明', dataIndex: 'description' },
  ];

  return (
    <PageContainer
      title="权限目录"
      content="查看系统权限标识与能力说明，在角色管理中分配授权。"
      extra={
        <Space>
          <Tag icon={<LockOutlined />}>只读目录</Tag>
          {access.canRoleRead && (
            <Button onClick={() => history.push('/system/roles')}>
              前往角色授权
            </Button>
          )}
        </Space>
      }
    >
      {catalogue.isError && (
        <Alert
          showIcon
          type="error"
          title="权限目录加载失败"
          description={catalogue.error.message}
          action={
            <Button onClick={() => void catalogue.refetch()}>重新加载</Button>
          }
        />
      )}
      <div className={styles.directoryLayout}>
        <div className={styles.scopeColumn}>
          <TreePanel
            title="功能模块"
            count={permissionGroups.length}
            subtitle="按功能模块浏览可用操作"
            search={{
              value: scopeKeyword,
              onChange: (value) => {
                setScopeKeyword(value);
                setSearchExpandedKeys(undefined);
              },
              label: '搜索功能模块',
              placeholder: '搜索功能模块',
            }}
            onExpandAll={
              visibleGroups.length
                ? () => setVisibleExpandedKeys(['catalogue:all'])
                : undefined
            }
            onCollapseAll={
              visibleGroups.length
                ? () => setVisibleExpandedKeys([])
                : undefined
            }
            footer="选择模块查看权限。目录分组用于归类，不代表已授予组内权限。"
          >
            {visibleGroups.length ? (
              <SystemTree
                aria-label="权限范围"
                selectedKeys={[domain || 'catalogue:all']}
                expandedKeys={
                  isScopeSearching
                    ? (searchExpandedKeys ?? ['catalogue:all'])
                    : expandedKeys
                }
                onExpand={setVisibleExpandedKeys}
                treeData={treeData}
                onSelect={(keys) => {
                  const next = keys[0];
                  if (!next) return;
                  setDomain(
                    next !== 'catalogue:all'
                      ? (next as PermissionDomain)
                      : undefined,
                  );
                  setKeyword('');
                  actionRef.current?.reset?.();
                }}
              />
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="没有匹配的模块"
              />
            )}
          </TreePanel>
        </div>
        <div className={styles.catalogue}>
          <Card styles={{ body: { padding: 24 } }}>
            <div className={styles.scopeOverview}>
              <Avatar
                shape="square"
                size={48}
                icon={
                  domain ? (
                    (domainIcons[domain] ?? <AppstoreOutlined />)
                  ) : (
                    <AppstoreOutlined />
                  )
                }
                style={{
                  background: token.colorPrimaryBg,
                  color: token.colorPrimary,
                }}
              />
              <div className={styles.scopeIdentity}>
                <Typography.Title level={4} style={{ margin: 0 }}>
                  {group?.name ?? '全部权限'}
                </Typography.Title>
                <Typography.Text type="secondary">
                  {group?.description ??
                    '浏览系统管理各模块的权限标识与操作能力'}
                </Typography.Text>
              </div>
              <div className={styles.scopeCounts}>
                <span>{scopedPermissions.length} 项权限</span>
                <Space size={4}>
                  <Tag color="blue">查询 {readCount}</Tag>
                  <Tag>写入 {scopedPermissions.length - readCount}</Tag>
                </Space>
              </div>
            </div>
          </Card>
          <ProTable<PermissionRecord, PermissionTableParams>
            actionRef={actionRef}
            rowKey="key"
            columns={columns}
            request={async (params) =>
              requestPermissionTable(
                params,
                (await catalogue.refetch({ throwOnError: true })).data
                  ?.permissions ?? [],
              )
            }
            params={{ domain, keyword }}
            headerTitle="操作权限"
            search={false}
            options={{
              density: true,
              reload: true,
              setting: true,
              fullScreen: false,
            }}
            toolBarRender={() => [
              <Input
                key="search"
                aria-label="搜索当前模块权限"
                placeholder="搜索名称、标识或说明"
                prefix={
                  <SearchOutlined
                    style={{ color: token.colorTextQuaternary }}
                  />
                }
                allowClear
                value={keyword}
                onChange={(event) => {
                  setKeyword(event.target.value);
                  actionRef.current?.reset?.();
                }}
                className={styles.permissionSearch}
              />,
            ]}
            pagination={{
              defaultPageSize: 20,
              showSizeChanger: false,
              showTotal: (total) => `共 ${total} 项权限`,
            }}
            scroll={{ x: 780 }}
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="没有匹配的权限，请调整搜索条件"
                />
              ),
            }}
            onRequestError={(error) =>
              message.error(error.message || '权限目录加载失败，请重试')
            }
          />
        </div>
      </div>
      <Drawer
        title="权限详情"
        open={!!detail}
        onClose={() => setDetail(undefined)}
        destroyOnHidden
        size={600}
        styles={{ body: { padding: 24, background: token.colorBgLayout } }}
        extra={<Tag icon={<LockOutlined />}>只读目录</Tag>}
        footer={
          <Flex justify="flex-end">
            <Button onClick={() => setDetail(undefined)}>关闭</Button>
          </Flex>
        }
      >
        {detail && (
          <div className={styles.detailContent}>
            <Card styles={{ body: { padding: 24 } }}>
              <div className={styles.detailIdentity}>
                <Avatar
                  shape="square"
                  size={48}
                  icon={domainIcons[detail.domain] ?? <AppstoreOutlined />}
                  style={{
                    background: token.colorPrimaryBg,
                    color: token.colorPrimary,
                  }}
                />
                <div>
                  <Typography.Title level={4} style={{ margin: '0 0 6px' }}>
                    {detail.name}
                  </Typography.Title>
                  <Space size={6} wrap>
                    <Typography.Text type="secondary">
                      {detail.domainName}
                    </Typography.Text>
                    <Tag color={detail.action === 'read' ? 'blue' : undefined}>
                      {detail.action === 'read' ? '查询权限' : '写入权限'}
                    </Tag>
                  </Space>
                </div>
              </div>
              <Typography.Paragraph
                type="secondary"
                style={{ margin: '20px 0 0' }}
              >
                {detail.description}
              </Typography.Paragraph>
            </Card>
            <Card title="权限信息" styles={{ body: { padding: 24 } }}>
              <div
                className={styles.detailCode}
                style={{
                  background: token.colorFillQuaternary,
                  borderColor: token.colorBorderSecondary,
                }}
              >
                <Typography.Text type="secondary">权限标识</Typography.Text>
                <Typography.Text
                  copyable={{ tooltips: ['复制权限标识', '权限标识已复制'] }}
                  className={styles.detailCodeValue}
                >
                  {detail.key}
                </Typography.Text>
              </div>
              <ProDescriptions<PermissionRecord>
                dataSource={detail}
                column={2}
                layout="vertical"
                size="small"
                columns={[
                  { title: '所属模块', dataIndex: 'domainName' },
                  {
                    title: '操作类型',
                    dataIndex: 'action',
                    valueEnum: { read: '查询', write: '写入' },
                  },
                ]}
              />
            </Card>
            <Alert
              type="info"
              showIcon
              title="通过角色分配权限"
              description="此目录用于查看系统支持的操作。调整用户权限时，请修改其绑定角色的授权。"
              action={
                access.canRoleRead ? (
                  <Button
                    size="small"
                    onClick={() => history.push('/system/roles')}
                  >
                    管理角色
                  </Button>
                ) : undefined
              }
            />
          </div>
        )}
      </Drawer>
    </PageContainer>
  );
}
