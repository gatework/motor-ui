import { ArrowRightOutlined, LinkOutlined } from '@ant-design/icons';
import {
  Badge,
  Button,
  Descriptions,
  type DescriptionsProps,
  Drawer,
  Empty,
  Input,
  Popover,
  Space,
  Table,
  type TableColumnsType,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import { getObjectNativeConfig } from '@/services/motor/firemon/native-config';
import {
  getNetworkDetails,
  getNetworkObject,
  getNetworkRelations,
  getNetworkRuleReferences,
  type NatDetails,
  type NetworkDetails,
  type NetworkKind,
  type NetworkValue,
  networkKindLabels,
} from '@/services/motor/firemon/network-catalog';
import { getObjectCatalogMatches } from '@/services/motor/firemon/object-catalog';
import {
  ledgerRules,
  policyAction,
} from '@/services/motor/firemon/policy-ledger';
import type {
  FirewallObject,
  PolicyRule,
} from '@/services/motor/firemon/types';
import CopyAction from './CopyAction';
import { useFiremonVariables } from './FiremonPage';
import NativeConfigPanel from './NativeConfigPanel';
import ObjectCopyActions from './ObjectCopyActions';
import ObjectExportButton from './ObjectExportButton';
import PolicyValueCell from './PolicyValueCell';
import { useFiremonScope } from './ScopeBar';
import './network-catalog.less';

type Navigate = (object: FirewallObject) => void;
const kindLabels: Record<FirewallObject['kind'], string> = {
  address: '地址',
  'address-group': '地址组',
  service: '服务',
  'service-group': '服务组',
  ...networkKindLabels,
};

function ObjectLink({ id, onNavigate }: { id: number; onNavigate: Navigate }) {
  const object = getNetworkObject(id);
  return object ? (
    <span className="fw-object-name-row fw-copy-host">
      <Button
        type="link"
        size="small"
        className="fw-network-link"
        onClick={() => onNavigate(object)}
        aria-label={`查看 ${object.name}`}
      >
        {object.name}
      </Button>
      <ObjectCopyActions object={object} />
    </span>
  ) : (
    <Typography.Text type="secondary">—</Typography.Text>
  );
}

function ValueSummary({
  values,
  label,
  onExpand,
}: {
  values: readonly string[];
  label: string;
  onExpand: () => void;
}) {
  return (
    <div className="fw-network-values">
      {values.slice(0, 3).map((value) => (
        <span className="fw-object-definition-line fw-copy-host" key={value}>
          <span className="fw-code fw-network-value">{value}</span>
          <CopyAction text={value} label={`复制 ${label} ${value}`} />
        </span>
      ))}
      {values.length > 3 && (
        <Button
          type="link"
          size="small"
          className="fw-network-link"
          onClick={onExpand}
          aria-label={`展开${label}，共${values.length}项`}
        >
          +{values.length - 3} 项 · 查看全部
        </Button>
      )}
      {!values.length && <Typography.Text type="secondary">—</Typography.Text>}
    </div>
  );
}

function ValueList({
  values,
  onNavigate,
}: {
  values: readonly NetworkValue[];
  onNavigate: Navigate;
}) {
  return (
    <div className="fw-network-values fw-network-values-full">
      {values.map((value) => (
        <div
          className="fw-network-value-with-origin"
          key={`${value.value}-${value.objectId ?? 'literal'}`}
        >
          <span className="fw-object-definition-line fw-copy-host">
            <span className="fw-code">{value.value}</span>
            <CopyAction
              text={value.value}
              label={`复制定义值 ${value.value}`}
            />
          </span>
          {value.objectId !== undefined && (
            <ObjectLink id={value.objectId} onNavigate={onNavigate} />
          )}
        </div>
      ))}
    </div>
  );
}

function ConfigStatus({ enabled }: { enabled?: boolean }) {
  return (
    <Badge
      status={enabled ? 'success' : 'default'}
      text={
        enabled === undefined ? '未提供' : enabled ? '配置启用' : '配置停用'
      }
    />
  );
}

function ZoneReferenceCount({
  object,
  onOpen,
}: {
  object: FirewallObject;
  onOpen: Navigate;
}) {
  const variables = useFiremonVariables();
  const references = getNetworkRuleReferences(object.id);
  return (
    <Popover
      trigger={['hover', 'focus']}
      placement="leftTop"
      content={
        <div className="fw-network-reference-preview" style={variables}>
          <Typography.Text strong>
            显式引用 {object.name} 的安全策略
          </Typography.Text>
          <div className="fw-caption">
            按策略去重，源与目的同时引用仍计为 1 条
          </div>
          {references.slice(0, 3).map((rule) => {
            const object = getNetworkObject(rule.id);
            const services =
              ledgerRules
                .find((entry) => entry.id === rule.id)
                ?.fields.service.map((value) => value.value) ?? [];
            return (
              <div className="fw-network-reference-item" key={rule.id}>
                <div className="fw-network-reference-heading">
                  <span className="fw-caption">#{rule.position}</span>
                  <Button
                    className="fw-network-link"
                    type="link"
                    size="small"
                    onClick={() => object && onOpen(object)}
                  >
                    {rule.name}
                  </Button>
                </div>
                <div className="fw-caption">
                  {rule.from} → {rule.to} · {policyAction(rule).label}
                  {rule.status === 'disabled' ? ' · 已停用' : ''}
                </div>
                <div className="fw-code">
                  {services.slice(0, 3).join(' · ')}
                  {services.length > 3 ? ` · +${services.length - 3} 项` : ''}
                </div>
              </div>
            );
          })}
          <Button
            type="link"
            className="fw-network-link"
            onClick={() => onOpen(object)}
          >
            查看全部 {references.length} 条引用 <ArrowRightOutlined />
          </Button>
        </div>
      }
    >
      <Button
        type="link"
        className="fw-network-link"
        onClick={() => onOpen(object)}
        aria-label={`查看 ${object.name} 的 ${references.length} 条引用策略`}
      >
        {references.length} <LinkOutlined />
      </Button>
    </Popover>
  );
}

function columnsFor(
  kind: FirewallObject['kind'],
  onOpen: Navigate,
  onViewConfig?: Navigate,
): TableColumnsType<FirewallObject> {
  const nameColumn: TableColumnsType<FirewallObject>[number] = {
    title:
      kind === 'route'
        ? '路由名称'
        : kind === 'interface'
          ? '接口名称'
          : kind === 'zone'
            ? '区域名称'
            : '规则名称',
    key: 'name',
    width: kind === 'zone' ? 180 : 230,
    render: (_, object) => (
      <div>
        <div className="fw-object-name-row fw-copy-host">
          <Button
            type="link"
            className="fw-network-name"
            onClick={() => onOpen(object)}
            aria-label={`查看 ${object.name}`}
          >
            {object.name}
          </Button>
          <ObjectCopyActions
            object={object}
            onViewConfig={onViewConfig ? () => onViewConfig(object) : undefined}
          />
        </div>
        <div className="fw-caption">{object.description}</div>
      </div>
    ),
  };
  const operation: TableColumnsType<FirewallObject>[number] = {
    title: '操作',
    key: 'operation',
    width: 90,
    fixed: 'right',
    render: (_, object) => (
      <Button type="link" size="small" onClick={() => onOpen(object)}>
        {kind === 'rule' ? '策略详情' : '详情'}
      </Button>
    ),
  };
  if (kind === 'route')
    return [
      nameColumn,
      {
        title: '目的前缀',
        key: 'prefix',
        width: 160,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return (
            detail?.kind === 'route' && (
              <span className="fw-code">{detail.prefix}</span>
            )
          );
        },
      },
      {
        title: '下一跳',
        key: 'nextHop',
        width: 155,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return (
            detail?.kind === 'route' && (
              <span className="fw-code">{detail.nextHop}</span>
            )
          );
        },
      },
      {
        title: '出接口',
        key: 'interface',
        width: 150,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return (
            detail?.kind === 'route' && (
              <ObjectLink id={detail.interfaceId} onNavigate={onOpen} />
            )
          );
        },
      },
      {
        title: '虚拟路由器',
        key: 'virtualRouter',
        width: 145,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return detail?.kind === 'route' && detail.virtualRouter;
        },
      },
      {
        title: 'Metric',
        key: 'metric',
        width: 85,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return detail?.kind === 'route' && detail.metric;
        },
      },
      {
        title: '配置状态',
        key: 'status',
        width: 120,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return (
            detail?.kind === 'route' && (
              <ConfigStatus enabled={detail.enabled} />
            )
          );
        },
      },
      operation,
    ];
  if (kind === 'interface')
    return [
      nameColumn,
      {
        title: '接口地址',
        key: 'addresses',
        width: 205,
        render: (_, object) => (
          <ValueSummary
            values={object.values}
            label={`${object.name} 接口地址`}
            onExpand={() => onOpen(object)}
          />
        ),
      },
      {
        title: '接口类型',
        key: 'nativeType',
        width: 180,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return (
            detail?.kind === 'interface' &&
            (detail.vlan ? (
              <Space orientation="vertical" size={2}>
                <span>{detail.nativeType}</span>
                <Typography.Text type="secondary">
                  VLAN {detail.vlan}
                </Typography.Text>
              </Space>
            ) : detail.nativeType === 'interface' ? (
              '未提供'
            ) : (
              detail.nativeType
            ))
          );
        },
      },
      {
        title: '安全区域',
        key: 'zone',
        width: 135,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return (
            detail?.kind === 'interface' && (
              <ObjectLink id={detail.zoneId} onNavigate={onOpen} />
            )
          );
        },
      },
      {
        title: '虚拟路由器',
        key: 'virtualRouter',
        width: 150,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return detail?.kind === 'interface' && detail.virtualRouter;
        },
      },
      {
        title: '配置状态',
        key: 'status',
        width: 120,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return (
            detail?.kind === 'interface' && (
              <ConfigStatus enabled={detail.enabled} />
            )
          );
        },
      },
      operation,
    ];
  if (kind === 'zone')
    return [
      nameColumn,
      {
        title: '成员接口',
        key: 'interfaces',
        width: 180,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return (
            detail?.kind === 'zone' && (
              <div className="fw-network-values">
                {detail.interfaceIds.slice(0, 3).map((id) => (
                  <ObjectLink key={id} id={id} onNavigate={onOpen} />
                ))}
                {detail.interfaceIds.length > 3 && (
                  <Button
                    type="link"
                    className="fw-network-link"
                    onClick={() => onOpen(object)}
                  >
                    +{detail.interfaceIds.length - 3} 个接口
                  </Button>
                )}
              </div>
            )
          );
        },
      },
      {
        title: '区域配置网段',
        key: 'networks',
        width: 235,
        render: (_, object) => (
          <ValueSummary
            values={object.values}
            label={`${object.name} 网段`}
            onExpand={() => onOpen(object)}
          />
        ),
      },
      {
        title: '区域类型',
        key: 'nativeType',
        width: 130,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return (
            <Tag>
              {detail?.kind === 'zone' && detail.nativeType !== 'unset'
                ? detail.nativeType
                : '未提供'}
            </Tag>
          );
        },
      },
      {
        title: '引用策略',
        key: 'references',
        width: 140,
        render: (_, object) => (
          <ZoneReferenceCount object={object} onOpen={onOpen} />
        ),
      },
      operation,
    ];
  if (kind === 'rule')
    return [
      {
        title: '顺序',
        key: 'position',
        width: 70,
        render: (_, object) => (
          <span className="fw-caption">
            #{ledgerRules.find((rule) => rule.id === object.id)?.position}
          </span>
        ),
      },
      nameColumn,
      ...(['source', 'destination', 'service'] as const).map((field) => ({
        title: {
          source: '源地址',
          destination: '目的地址',
          service: '服务端口',
        }[field],
        key: field,
        width: field === 'service' ? 220 : 230,
        render: (_: unknown, object: FirewallObject) => {
          const rule = ledgerRules.find((entry) => entry.id === object.id);
          return (
            rule && (
              <PolicyValueCell
                values={rule.fields[field]}
                label={`${rule.name} ${{ source: '源地址', destination: '目的地址', service: '服务端口' }[field]}`}
                onExpand={() => onOpen(object)}
              />
            )
          );
        },
      })),
      {
        title: '动作 / 状态',
        key: 'action',
        width: 130,
        render: (_, object) => {
          const rule = ledgerRules.find((entry) => entry.id === object.id);
          return (
            rule && (
              <Space orientation="vertical" size={6}>
                <Tag color={policyAction(rule).color}>
                  {policyAction(rule).label}
                </Tag>
                <Badge
                  status={rule.status === 'enabled' ? 'success' : 'default'}
                  text={rule.status === 'enabled' ? '启用' : '停用'}
                />
              </Space>
            )
          );
        },
      },
      operation,
    ];
  if (kind === 'static-nat' || kind === 'dynamic-nat')
    return [
      {
        title: '顺序',
        key: 'position',
        width: 70,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return detail && 'position' in detail ? (
            <span className="fw-caption">#{detail.position}</span>
          ) : null;
        },
      },
      nameColumn,
      ...(['source', 'destination', 'service'] as const).map((field) => ({
        title: {
          source: '匹配源地址',
          destination: '匹配目的地址',
          service: '匹配服务',
        }[field],
        key: field,
        width: field === 'service' ? 150 : 180,
        render: (_: unknown, object: FirewallObject) => {
          const detail = getNetworkDetails(object.id);
          return (
            detail &&
            'translatedSource' in detail && (
              <ValueSummary
                values={detail[field].map((value) => value.value)}
                label={`${object.name} ${field}`}
                onExpand={() => onOpen(object)}
              />
            )
          );
        },
      })),
      {
        title: kind === 'static-nat' ? '转换后地址' : '转换地址池 / 接口',
        key: 'translated',
        width: 250,
        render: (_, object) => {
          const detail = getNetworkDetails(object.id);
          return (
            detail &&
            'translatedSource' in detail && (
              <div>
                <ValueSummary
                  values={(detail.translationDirection === 'destination'
                    ? detail.translatedDestination
                    : detail.translationDirection === 'source'
                      ? detail.translatedSource
                      : [
                          ...detail.translatedSource,
                          ...detail.translatedDestination,
                        ]
                  ).map((value) => value.value)}
                  label="转换后地址"
                  onExpand={() => onOpen(object)}
                />
                <div className="fw-caption">{detail.translationLabel}</div>
              </div>
            )
          );
        },
      },
      operation,
    ];
  return [nameColumn, operation];
}

