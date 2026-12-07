import {
  ApartmentOutlined,
  ArrowRightOutlined,
  DeleteOutlined,
  EditOutlined,
  MoreOutlined,
  PlusOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import {
  PageContainer,
  type ProColumns,
  ProDescriptions,
  ProTable,
} from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import { history, useAccess, useLocation } from '@umijs/max';
import {
  Alert,
  App,
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  Card,
  Dropdown,
  Empty,
  Modal,
  Result,
  Skeleton,
  Space,
  Tag,
  type TreeDataNode,
  Typography,
  theme,
} from 'antd';
import { type Key, useEffect, useRef, useState } from 'react';
import {
  type DepartmentNode,
  deleteDepartment,
  getDepartmentTree,
} from '@/services/motor/departments';
import { SystemTree, TreeNodeTitle, TreePanel } from '../components/SystemTree';
import DepartmentFormDrawer from './components/DepartmentFormDrawer';
import styles from './index.less';
import {
  departmentPath,
  filterDepartmentTree,
  flattenDepartments,
} from './service';

type Editor =
  | { kind: 'create'; parentId: number | null }
  | { kind: 'edit'; department: DepartmentNode };

export default function DepartmentsPage() {
  const access = useAccess();
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const location = useLocation();
  const parameters = new URLSearchParams(location.search);
  const initialId = Number(parameters.get('departmentId'));
  const [selectedId, setSelectedId] = useState(
    Number.isSafeInteger(initialId) && initialId > 0 ? initialId : 0,
  );
  const [keyword, setKeyword] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Key[]>();
  const [searchExpandedKeys, setSearchExpandedKeys] = useState<Key[]>();
  const [editor, setEditor] = useState<Editor>();
  const [deleting, setDeleting] = useState<DepartmentNode>();
  const [deletePending, setDeletePending] = useState(false);
  const deleteInFlight = useRef(false);
  const [deleteError, setDeleteError] = useState<string>();
  const [refreshWarning, setRefreshWarning] = useState(false);
  const editorOpened = useRef(false);
  const treeQuery = useQuery({
    queryKey: ['motor', 'departments', 'tree'],
    queryFn: getDepartmentTree,
    enabled: access.canDepartmentRead,
    retry: false,
  });
  const tree = treeQuery.data ?? [];
  const allDepartments = flattenDepartments(tree);
  const childCounts = new Map(
    allDepartments.map((node) => [node.id, node.children.length]),
  );
  const selected = selectedId
    ? allDepartments.find((node) => node.id === selectedId)
    : tree[0];
  const path = selected ? departmentPath(tree, selected.id) : [];
  const parent = path.length > 1 ? path.at(-2) : undefined;
  const filteredTree = filterDepartmentTree(tree, keyword);
  const isSearching = keyword.trim().length > 0;
  const visibleBranchKeys = flattenDepartments(filteredTree)
    .filter((node) => node.children.length > 0)
    .map((node) => node.id);
  const setVisibleExpandedKeys = (keys: Key[]) => {
    if (isSearching) setSearchExpandedKeys(keys);
    else setExpandedKeys(keys);
  };

  useEffect(() => {
    const id = Number(parameters.get('departmentId'));
    if (parameters.has('departmentId') && Number.isSafeInteger(id) && id > 0)
      setSelectedId(id);
  }, [parameters.get('departmentId')]);

  useEffect(() => {
    if (
      !editorOpened.current &&
      selected &&
      parameters.get('panel') === 'edit' &&
      access.canDepartmentEdit
    ) {
      editorOpened.current = true;
      setEditor({ kind: 'edit', department: selected });
    }
  }, [selected, parameters.get('panel'), access.canDepartmentEdit]);

  const chooseDepartment = (id: number) => {
    setSelectedId(id);
    const ancestors = departmentPath(tree, id).map((node) => node.id);
    setExpandedKeys((current) => [
      ...new Set([...(current ?? tree.map((node) => node.id)), ...ancestors]),
    ]);
    const search = new URLSearchParams(location.search);
    search.set('departmentId', String(id));
    search.delete('panel');
    history.replace({ pathname: location.pathname, search: search.toString() });
  };

  const refreshTree = async (id?: number) => {
    try {
      const refreshed = await treeQuery.refetch({ throwOnError: true });
      setRefreshWarning(false);
      if (id !== undefined) {
        setSelectedId(id);
        const ancestors = departmentPath(refreshed.data ?? [], id).map(
          (node) => node.id,
        );
        setExpandedKeys((current) => [
          ...new Set([
            ...(current ?? tree.map((node) => node.id)),
            ...ancestors,
          ]),
        ]);
      }
    } catch {
      // A completed write is never reclassified as a failed command or replayed.
      setRefreshWarning(true);
    }
  };

  const openDelete = (node: DepartmentNode) => {
    setDeleting(node);
    setDeleteError(undefined);
  };

  const showMembers = (id: number) => {
    // Preserve the selected department before navigating to its member list.
    const search = new URLSearchParams(location.search);
    search.set('departmentId', String(id));
    search.delete('panel');
    history.replace({ pathname: location.pathname, search: search.toString() });
    history.push(`/system/users?departmentId=${id}`);
  };

  const toTreeData = (nodes: DepartmentNode[]): TreeDataNode[] =>
    nodes.map((node) => ({
      key: node.id,
      icon: node.children.length ? <ApartmentOutlined /> : <TeamOutlined />,
      title: (
        <TreeNodeTitle
          label={node.name}
          count={childCounts.get(node.id) || undefined}
          status={node.status === 'disabled' ? '停用' : undefined}
        />
      ),
      children: toTreeData(node.children),
    }));

  const columns: ProColumns<DepartmentNode>[] = [
    {
      title: '部门名称',
      dataIndex: 'name',
      width: 180,
      render: (_, node) => (
        <Typography.Link onClick={() => chooseDepartment(node.id)}>
          {node.name}
        </Typography.Link>
      ),
    },
    { title: '负责人', dataIndex: 'leader', width: 100 },
    { title: '联系电话', dataIndex: 'phone', width: 174 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (_, node) => (
        <Badge
          status={node.status === 'active' ? 'success' : 'default'}
          text={node.status === 'active' ? '启用' : '停用'}
        />
      ),
    },
    {
      title: '排序',
      dataIndex: 'sort',
      width: 76,
      sorter: (a, b) => a.sort - b.sort,
    },
    {
      title: '操作',
      valueType: 'option',
      width: 126,
      fixed: 'right',
      render: (_, node) =>
        [
          <Typography.Link
            key="detail"
            onClick={() => chooseDepartment(node.id)}
          >
            查看
          </Typography.Link>,
          access.canDepartmentEdit && (
            <Typography.Link
              key="edit"
              onClick={() => setEditor({ kind: 'edit', department: node })}
            >
              编辑
            </Typography.Link>
          ),
        ].filter(Boolean),
    },
  ];

  if (!access.canDepartmentRead)
    return (
      <Result
        status="403"
        title="无权访问部门管理"
        subTitle="请联系管理员申请部门查看权限。"
      />
    );

  return (
    <PageContainer
      title="部门管理"
      content="维护组织结构与部门资料，明确成员的组织归属。"
      extra={
        access.canDepartmentCreate && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setEditor({ kind: 'create', parentId: null })}
          >
            新建部门
          </Button>
        )
      }
    >
      {refreshWarning && (
        <Alert
          style={{ marginBottom: 20 }}
          type="warning"
          showIcon
          title="操作已完成，组织结构尚未刷新"
          description="请刷新查看最新结果，无需再次提交。"
          action={
            <Button size="small" onClick={() => void refreshTree(selectedId)}>
              重新刷新
            </Button>
          }
        />
      )}
      {treeQuery.isError && treeQuery.data && !refreshWarning && (
        <Alert
          style={{ marginBottom: 24 }}
          type="warning"
          showIcon
          title="组织结构暂未更新"
          description="当前保留上次读取的资料，请重新加载获取最新结果。"
          action={
            <Button size="small" onClick={() => void treeQuery.refetch()}>
              重新加载
            </Button>
          }
        />
      )}
      {treeQuery.isPending ? (
        <Card>
          <Skeleton active paragraph={{ rows: 8 }} />
        </Card>
      ) : !treeQuery.data && treeQuery.isError ? (
        <Result
          status="error"
          title="部门资料加载失败"
          subTitle="暂时无法读取组织结构，请稍后重试。"
          extra={
            <Button onClick={() => void treeQuery.refetch()}>重新加载</Button>
          }
        />
      ) : (
        <div className={styles.layout}>
          <div className={styles.treeColumn}>
            <TreePanel
              title="组织结构"
              subtitle="按部门查看组织资料"
              count={allDepartments.length}
              search={{
                value: keyword,
                onChange: (value) => {
                  setKeyword(value);
                  setSearchExpandedKeys(undefined);
                },
                placeholder: '搜索部门名称',
                label: '搜索部门',
              }}
              onExpandAll={
                filteredTree.length
                  ? () => setVisibleExpandedKeys(visibleBranchKeys)
                  : undefined
              }
              onCollapseAll={
                filteredTree.length
                  ? () => setVisibleExpandedKeys([])
                  : undefined
              }
              footer="右侧数字为直属子部门数。选择部门查看资料与成员。"
            >
              <div className={styles.treeViewport}>
                {filteredTree.length ? (
                  <SystemTree
                    aria-label="部门组织树"
                    selectedKeys={selected ? [selected.id] : []}
                    expandedKeys={
                      isSearching
                        ? (searchExpandedKeys ?? visibleBranchKeys)
                        : (expandedKeys ?? tree.map((node) => node.id))
                    }
                    onExpand={setVisibleExpandedKeys}
                    autoExpandParent={
                      isSearching && searchExpandedKeys === undefined
                    }
                    treeData={toTreeData(filteredTree)}
                    onSelect={(keys) => {
                      if (keys[0] !== undefined)
                        chooseDepartment(Number(keys[0]));
                    }}
                  />
                ) : (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      isSearching ? '没有匹配的部门' : '尚未创建部门'
                    }
                  />
                )}
              </div>
            </TreePanel>
          </div>
          <div className={styles.content}>
            {selected ? (
              <>
                <Card>
                  <div className={styles.overviewHeader}>
                    <div className={styles.identity}>
                      <Avatar
                        shape="square"
                        size={48}
                        icon={<ApartmentOutlined />}
                        style={{
                          background: token.colorPrimaryBg,
                          color: token.colorPrimary,
                          borderRadius: token.borderRadiusLG,
                        }}
                      />
                      <div className={styles.identityText}>
                        <div className={styles.identityTitle}>
                          <Typography.Title
                            level={4}
                            className={styles.departmentName}
                            style={{ margin: 0 }}
                          >
                            {selected.name}
                          </Typography.Title>
                          <Tag
                            color={
                              selected.status === 'active'
                                ? 'success'
                                : 'default'
                            }
                          >
                            {selected.status === 'active' ? '启用' : '停用'}
                          </Tag>
                        </div>
                        <Breadcrumb
                          items={path.map((item) => ({ title: item.name }))}
                        />
                      </div>
                    </div>
                    <Space size={8}>
                      {access.canDepartmentEdit && (
                        <Button
                          icon={<EditOutlined />}
                          onClick={() =>
                            setEditor({ kind: 'edit', department: selected })
                          }
                        >
                          编辑
                        </Button>
                      )}
                      {access.canDepartmentRemove && (
                        <Dropdown
                          trigger={['click']}
                          menu={{
                            items: [
                              {
                                key: 'delete',
                                label: '删除部门',
                                icon: <DeleteOutlined />,
                                danger: true,
                              },
                            ],
                            onClick: () => openDelete(selected),
                          }}
                        >
                          <Button
                            aria-label="更多部门操作"
                            icon={<MoreOutlined />}
                          />
                        </Dropdown>
                      )}
                    </Space>
                  </div>
                  <ProDescriptions<DepartmentNode>
                    column={{ xs: 1, sm: 2, lg: 3 }}
                    dataSource={selected}
                    size="small"
                    columns={[
                      {
                        title: '上级部门',
                        render: () => parent?.name ?? '无（根部门）',
                      },
                      { title: '负责人', dataIndex: 'leader' },
                      { title: '显示排序', dataIndex: 'sort' },
                      { title: '联系电话', dataIndex: 'phone' },
                      {
                        title: '联系邮箱',
                        dataIndex: 'email',
                        span: 2,
                        copyable: !!selected.email,
                      },
                    ]}
                  />
                  <div
                    className={styles.overviewNote}
                    style={{
                      borderTop: `1px solid ${token.colorSplit}`,
                      color: token.colorTextSecondary,
                    }}
                  >
                    部门用于组织归属。成员的功能权限由其角色决定，停用部门不会停用所属账号。
                  </div>
                </Card>
                <div className={styles.tableViewport}>
                  <ProTable<DepartmentNode>
                    rowKey="id"
                    headerTitle={
                      <Space size={8}>
                        直属子部门<Tag>{selected.children.length}</Tag>
                      </Space>
                    }
                    columns={columns}
                    dataSource={selected.children}
                    pagination={false}
                    search={false}
                    options={false}
                    size="middle"
                    scroll={{ x: 746 }}
                    expandable={{ childrenColumnName: '__no_nested_rows__' }}
                    toolBarRender={() =>
                      access.canDepartmentCreate
                        ? [
                            <Button
                              key="create-child"
                              icon={<PlusOutlined />}
                              onClick={() =>
                                setEditor({
                                  kind: 'create',
                                  parentId: selected.id,
                                })
                              }
                            >
                              新增子部门
                            </Button>,
                          ]
                        : []
                    }
                    locale={{
                      emptyText: (
                        <Empty
                          image={Empty.PRESENTED_IMAGE_SIMPLE}
                          description="暂无直属子部门"
                        />
                      ),
                    }}
                  />
                </div>
                <Card styles={{ body: { padding: '20px 24px' } }}>
                  <div className={styles.memberHint}>
                    <div className={styles.memberCopy}>
                      <Avatar
                        icon={<TeamOutlined />}
                        style={{
                          color: token.colorTextSecondary,
                          background: token.colorFillTertiary,
                        }}
                      />
                      <div className={styles.memberText}>
                        <Typography.Text strong>部门成员</Typography.Text>
                        <Typography.Text type="secondary">
                          查看本部门及下级部门的用户，在用户管理中调整组织归属。
                        </Typography.Text>
                      </div>
                    </div>
                    {access.canUserRead ? (
                      <Button
                        icon={<ArrowRightOutlined />}
                        aria-label="查看成员"
                        iconPlacement="end"
                        onClick={() => showMembers(selected.id)}
                      >
                        查看成员
                      </Button>
                    ) : (
                      <Typography.Text type="secondary">
                        需用户查看权限
                      </Typography.Text>
                    )}
                  </div>
                </Card>
              </>
            ) : (
              <Card>
                <Empty description="创建第一个部门，开始搭建组织结构。" />
              </Card>
            )}
          </div>
        </div>
      )}
      {editor && (
        <DepartmentFormDrawer
          department={editor.kind === 'edit' ? editor.department : undefined}
          parentId={
            editor.kind === 'create'
              ? editor.parentId
              : editor.department.parentId
          }
          tree={tree}
          canSave={
            editor.kind === 'edit'
              ? access.canDepartmentEdit
              : access.canDepartmentCreate
          }
          onClose={() => setEditor(undefined)}
          onSaved={async (id, moved) => {
            message.success(
              moved
                ? '部门及下级部门已移动'
                : editor.kind === 'edit'
                  ? '部门资料已保存'
                  : '部门已创建',
            );
            await refreshTree(id);
          }}
        />
      )}
      <Modal
        open={!!deleting}
        title="删除部门"
        okText="确认删除"
        cancelText="取消"
        okButtonProps={{
          danger: true,
          disabled: !!deleteError || !access.canDepartmentRemove,
        }}
        confirmLoading={deletePending}
        cancelButtonProps={{ disabled: deletePending }}
        closable={!deletePending}
        mask={{ closable: !deletePending }}
        keyboard={!deletePending}
        onCancel={() => {
          if (!deleteInFlight.current) setDeleting(undefined);
        }}
        onOk={async () => {
          if (
            !deleting ||
            deleteInFlight.current ||
            !access.canDepartmentRemove
          )
            return;
          deleteInFlight.current = true;
          setDeletePending(true);
          const target = deleting;
          try {
            await deleteDepartment(target.id);
          } catch (failure) {
            setDeleteError(
              failure instanceof Error
                ? failure.message
                : '删除结果尚未确认，请核对后重试。',
            );
            setDeletePending(false);
            deleteInFlight.current = false;
            return;
          }
          message.success('部门已删除');
          setDeleting(undefined);
          await refreshTree(target.parentId ?? undefined);
          setDeletePending(false);
          deleteInFlight.current = false;
        }}
      >
        <div className={styles.deleteBody}>
          <Typography.Text>
            确认删除「{deleting?.name}」？仅无子部门且无成员的部门可以删除。
          </Typography.Text>
          {deleteError && (
            <Alert
              type="error"
              showIcon
              title="暂时无法删除"
              description={deleteError}
            />
          )}
          {deleteError && deleting && (
            <Space wrap>
              {!!deleting.children.length && (
                <Button
                  onClick={() => {
                    chooseDepartment(deleting.id);
                    setDeleting(undefined);
                  }}
                >
                  查看子部门
                </Button>
              )}
              {access.canUserRead && (
                <Button
                  onClick={() => {
                    setDeleting(undefined);
                    showMembers(deleting.id);
                  }}
                >
                  查看成员
                </Button>
              )}
            </Space>
          )}
        </div>
      </Modal>
    </PageContainer>
  );
}
