import {
  ApartmentOutlined,
  AppstoreOutlined,
  AuditOutlined,
  DeleteOutlined,
  EyeInvisibleOutlined,
  FileTextOutlined,
  FolderOutlined,
  LoginOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  SettingOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  ModalForm,
  PageContainer,
  ProForm,
  ProFormDigit,
  ProFormRadio,
  ProFormSelect,
  ProFormSwitch,
  ProFormText,
} from '@ant-design/pro-components';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { history, useAccess } from '@umijs/max';
import type { TreeDataNode } from 'antd';
import {
  Alert,
  App,
  Avatar,
  Button,
  Card,
  Dropdown,
  Empty,
  Form,
  Space,
  Tag,
  Typography,
  theme,
} from 'antd';
import { type Key, useEffect, useMemo, useState } from 'react';
import type { NavigationNode } from '@/services/motor/navigation';
import {
  descendants,
  getNavigationConfig,
  iconOptions,
  NavigationError,
  replaceNavigation,
  resetNavigation,
} from '@/services/motor/navigation';
import {
  CLIENT_MANIFEST_VERSION,
  routeManifest,
} from '../../../../config/routeManifest';
import { SystemTree, TreeNodeTitle, TreePanel } from '../components/SystemTree';
import styles from './index.module.less';

const icons: Record<string, React.ReactNode> = {
  setting: <SettingOutlined />,
  user: <UserOutlined />,
  team: <TeamOutlined />,
  apartment: <ApartmentOutlined />,
  safety: <SafetyCertificateOutlined />,
  appstore: <AppstoreOutlined />,
  audit: <AuditOutlined />,
  file: <FileTextOutlined />,
  login: <LoginOutlined />,
  folder: <FolderOutlined />,
};
type NodeForm = {
  title: string;
  icon: string | null;
  parentKey: string;
  sort: number;
  hidden: boolean;
  routeId?: string;
};
const sorted = (items: NavigationNode[]) =>
  [...items].sort((a, b) => a.sort - b.sort || a.key.localeCompare(b.key));
const treeBranchKeys = (nodes: TreeDataNode[]): Key[] =>
  nodes.flatMap((node) =>
    node.children?.length ? [node.key, ...treeBranchKeys(node.children)] : [],
  );

