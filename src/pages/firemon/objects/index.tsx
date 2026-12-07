import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import {
  type ProColumns,
  type ProFormInstance,
  ProTable,
} from '@ant-design/pro-components';
import { history, useLocation } from '@umijs/max';
import {
  Alert,
  Button,
  Card,
  Result,
  Space,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { useEffect, useRef, useState } from 'react';
import {
  getObjectCatalogMatches,
  listObjects,
  objects,
  objectTypes,
} from '@/services/motor/firemon/object-catalog';
import type { FirewallObject } from '@/services/motor/firemon/types';
import CopyAction from '../components/CopyAction';
import FiremonPage from '../components/FiremonPage';
import MemberDrawer from '../components/MemberDrawer';
import {
  NetworkCatalogTable,
  NetworkObjectInspector,
} from '../components/NetworkCatalog';
import ObjectCopyActions from '../components/ObjectCopyActions';
import ObjectExportButton from '../components/ObjectExportButton';
import ObjectInspector, { ReferenceCount } from '../components/ObjectInspector';
import ScopeBar, {
  safeFiremonReturnPath,
  scopeUrl,
  useFiremonScope,
} from '../components/ScopeBar';

export default function FiremonObjects() {
  const { device, instanceId, snapshotId, params, scopeValid } =
    useFiremonScope();
  const location = useLocation();
  const inventoryReturn = safeFiremonReturnPath(
    params.get('inventoryReturnTo'),
    '/firemon/devices',
  );
  const [members, setMembers] = useState(false);
  const searchForm = useRef<ProFormInstance>(undefined);
  const policyReturn = params.get('policyReturnTo')
    ? safeFiremonReturnPath(
        params.get('policyReturnTo'),
        scopeUrl('/firemon/policies', instanceId),
      )
    : undefined;
  const kind =
    objectTypes.find((type) => type.value === params.get('kind'))?.value ??
    'address';
  const rawObjectId = params.get('objectId');
  const selected =
    scopeValid &&
    rawObjectId &&
    /^[1-9][0-9]*/u.exec(rawObjectId)?.[0] === rawObjectId &&
    Number.isSafeInteger(Number(rawObjectId))
      ? objects.find((o) => o.id === Number(rawObjectId))
      : undefined;
  const update = (
    patch: Record<string, string | undefined>,
    replace = false,
  ) => {
    const next = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === '') next.delete(key);
      else next.set(key, value);
    }
    const url = `${location.pathname}?${next}`;
    if (replace) history.replace(url);
    else history.push(url);
  };
  const openObject = (
    object: FirewallObject,
    view: 'object' | 'references' | 'native' = 'object',
  ) => {
    if (object.kind === 'rule') {
      history.push(
        scopeUrl('/firemon/policies', instanceId, {
          ...(snapshotId !== null ? { snapshotId: String(snapshotId) } : {}),
          ruleId: String(object.id),
          ...(view === 'native' ? { detailTab: 'native' } : {}),
          returnTo: `${location.pathname}${location.search}`,
        }),
      );
      return;
    }
    update({
      kind: object.kind,
      objectId: String(object.id),
      view,
      ...(object.kind !== kind ? { keyword: undefined, scope: undefined } : {}),
    });
  };
  const isBasicKind = [
    'address',
    'address-group',
    'service',
    'service-group',
  ].includes(kind);
  const currentType = objectTypes.find((type) => type.value === kind);
  const committedKeyword = params.get('keyword') ?? undefined;
  const committedScope = params.get('scope') ?? undefined;
  const committedQuery = {
    instanceId,
    snapshotId,
    context: device?.context,
    kind,
    keyword: committedKeyword,
    scope: committedScope,
  };
  const currentObjects = getObjectCatalogMatches(committedQuery);
  useEffect(() => {
    searchForm.current?.setFieldsValue({
      keyword: committedKeyword,
      scope: committedScope,
    });
  }, [committedKeyword, committedScope, kind]);
  const unverifiedCount = currentObjects.filter(
    (object) => object.references.coverage !== 'complete',
  ).length;
  const basicGuidance: Partial<
    Record<FirewallObject['kind'], { description: string; search: string }>
  > = {
    address: {
      description:
        '查看设备声明的 IP、网段与范围；引用计数区分安全策略、NAT 与上级组。',
      search: '对象名称、IP、CIDR、描述',
    },
    'address-group': {
      description:
        '先看直接成员，再沿组路径查看最终地址。动态成员保持匹配条件，不推测运行结果。',
      search: '组名称、直接成员、匹配条件',
    },
    service: {
      description: '按设备定义查看协议与端口，保留源端口、目的端口和协议语义。',
      search: '服务名称、协议、端口、描述',
    },
    'service-group': {
      description: '查看组内服务与嵌套组，展开后核对完整端口定义和使用策略。',
      search: '服务组名称、成员、描述',
    },
  };
  const guidance = basicGuidance[kind];
  const columns: ProColumns<FirewallObject>[] = [
    {
      title: '搜索',
      dataIndex: 'keyword',
      hideInTable: true,
      fieldProps: {
        placeholder: guidance?.search ?? '对象名称、定义值、描述',
        prefix: <SearchOutlined />,
      },
    },
    {
      title: '对象名称',
      dataIndex: 'name',
      search: false,
      width: 232,
      render: (_, object) => (
        <div>
          <div className="fw-object-name-row fw-copy-host">
            <Button
              type="link"
              style={{ padding: 0, fontWeight: 500 }}
              onClick={() => openObject(object)}
            >
              {object.name}
            </Button>
            <ObjectCopyActions
              object={object}
              onViewConfig={() => openObject(object, 'native')}
            />
          </div>
          <div className="fw-caption">{object.description}</div>
        </div>
      ),
    },
    {
      title:
        kind === 'address'
          ? '地址 / 网段'
          : kind === 'service'
            ? '协议 / 端口'
            : '成员 / 匹配条件',
      dataIndex: 'values',
      search: false,
      width: 230,
      render: (_, object) => (
        <Space orientation="vertical" size={4}>
          {object.values.slice(0, 3).map((value) => (
            <div className="fw-object-definition-line fw-copy-host" key={value}>
              <Typography.Text className="fw-code">{value}</Typography.Text>
              <CopyAction
                text={value}
                label={`复制 ${object.name} 的定义值 ${value}`}
              />
            </div>
          ))}
          {object.values.length > 3 && (
            <Button
              type="link"
              size="small"
              style={{ padding: 0 }}
              aria-label={`展开 ${object.name} 的全部值`}
              onClick={() => openObject(object)}
            >
              展开全部 {object.values.length} 项
            </Button>
          )}
        </Space>
      ),
    },
    {
      title: '配置位置',
      dataIndex: 'scope',
      valueType: 'select',
      valueEnum: Object.fromEntries(
        [...new Set(objects.map((o) => o.scope))].map((s) => [s, s]),
      ),
      width: 136,
      render: (_, object) => (
        <Typography.Text type="secondary">
          {object.scope === 'shared'
            ? 'shared · 共享'
            : object.scope.replace(' / local', ' · 本地')}
        </Typography.Text>
      ),
    },
    {
      title: '引用策略',
      dataIndex: 'references',
      search: false,
      width: 130,
      render: (_, object) => (
        <ReferenceCount
          object={object}
          onOpen={() => openObject(object, 'references')}
        />
      ),
    },
    {
      title: '其他用途',
      search: false,
      width: 112,
      render: (_, object) =>
        object.references.natPolicies > 0 ? (
          <Tag color="orange">NAT {object.references.natPolicies}</Tag>
        ) : object.references.parentGroups ? (
          <Tag>上级组 {object.references.parentGroups}</Tag>
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
    },
    {
      title: '操作',
      fixed: 'right',
      valueType: 'option',
      width: 80,
      render: (_, object) => [
        <Button
          key="view"
          type="link"
          size="small"
          onClick={() => openObject(object)}
        >
          详情
        </Button>,
      ],
    },
  ];
  return (
    <FiremonPage
      title="防火墙对象"
      subTitle="查看对象内容、使用位置与原生配置，按设备配置习惯逐层展开"
      breadcrumb={{
        items: [
          {
            title: (
              <Button
                type="link"
                style={{ padding: 0 }}
                onClick={() => history.push(inventoryReturn)}
              >
                防火墙设备
              </Button>
            ),
          },
          { title: device?.name ?? '未找到实例' },
          { title: '对象目录' },
        ],
      }}
      extra={
        <Button
          icon={<ArrowRightOutlined />}
          disabled={!scopeValid || snapshotId === null}
          onClick={() =>
            history.push(
              scopeUrl('/firemon/policies', instanceId, {
                ...(snapshotId !== null
                  ? { snapshotId: String(snapshotId) }
                  : {}),
                returnTo: `${location.pathname}${location.search}`,
              }),
            )
          }
        >
          进入策略工作台
        </Button>
      }
    >
      <ScopeBar onMembers={() => setMembers(true)} />
      {!scopeValid ? (
        <Card>
          <Result
            status={device?.collection === '待采集' ? 'info' : 'warning'}
            title={device ? '当前实例或快照尚未载入' : '实例参数无效'}
            subTitle={
              device
                ? '请在设备管理中选择已发布的配置快照。'
                : '请重新选择实例，非法参数不会被静默切换为其他设备。'
            }
            extra={
              <Button
                type="primary"
                onClick={() => history.push(scopeUrl('/firemon/objects'))}
              >
                打开对象目录
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="fw-catalog-tabs">
            <Tabs
              activeKey={kind}
              tabBarGutter={20}
              size="middle"
              onChange={(nextKind) =>
                update({
                  kind: nextKind,
                  objectId: undefined,
                  view: undefined,
                  keyword: undefined,
                  scope: undefined,
                })
              }
              items={objectTypes.map((type) => ({
                key: type.value,
                label: (
                  <span className="fw-catalog-tab-label">
                    {type.label}
                    <span className="fw-catalog-tab-count">
                      {
                        objects.filter((object) => object.kind === type.value)
                          .length
                      }
                    </span>
                  </span>
                ),
              }))}
            />
          </div>
          {isBasicKind ? (
            <section style={{ minWidth: 0 }} aria-label="对象清单">
              <ProTable<FirewallObject>
                key={`${kind}-${instanceId}-${snapshotId}`}
                formRef={searchForm}
                rowKey="id"
                headerTitle={
                  <div className="fm-catalog-heading">
                    <span className="fm-catalog-heading-title">
                      {currentType?.label}清单
                    </span>
                    <div className="fm-catalog-heading-description">
                      {guidance?.description}
                    </div>
                  </div>
                }
                columns={columns}
                params={committedQuery}
                request={listObjects}
                form={{
                  name: `motor-firemon-objects-search-${kind}`,
                  initialValues: {
                    keyword: committedKeyword,
                    scope: committedScope,
                  },
                }}
                onSubmit={(values) =>
                  update({ keyword: values.keyword, scope: values.scope }, true)
                }
                onReset={() =>
                  update({ keyword: undefined, scope: undefined }, true)
                }
                search={{ labelWidth: 'auto', defaultCollapsed: false }}
                options={{ density: false, fullScreen: false }}
                scroll={{ x: 890 }}
                pagination={{ pageSize: 20 }}
                toolBarRender={() => [
                  <Tag key="count">{currentObjects.length} 个对象</Tag>,
                  unverifiedCount > 0 ? (
                    <Tag key="unverified" color="warning">
                      {unverifiedCount} 个引用待核实
                    </Tag>
                  ) : null,
                  <ObjectExportButton key="export" query={committedQuery} />,
                ]}
              />
            </section>
          ) : (
            <NetworkCatalogTable
              kind={kind}
              onOpen={openObject}
              keyword={params.get('keyword') ?? ''}
              onKeywordChange={(value) =>
                update({ keyword: value || undefined }, true)
              }
              instanceId={instanceId}
              snapshotId={snapshotId}
              context={device?.context}
              onViewConfig={(object) => openObject(object, 'native')}
            />
          )}
          {rawObjectId && !selected && (
            <Alert
              className="fw-block-gap"
              showIcon
              type="warning"
              title="当前快照中未找到该对象"
              action={
                <Button
                  size="small"
                  onClick={() =>
                    update({ objectId: undefined, view: undefined }, true)
                  }
                >
                  清除对象定位
                </Button>
              }
            />
          )}
          {selected &&
            ['address', 'address-group', 'service', 'service-group'].includes(
              selected.kind,
            ) && (
              <ObjectInspector
                key={`${selected.id}-${params.get('view')}`}
                object={selected}
                initialView={
                  (['references', 'native', 'paths', 'uses'] as const).find(
                    (view) => view === params.get('view'),
                  ) ?? 'object'
                }
                onViewChange={(view) =>
                  update({ view: view === 'object' ? undefined : view }, true)
                }
                onClose={() =>
                  update({ objectId: undefined, view: undefined }, true)
                }
                onObjectChange={(object) => openObject(object)}
                returnPath={`${location.pathname}${location.search}`}
              />
            )}
          {selected &&
            !['address', 'address-group', 'service', 'service-group'].includes(
              selected.kind,
            ) && (
              <NetworkObjectInspector
                key={`${selected.id}-${params.get('view')}`}
                object={selected}
                initialView={
                  (['native', 'relations', 'references'] as const).find(
                    (view) => view === params.get('view'),
                  ) ?? 'configuration'
                }
                onViewChange={(view) =>
                  update(
                    { view: view === 'configuration' ? undefined : view },
                    true,
                  )
                }
                onClose={() =>
                  update({ objectId: undefined, view: undefined }, true)
                }
                onNavigate={openObject}
              />
            )}
        </>
      )}
      {policyReturn && (
        <Button
          type="link"
          icon={<ArrowLeftOutlined />}
          style={{ marginTop: 20, paddingLeft: 0, marginRight: 24 }}
          onClick={() => history.push(policyReturn)}
        >
          返回来源策略
        </Button>
      )}
      <Button
        type="link"
        icon={<ArrowLeftOutlined />}
        style={{ marginTop: 20, paddingLeft: 0 }}
        onClick={() => history.push(inventoryReturn)}
      >
        返回设备清单
      </Button>
      <MemberDrawer
        open={members}
        onClose={() => setMembers(false)}
        device={device}
      />
    </FiremonPage>
  );
}