const tableCaptions: Record<NetworkKind, string> = {
  route: '目的网段 → 下一跳 → 出接口；显示配置路由，非实时路由表',
  interface: '配置地址与区域归属 · 运行链路状态另行查看',
  zone: '成员接口、区域配置网段与安全策略引用',
  rule: '默认展示解析后的 IP / 网段与协议 / 端口',
  'static-nat': '先看匹配流量，再核对转换后的地址与端口',
  'dynamic-nat': '区分地址池、接口地址与端口复用，详情保留厂商转换类型',
};

export function NetworkCatalogTable({
  kind,
  onOpen,
  keyword,
  onKeywordChange,
  instanceId,
  snapshotId,
  context,
  onViewConfig,
}: {
  kind: FirewallObject['kind'];
  onOpen: Navigate;
  keyword: string;
  onKeywordChange: (keyword: string) => void;
  instanceId: number;
  snapshotId: number | null;
  context?: string;
  onViewConfig?: Navigate;
}) {
  const [input, setInput] = useState(keyword);
  useEffect(() => {
    setInput(keyword);
  }, [keyword, kind, instanceId, snapshotId]);
  const applyQuery = (value: string) => {
    onKeywordChange(value);
  };
  const committedQuery = { kind, instanceId, snapshotId, context, keyword };
  const normalized = keyword.trim().toLowerCase();
  const rows = getObjectCatalogMatches(committedQuery);
  return (
    <section
      className="fw-network-catalog"
      aria-label={`${kindLabels[kind]}清单`}
    >
      <div className="fw-network-toolbar">
        <div>
          <Typography.Text strong>{kindLabels[kind]}清单</Typography.Text>
          <Typography.Text type="secondary">
            {' '}
            · {rows.length} 项
          </Typography.Text>
          <div className="fw-caption">{tableCaptions[kind as NetworkKind]}</div>
        </div>
        <div className="fw-network-toolbar-actions">
          <Input.Search
            allowClear
            placeholder={
              kind === 'route'
                ? '目的前缀、下一跳、接口或路由名称'
                : kind === 'interface'
                  ? '接口名称、IP、区域或虚拟路由器'
                  : kind === 'zone'
                    ? '区域名称、成员接口或网段'
                    : '名称、地址、端口或关联对象'
            }
            aria-label={`搜索${kindLabels[kind]}清单`}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onSearch={applyQuery}
            className="fw-network-search"
          />
          <ObjectExportButton query={committedQuery} />
        </div>
      </div>
      <Table<FirewallObject>
        key={`${kind}-${keyword}-${instanceId}-${snapshotId}`}
        rowKey="id"
        size="middle"
        columns={columnsFor(kind, onOpen, onViewConfig)}
        dataSource={rows}
        pagination={{
          pageSize: 10,
          hideOnSinglePage: true,
          showTotal: (total) => `共 ${total} 项`,
          showSizeChanger: false,
        }}
        scroll={{ x: kind === 'rule' || kind.includes('nat') ? 1280 : 1050 }}
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                normalized
                  ? '没有符合条件的对象，请调整关键词'
                  : '当前快照下没有此类对象'
              }
            >
              {normalized && (
                <Button
                  size="small"
                  onClick={() => {
                    setInput('');
                    applyQuery('');
                  }}
                >
                  清除搜索
                </Button>
              )}
            </Empty>
          ),
        }}
      />
    </section>
  );
}