export default function Menus() {
  const access = useAccess();
  const { message, modal } = App.useApp();
  const { token } = theme.useToken();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<NodeForm>();
  const query = useQuery({
    queryKey: ['navigation-editor'],
    queryFn: getNavigationConfig,
  });
  const [items, setItems] = useState<NavigationNode[]>([]);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState('users');
  const [search, setSearch] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Key[]>();
  const [searchExpandedKeys, setSearchExpandedKeys] = useState<Key[]>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<NavigationError>();
  const [creating, setCreating] = useState<'group' | 'page'>();
  const [preview, setPreview] = useState(false);
  const node = items.find((n) => n.key === selected);
  const route =
    node?.kind === 'page'
      ? routeManifest.find((r) => r.routeId === node.routeId)
      : undefined;
  const manifestMismatch =
    query.data && query.data.activeManifestVersion !== CLIENT_MANIFEST_VERSION;
  const canEdit =
    access.canNavigationEdit &&
    query.isSuccess &&
    !query.isError &&
    !manifestMismatch;

  useEffect(() => {
    if (!query.data || dirty) return;
    setItems(structuredClone(query.data.config.items));
    setVersion(query.data.config.version);
    setSelected((current) =>
      query.data.config.items.some((item) => item.key === current)
        ? current
        : (query.data.config.items[0]?.key ?? ''),
    );
    setDirty(false);
  }, [query.data, dirty]);
  useEffect(() => {
    const current = items.find((n) => n.key === selected);
    if (current)
      form.setFieldsValue({
        ...current,
        parentKey: current.parentKey || '__root__',
        routeId: current.kind === 'page' ? current.routeId : undefined,
      });
  }, [selected, form, items]);
  useEffect(() => {
    if (!dirty) return;
    const before = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const unblock = history.block((transition) => {
      modal.confirm({
        title: '离开菜单编辑？',
        content: '当前导航草稿尚未保存。离开后将放弃本次修改。',
        okText: '放弃并离开',
        cancelText: '继续编辑',
        onOk: () => {
          unblock();
          transition.retry();
        },
      });
    });
    return unblock;
  }, [dirty, modal]);
  const update = (next: NavigationNode[]) => {
    setItems(next);
    setDirty(true);
    setError(undefined);
  };
  const parents = items.filter(
    (n) =>
      n.kind === 'group' &&
      n.key !== selected &&
      !descendants(items, selected).includes(n.key),
  );
  const availableRoutes = routeManifest.filter(
    (r) => !items.some((n) => n.kind === 'page' && n.routeId === r.routeId),
  );
  const buildTree = (
    parent: string | null,
    previewOnly = false,
  ): TreeDataNode[] =>
    sorted(
      items.filter(
        (n) => n.parentKey === parent && (!previewOnly || !n.hidden),
      ),
    )
      .map((n) => ({
        key: n.key,
        title: (
          <TreeNodeTitle
            label={n.title || '未命名'}
            count={
              n.kind === 'group'
                ? items.filter(
                    (item) =>
                      item.parentKey === n.key &&
                      (!previewOnly || !item.hidden),
                  ).length
                : undefined
            }
            status={
              n.hidden ? (
                <span className={styles.hiddenStatus}>
                  <EyeInvisibleOutlined />
                  隐藏
                </span>
              ) : undefined
            }
          />
        ),
        icon: icons[n.icon || 'folder'],
        children:
          n.kind === 'group' ? buildTree(n.key, previewOnly) : undefined,
      }))
      .filter((n) => !previewOnly || !n.children || n.children.length > 0);
  const treeData = useMemo(() => {
    if (!search.trim()) return buildTree(null);
    const matched = new Set(
      items.filter((n) => n.title.includes(search.trim())).map((n) => n.key),
    );
    const filter = (nodes: TreeDataNode[]): TreeDataNode[] =>
      nodes.flatMap((n) => {
        if (matched.has(String(n.key))) return [n];
        const children = n.children ? filter(n.children) : undefined;
        return children?.length ? [{ ...n, children }] : [];
      });
    return filter(buildTree(null));
  }, [items, search]);
  const isSearching = search.trim().length > 0;
  const allBranchKeys = items
    .filter((item) => item.kind === 'group')
    .map((item) => item.key);
  const visibleBranchKeys = treeBranchKeys(treeData);
  const setVisibleExpandedKeys = (keys: Key[]) => {
    if (isSearching) setSearchExpandedKeys(keys);
    else setExpandedKeys(keys);
  };
  const reload = async () => {
    setError(undefined);
    const latest = await query.refetch();
    if (latest.isSuccess) setDirty(false);
    else
      message.error(
        latest.error?.message || '重新加载导航失败，当前草稿已保留',
      );
  };
  const save = async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      await form.validateFields();
      const saved = await replaceNavigation({
        version,
        clientManifestVersion: CLIENT_MANIFEST_VERSION,
        items,
      });
      queryClient.setQueryData(['navigation-editor'], saved);
      await queryClient.invalidateQueries({ queryKey: ['navigation-runtime'] });
      setDirty(false);
      message.success(`导航配置已保存为版本 v${saved.config.version}`);
    } catch (e) {
      if (e instanceof NavigationError) setError(e);
      else message.error(e instanceof Error ? e.message : '请检查表单字段');
    } finally {
      setSaving(false);
    }
  };
  const remove = () => {
    if (!node || !canEdit) return;
    const children = descendants(items, node.key);
    modal.confirm({
      title: `移除「${node.title}」？`,
      content: children.length
        ? `将同时移除该分组及其 ${children.length} 个子节点的导航引用。页面与访问权限不会被删除。`
        : '只移除导航引用，不删除页面或访问权限。',
      okText: '移除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        const next = items.filter(
          (n) => n.key !== selected && !children.includes(n.key),
        );
        update(next);
        setSelected(next[0]?.key || '');
      },
    });
  };
  const restore = () =>
    modal.confirm({
      title: '恢复默认导航？',
      content: (
        <Space orientation="vertical">
          <span>当前草稿将替换为默认的 2 个分组与 7 个页面。</span>
          <span className="motor-secondary">
            默认分组：系统管理、审计中心。用户、部门、角色、权限、菜单、操作日志、登录日志均显示，原有显示名称与顺序将恢复。
          </span>
          <span>保存后生成新版本，不回退历史版本。</span>
        </Space>
      ),
      okText: '确认恢复',
      cancelText: '取消',
      onOk: async () => {
        try {
          const next = await resetNavigation(version);
          queryClient.setQueryData(['navigation-editor'], next);
          setDirty(false);
          void queryClient.invalidateQueries({
            queryKey: ['navigation-runtime'],
          });
          setSelected('users');
          setError(undefined);
          message.success('已恢复默认导航');
        } catch (e) {
          if (e instanceof NavigationError) setError(e);
          else message.error(e instanceof Error ? e.message : '恢复导航失败');
          throw e;
        }
      },
    });

  return (
    <PageContainer
      title="菜单管理"
      tags={
        <Tag color="gold" variant="filled">
          {version ? `当前版本 v${version}` : '读取配置中'}
        </Tag>
      }
      content="调整导航名称、分组与显示顺序。隐藏菜单不会收回访问权限。"
      extra={[
        <Button key="restore" disabled={!canEdit || saving} onClick={restore}>
          恢复默认
        </Button>,
        <Button
          key="save"
          aria-label="保存配置"
          type="primary"
          icon={<SaveOutlined />}
          loading={saving}
          disabled={!canEdit || !dirty}
          onClick={save}
        >
          保存配置
        </Button>,
      ]}
    >
      {manifestMismatch && (
        <Alert
          type="warning"
          showIcon
          title="前端与服务器的发布版本不一致"
          description="当前配置已保留，保存功能暂不可用。请更新到兼容的前端版本后重新编辑。"
          style={{ marginBottom: 24 }}
        />
      )}
      {error && (
        <Alert
          type={error.reason === 'conflict' ? 'warning' : 'error'}
          showIcon
          title={error.reason === 'conflict' ? '配置版本冲突' : '无法保存配置'}
          description={error.message}
          action={
            error.reason === 'conflict' ? (
              <Button
                onClick={() =>
                  modal.confirm({
                    title: '重新加载最新配置？',
                    content:
                      '这会放弃当前本地草稿，载入服务器新版本后重新编辑。',
                    onOk: reload,
                  })
                }
              >
                重新加载
              </Button>
            ) : undefined
          }
          style={{ marginBottom: 24 }}
        />
      )}
      {query.isError && query.data && (
        <Alert
          type="warning"
          showIcon
          title="导航配置暂未更新"
          description="当前资料和未保存的修改已保留，请重新加载获取最新配置。"
          action={
            <Button size="small" onClick={() => void query.refetch()}>
              重试读取
            </Button>
          }
          style={{ marginBottom: 24 }}
        />
      )}
      <div className={styles.layout}>
        <div className={styles.treeColumn}>
          <TreePanel
            title="导航结构"
            subtitle="选择节点，调整导航呈现"
            count={query.data ? items.length : undefined}
            loading={query.isPending}
            search={{
              value: search,
              onChange: (value) => {
                setSearch(value);
                setSearchExpandedKeys(undefined);
              },
              placeholder: '搜索菜单名称',
              label: '搜索菜单',
            }}
            onExpandAll={
              treeData.length
                ? () => setVisibleExpandedKeys(visibleBranchKeys)
                : undefined
            }
            onCollapseAll={
              treeData.length ? () => setVisibleExpandedKeys([]) : undefined
            }
            extra={
              <Dropdown
                menu={{
                  items: [
                    { key: 'group', label: '新增分组' },
                    {
                      key: 'page',
                      label: '添加已有页面',
                      disabled: availableRoutes.length === 0,
                    },
                  ],
                  onClick: ({ key }) => setCreating(key as 'group' | 'page'),
                }}
                disabled={!canEdit}
              >
                <Button
                  type="text"
                  icon={<PlusOutlined />}
                  aria-label="新增导航节点"
                />
              </Dropdown>
            }
            footer={
              <div className={styles.headerMeta}>
                <Tag variant="filled">v{version}</Tag>
                {dirty ? (
                  <Typography.Text type="warning">
                    有未保存的修改
                  </Typography.Text>
                ) : (
                  <Typography.Text type="secondary">
                    当前导航配置
                  </Typography.Text>
                )}
              </div>
            }
          >
            <div className={styles.treeWrap}>
              {query.isError && !query.data ? (
                <Alert
                  type="error"
                  showIcon
                  title="导航结构加载失败"
                  action={
                    <Button size="small" onClick={() => void query.refetch()}>
                      重新加载
                    </Button>
                  }
                />
              ) : treeData.length ? (
                <SystemTree
                  aria-label="菜单导航树"
                  selectedKeys={[selected]}
                  expandedKeys={
                    isSearching
                      ? (searchExpandedKeys ?? visibleBranchKeys)
                      : (expandedKeys ?? allBranchKeys)
                  }
                  onExpand={setVisibleExpandedKeys}
                  autoExpandParent={
                    isSearching && searchExpandedKeys === undefined
                  }
                  treeData={treeData}
                  onSelect={(keys) => {
                    if (keys[0]) setSelected(String(keys[0]));
                  }}
                />
              ) : (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={isSearching ? '没有匹配的导航' : '尚未配置导航'}
                />
              )}
            </div>
          </TreePanel>
        </div>
        <Card
          className={styles.content}
          title={preview ? '导航预览' : '节点设置'}
          loading={query.isPending}
          extra={
            <Space>
              <Button type="text" onClick={() => setPreview(!preview)}>
                {preview ? '返回设置' : '预览导航'}
              </Button>
              {node && !preview && (
                <Button
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  disabled={!canEdit}
                  onClick={remove}
                >
                  移除
                </Button>
              )}
            </Space>
          }
        >
          {preview ? (
            <>
              <Typography.Paragraph type="secondary">
                仅预览导航呈现。账号、退出和菜单修复入口固定保留。
              </Typography.Paragraph>
              <div
                className={styles.preview}
                style={{
                  background: token.colorFillQuaternary,
                  borderColor: token.colorBorderSecondary,
                  borderRadius: token.borderRadius,
                }}
              >
                <SystemTree
                  aria-label="导航预览树"
                  defaultExpandAll
                  treeData={buildTree(null, true)}
                />
              </div>
            </>
          ) : node ? (
            <>
              <div className={styles.nodeIdentity}>
                <Avatar
                  shape="square"
                  size={48}
                  icon={icons[node.icon || 'folder']}
                  style={{
                    background: token.colorPrimaryBg,
                    color: token.colorPrimary,
                    borderRadius: token.borderRadiusLG,
                  }}
                />
                <div className={styles.nodeCopy}>
                  <div className={styles.nodeHeading}>
                    <Typography.Text
                      strong
                      className={styles.nodeName}
                      style={{ fontSize: 18 }}
                    >
                      {node.title}
                    </Typography.Text>
                    <Tag
                      variant="filled"
                      color={node.kind === 'page' ? 'blue' : undefined}
                    >
                      {node.kind === 'page' ? '页面' : '分组'}
                    </Tag>
                    {node.hidden && (
                      <Tag icon={<EyeInvisibleOutlined />}>已隐藏</Tag>
                    )}
                  </div>
                  <Typography.Text type="secondary">
                    {node.kind === 'page'
                      ? '配置页面在导航中的名称与位置'
                      : '归集同类页面，建立清晰的导航层次'}
                  </Typography.Text>
                </div>
              </div>
              <ProForm<NodeForm>
                name={`motor-navigation-node-${selected}`}
                autoFocusFirstInput={false}
                form={form}
                layout="vertical"
                grid
                rowProps={{ gutter: 24 }}
                submitter={false}
                disabled={!canEdit}
                onValuesChange={(_, values) =>
                  update(
                    items.map((n) =>
                      n.key === selected
                        ? ({
                            ...n,
                            ...values,
                            parentKey:
                              values.parentKey === '__root__'
                                ? null
                                : values.parentKey,
                          } as NavigationNode)
                        : n,
                    ),
                  )
                }
              >
                <ProFormText
                  name="title"
                  label="显示名称"
                  colProps={{ xs: 24, md: 12 }}
                  rules={[
                    { required: true, message: '请输入显示名称' },
                    { max: 40 },
                  ]}
                  fieldProps={{ maxLength: 40 }}
                />
                <ProFormSelect
                  name="icon"
                  label="菜单图标"
                  colProps={{ xs: 24, md: 12 }}
                  options={iconOptions.map((value) => ({
                    value,
                    label: (
                      <Space>
                        {icons[value]}
                        <span>{value}</span>
                      </Space>
                    ),
                  }))}
                  fieldProps={{ allowClear: false }}
                />
                <ProFormSelect
                  name="parentKey"
                  label="所属分组"
                  colProps={{ xs: 24, md: 12 }}
                  options={[
                    { value: '__root__', label: '顶级导航' },
                    ...parents.map((p) => ({ value: p.key, label: p.title })),
                  ]}
                  fieldProps={{ allowClear: false }}
                />
                <ProFormDigit
                  name="sort"
                  label="显示顺序"
                  colProps={{ xs: 24, md: 12 }}
                  min={0}
                  max={9999}
                  fieldProps={{ precision: 0 }}
                  extra="数值越小，位置越靠前。"
                  rules={[{ required: true }]}
                />
                {node.kind === 'page' && (
                  <ProFormSelect
                    name="routeId"
                    label="关联页面"
                    colProps={{ span: 24 }}
                    options={routeManifest
                      .filter(
                        (r) =>
                          r.routeId === node.routeId ||
                          availableRoutes.includes(r),
                      )
                      .map((r) => ({
                        label: `${r.title} · ${r.routeId}`,
                        value: r.routeId,
                      }))}
                    fieldProps={{ allowClear: false }}
                    rules={[{ required: true }]}
                  />
                )}
                <ProFormSwitch
                  name="hidden"
                  label="隐藏导航"
                  colProps={{ span: 24 }}
                  extra="仅影响导航展示，已授权用户仍可通过页面地址访问。"
                />
              </ProForm>
              {route && (
                <dl
                  className={styles.metadata}
                  style={{ borderTopColor: token.colorBorderSecondary }}
                >
                  <dt>页面路径</dt>
                  <dd className="motor-code">{route.path}</dd>
                  <dt>访问权限</dt>
                  <dd className="motor-code">
                    {route.requiredPermissions.join(', ')}
                  </dd>
                  <dt>路由来源</dt>
                  <dd>
                    前端已注册页面
                    <span className="motor-secondary">
                      {' '}
                      · 路径与访问规则只读
                    </span>
                  </dd>
                </dl>
              )}
            </>
          ) : query.isError ? (
            <Typography.Paragraph type="secondary">
              重新加载导航结构后，可在这里查看和编辑节点资料。
            </Typography.Paragraph>
          ) : (
            <Empty description="选择一个导航节点开始编辑" />
          )}
        </Card>
      </div>
      <ModalForm<{
        kind: 'group' | 'page';
        title: string;
        routeId?: string;
        parentKey: string;
      }>
        key={creating || 'create'}
        name={`motor-navigation-create-${creating || 'node'}`}
        title={creating === 'group' ? '新增导航分组' : '添加已有页面'}
        width={480}
        open={Boolean(creating)}
        onOpenChange={(open) => {
          if (!open) setCreating(undefined);
        }}
        initialValues={{
          kind: creating,
          parentKey:
            node?.kind === 'group' ? selected : node?.parentKey || '__root__',
        }}
        modalProps={{ destroyOnHidden: true }}
        submitter={{
          searchConfig: { submitText: '加入草稿', resetText: '取消' },
        }}
        onFinish={async (values) => {
          if (!canEdit || !creating) return false;
          const next = {
            key: `node-${Date.now()}`,
            kind: creating,
            title: values.title,
            parentKey:
              values.parentKey === '__root__' ? null : values.parentKey,
            icon: creating === 'group' ? 'folder' : 'file',
            sort: 30,
            hidden: false,
            ...(creating === 'page' ? { routeId: values.routeId || '' } : {}),
          } as NavigationNode;
          update([...items, next]);
          setSelected(next.key);
          return true;
        }}
      >
        <ProFormRadio.Group
          name="kind"
          label="节点类型"
          disabled
          options={[
            { label: '分组', value: 'group' },
            { label: '已注册页面', value: 'page' },
          ]}
        />
        <ProFormText
          name="title"
          label="显示名称"
          rules={[{ required: true, message: '请输入名称' }, { max: 40 }]}
        />
        <ProFormSelect
          name="parentKey"
          label="所属分组"
          options={[
            { label: '顶级导航', value: '__root__' },
            ...items
              .filter((n) => n.kind === 'group')
              .map((n) => ({ label: n.title, value: n.key })),
          ]}
          rules={[{ required: true }]}
        />
        {creating === 'page' && (
          <ProFormSelect
            name="routeId"
            label="关联页面"
            options={availableRoutes.map((r) => ({
              label: r.title,
              value: r.routeId,
            }))}
            rules={[{ required: true }]}
          />
        )}
      </ModalForm>
    </PageContainer>
  );
}