function NatConfiguration({
  detail,
  onNavigate,
}: {
  detail: NatDetails;
  onNavigate: Navigate;
}) {
  const rows = [
    {
      id: 'source',
      label: '源地址',
      before: detail.source,
      after: detail.translatedSource,
    },
    {
      id: 'destination',
      label: '目的地址',
      before: detail.destination,
      after: detail.translatedDestination,
    },
    {
      id: 'service',
      label: '协议 / 端口',
      before: detail.service,
      after: detail.translatedService,
    },
  ];
  return (
    <>
      <Descriptions
        size="small"
        column={2}
        items={[
          {
            key: 'type',
            label: '原生转换类型',
            children: <span className="fw-code">{detail.nativeType}</span>,
            span: 2,
          },
          {
            key: 'position',
            label: '原生规则顺序',
            children: `#${detail.position}`,
          },
          {
            key: 'enabled',
            label: '配置状态',
            children: <ConfigStatus enabled={detail.enabled} />,
          },
          {
            key: 'from',
            label: '匹配源区域',
            children: detail.fromZones ? (
              detail.fromZones.length ? (
                <ValueList values={detail.fromZones} onNavigate={onNavigate} />
              ) : (
                '任意区域'
              )
            ) : (
              <ObjectLink id={detail.fromZoneId} onNavigate={onNavigate} />
            ),
          },
          {
            key: 'to',
            label: '匹配目的区域',
            children: detail.toZones ? (
              detail.toZones.length ? (
                <ValueList values={detail.toZones} onNavigate={onNavigate} />
              ) : (
                '任意区域'
              )
            ) : (
              <ObjectLink id={detail.toZoneId} onNavigate={onNavigate} />
            ),
          },
          {
            key: 'interface',
            label: '匹配出接口',
            children: (
              <ObjectLink id={detail.interfaceId} onNavigate={onNavigate} />
            ),
          },
          {
            key: 'bidirectional',
            label: '双向转换',
            children: detail.bidirectional ? '启用' : '未启用',
          },
        ]}
      />
      <div className="fw-network-section-heading">
        <Typography.Text strong>转换前与转换后</Typography.Text>
        <Tag color="blue">{detail.translationLabel}</Tag>
        {!!detail.conditions?.length && (
          <Tag color="gold">{detail.conditions.join(' · ')}</Tag>
        )}
      </div>
      {detail.reverseMapping && (
        <Typography.Paragraph>{detail.reverseMapping}</Typography.Paragraph>
      )}
      <Table
        rowKey="id"
        size="small"
        pagination={false}
        dataSource={rows}
        columns={[
          { title: '字段', dataIndex: 'label', width: 105 },
          {
            title: '转换前匹配值',
            key: 'before',
            width: 270,
            render: (_, row) => (
              <ValueList values={row.before} onNavigate={onNavigate} />
            ),
          },
          {
            title: '转换结果',
            key: 'after',
            render: (_, row) => (
              <ValueList values={row.after} onNavigate={onNavigate} />
            ),
          },
        ]}
        scroll={{ x: 620 }}
      />
      {detail.translatedZoneId && (
        <div className="fw-network-detail-note">
          转换后目的地址归属{' '}
          <ObjectLink id={detail.translatedZoneId} onNavigate={onNavigate} />
          ；NAT 匹配区域与安全策略区域分别核对。
        </div>
      )}
    </>
  );
}

function Configuration({
  detail,
  onNavigate,
}: {
  detail: NetworkDetails;
  onNavigate: Navigate;
}) {
  if (detail.kind === 'static-nat' || detail.kind === 'dynamic-nat')
    return <NatConfiguration detail={detail} onNavigate={onNavigate} />;
  const items: DescriptionsProps['items'] = [
    { key: 'native', label: '原生类型', children: detail.nativeType },
  ];
  if (detail.kind === 'route') {
    items.push(
      {
        key: 'prefix',
        label: '目的前缀',
        children: <span className="fw-code">{detail.prefix}</span>,
      },
      {
        key: 'nextHop',
        label: '下一跳',
        children: <span className="fw-code">{detail.nextHop}</span>,
      },
      {
        key: 'interface',
        label: '出接口',
        children: (
          <ObjectLink id={detail.interfaceId} onNavigate={onNavigate} />
        ),
      },
      { key: 'vr', label: '虚拟路由器', children: detail.virtualRouter },
      { key: 'metric', label: 'Metric', children: detail.metric },
      {
        key: 'enabled',
        label: '配置状态',
        children: <ConfigStatus enabled={detail.enabled} />,
      },
    );
  } else if (detail.kind === 'interface') {
    items.push(
      {
        key: 'zone',
        label: '安全区域',
        children: <ObjectLink id={detail.zoneId} onNavigate={onNavigate} />,
      },
      { key: 'vr', label: '虚拟路由器', children: detail.virtualRouter },
      { key: 'vlan', label: 'VLAN', children: detail.vlan ?? '未提供' },
      { key: 'mtu', label: 'MTU', children: detail.mtu },
      {
        key: 'enabled',
        label: '配置状态',
        children: <ConfigStatus enabled={detail.enabled} />,
      },
      {
        key: 'addresses',
        label: '接口地址',
        span: 2,
        children: (
          <ValueList
            values={detail.addresses.map((value) => ({ value }))}
            onNavigate={onNavigate}
          />
        ),
      },
    );
  } else if (detail.kind === 'zone') {
    items.push(
      {
        key: 'protection',
        label: '区域保护配置',
        children: detail.protectionProfile,
      },
      {
        key: 'interfaces',
        label: '成员接口',
        span: 2,
        children: (
          <Space wrap>
            {detail.interfaceIds.map((id) => (
              <ObjectLink key={id} id={id} onNavigate={onNavigate} />
            ))}
          </Space>
        ),
      },
      {
        key: 'networks',
        label: '区域配置网段',
        span: 2,
        children: (
          <ValueList
            values={detail.networks.map((value) => ({ value }))}
            onNavigate={onNavigate}
          />
        ),
      },
      {
        key: 'references',
        label: '引用安全策略',
        children: `${getNetworkRuleReferences(detail.objectId).length} 条（按规则去重）`,
      },
    );
  }
  return (
    <>
      <Descriptions size="small" column={2} items={items} />
      <div className="fw-network-detail-note">
        {detail.kind === 'zone'
          ? '区域网段来自已归属的接口和配置路由。业务网段绑定与排除在区域治理中管理。'
          : detail.kind === 'interface'
            ? '配置启用表示管理配置状态；实时链路与流量状态需结合运行数据。'
            : '此处展示配置路由；生效路由及选路结果需结合设备运行状态。'}
      </div>
    </>
  );
}

function Relations({
  object,
  onNavigate,
}: {
  object: FirewallObject;
  onNavigate: Navigate;
}) {
  const related = getNetworkRelations(object.id);
  return (
    <Table<FirewallObject>
      size="small"
      rowKey="id"
      dataSource={related}
      pagination={{
        pageSize: 6,
        hideOnSinglePage: true,
        showSizeChanger: false,
      }}
      locale={{
        emptyText: (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="没有记录到直接配置关系"
          />
        ),
      }}
      columns={[
        {
          title: '对象类型',
          key: 'kind',
          width: 100,
          render: (_, row) => <Tag>{kindLabels[row.kind]}</Tag>,
        },
        {
          title: '关联对象',
          key: 'name',
          width: 235,
          render: (_, row) => (
            <ObjectLink id={row.id} onNavigate={onNavigate} />
          ),
        },
        {
          title: '值摘要',
          key: 'values',
          render: (_, row) => (
            <ValueSummary
              values={row.values}
              label={row.name}
              onExpand={() => onNavigate(row)}
            />
          ),
        },
      ]}
      scroll={{ x: 620 }}
    />
  );
}

function References({
  object,
  onNavigate,
}: {
  object: FirewallObject;
  onNavigate: Navigate;
}) {
  return (
    <>
      <div className="fw-network-detail-note fw-network-detail-note-top">
        同一策略在源、目的区域同时引用时计为 1 条。ANY
        区域另由策略工作台查询，不作为显式引用展开。
      </div>
      <Table<PolicyRule>
        size="small"
        rowKey="id"
        dataSource={getNetworkRuleReferences(object.id)}
        pagination={{
          pageSize: 6,
          hideOnSinglePage: true,
          showSizeChanger: false,
        }}
        columns={[
          {
            title: '顺序',
            dataIndex: 'position',
            width: 65,
            render: (position) => `#${position}`,
          },
          {
            title: '策略名称',
            key: 'name',
            width: 260,
            render: (_, rule) => (
              <ObjectLink id={rule.id} onNavigate={onNavigate} />
            ),
          },
          {
            title: '引用位置',
            key: 'paths',
            render: (_, rule) => (
              <Space orientation="vertical" size={4}>
                {rule.paths?.map((path) => (
                  <span key={path}>{path}</span>
                ))}
              </Space>
            ),
          },
          {
            title: '动作',
            key: 'action',
            width: 80,
            render: (_, rule) => (
              <Tag color={policyAction(rule).color}>
                {policyAction(rule).label}
              </Tag>
            ),
          },
        ]}
        scroll={{ x: 620 }}
      />
    </>
  );
}

export function NetworkObjectInspector({
  object,
  onClose,
  onNavigate,
  initialView = 'configuration',
  onViewChange,
}: {
  object: FirewallObject;
  onClose: () => void;
  onNavigate: Navigate;
  initialView?: 'configuration' | 'relations' | 'references' | 'native';
  onViewChange?: (
    view: 'configuration' | 'relations' | 'references' | 'native',
  ) => void;
}) {
  const variables = useFiremonVariables();
  const { instanceId, snapshotId } = useFiremonScope();
  const [activeTab, setActiveTab] = useState<string>(initialView);
  const detail = getNetworkDetails(object.id);
  const native = getObjectNativeConfig(object.id, {
    instanceId,
    snapshotId: snapshotId ?? 0,
  });
  const relations = getNetworkRelations(object.id);
  const references = getNetworkRuleReferences(object.id);
  return (
    <Drawer
      open
      title={
        <Space>
          <Tag color="blue">{kindLabels[object.kind]}</Tag>
          <span>{object.name}</span>
        </Space>
      }
      onClose={onClose}
      size={820}
      destroyOnHidden
      rootStyle={variables}
      styles={{ wrapper: { maxWidth: '100vw' } }}
      extra={
        <Typography.Text type="secondary">
          快照 #{object.snapshotId}
        </Typography.Text>
      }
    >
      <div className="fw-network-inspector">
        <div className="fm-detail-hero">
          <div className="fw-object-name-row fw-copy-host">
            <h2 className="fm-detail-hero-title">{object.name}</h2>
            <ObjectCopyActions
              object={object}
              alwaysVisible
              onViewConfig={() => {
                setActiveTab('native');
                onViewChange?.('native');
              }}
            />
          </div>
          <Space wrap size={8}>
            <Tag>{kindLabels[object.kind]}</Tag>
            <Tag>
              {object.scope === 'shared'
                ? 'shared · 共享'
                : object.scope.replace(' / local', ' · 本地')}
            </Tag>
          </Space>
          <div className="fm-catalog-context-description">
            {object.description}
          </div>
        </div>
        <Tabs
          key={object.id}
          activeKey={activeTab}
          onChange={(key) => {
            setActiveTab(key);
            if (
              key === 'configuration' ||
              key === 'relations' ||
              key === 'references' ||
              key === 'native'
            )
              onViewChange?.(key);
          }}
          items={[
            {
              key: 'configuration',
              label: '配置详情',
              children: detail ? (
                <Configuration detail={detail} onNavigate={onNavigate} />
              ) : (
                <Empty description="请在策略工作台查看此规则" />
              ),
            },
            {
              key: 'native',
              label: '原生配置',
              children: (
                <NativeConfigPanel
                  document={native}
                  onOpenObject={(id) => {
                    const related = getNetworkObject(id);
                    if (related) onNavigate(related);
                  }}
                />
              ),
            },
            {
              key: 'relations',
              label: `关联对象 ${relations.length}`,
              children: <Relations object={object} onNavigate={onNavigate} />,
            },
            ...(object.kind === 'zone'
              ? [
                  {
                    key: 'references',
                    label: `引用策略 ${references.length}`,
                    children: (
                      <References object={object} onNavigate={onNavigate} />
                    ),
                  },
                ]
              : []),
          ]}
        />
      </div>
    </Drawer>
  );
}
