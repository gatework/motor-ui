import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  BranchesOutlined,
  LinkOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { history } from '@umijs/max';
import {
  Alert,
  Badge,
  Button,
  Descriptions,
  Divider,
  Drawer,
  Empty,
  Popover,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { useState } from 'react';
import {
  getObjectNativeConfig,
  getRuleNativeConfig,
} from '@/services/motor/firemon/native-config';
import {
  getGroupMember,
  getNetworkNatReferences,
  getParentGroups,
} from '@/services/motor/firemon/network-catalog';
import {
  getRuleReferences,
  objects,
  objectTypes,
} from '@/services/motor/firemon/object-catalog';
import {
  fieldLabels,
  ledgerRules,
  type PolicyField,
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
import PolicyValueCell from './PolicyValueCell';
import PolicyValueInspector from './PolicyValueInspector';
import { scopeUrl, useFiremonScope } from './ScopeBar';
import './inventory-experience.less';

export function RuleEvidence({ rule }: { rule: PolicyRule }) {
  const variables = useFiremonVariables();
  const { device, snapshotId, scopeValid } = useFiremonScope();
  const [field, setField] = useState<PolicyField>();
  const ledger = ledgerRules.find((entry) => entry.id === rule.id);
  if (field && ledger) {
    return (
      <div style={variables}>
        <Button
          type="link"
          icon={<ArrowLeftOutlined />}
          style={{ paddingLeft: 0, marginBottom: 16 }}
          onClick={() => setField(undefined)}
        >
          返回规则摘要
        </Button>
        <PolicyValueInspector
          key={`${rule.id}-${field}`}
          rule={ledger}
          field={field}
        />
      </div>
    );
  }
  return (
    <div style={variables}>
      <Space wrap>
        <Tag color="blue">规则顺序 #{rule.position}</Tag>
        <Tag color={policyAction(rule).color}>{policyAction(rule).label}</Tag>
        <Badge
          status={rule.status === 'enabled' ? 'success' : 'default'}
          text={rule.status === 'enabled' ? '启用' : '停用'}
        />
      </Space>
      <Typography.Title level={4}>{rule.name}</Typography.Title>
      <div className="fw-rule-facts">
        {[
          ['源区域', rule.from],
          ['目的区域', rule.to],
          ['日志', rule.logEvidence ?? (rule.log ? '已开启' : '未启用')],
        ].map(([label, value]) => (
          <div className="fw-rule-fact" key={label}>
            <span>{label}</span>
            <strong className="fw-code">{value}</strong>
          </div>
        ))}
      </div>
      <div className="fw-rule-value-grid">
        {(['source', 'destination', 'service'] as const).map((key) => (
          <div className="fw-rule-value-block" key={key}>
            <Typography.Text type="secondary">
              {fieldLabels[key]}
            </Typography.Text>
            {ledger ? (
              <PolicyValueCell
                values={ledger.fields[key]}
                label={`${rule.name}的${fieldLabels[key]}`}
                onExpand={() => setField(key)}
              />
            ) : (
              <div className="fw-code">{rule[key]}</div>
            )}
          </div>
        ))}
      </div>
      <Alert
        type="info"
        showIcon
        title="规则定义与流量判定分开查看"
        description="本页展示快照内的规则事实。是否命中还取决于规则顺序、地址集合和设备语义；对象被引用不等于流量已经通过。"
      />
      <Divider>配置来源</Divider>
      {!!ledger?.evidenceNotes?.length && (
        <Alert
          showIcon
          type="info"
          title="策略匹配依据"
          description={ledger.evidenceNotes.join(' · ')}
        />
      )}
      <Descriptions
        size="small"
        column={2}
        items={[
          {
            key: 'snapshot',
            label: '配置快照',
            children: scopeValid && snapshotId ? `#${snapshotId}` : '未载入',
          },
          {
            key: 'context',
            label: '策略上下文',
            children: device?.context ?? '—',
          },
          { key: 'table', label: '原生规则表', children: 'security-rulebase' },
          {
            key: 'source',
            label: '采集设备',
            children: scopeValid && snapshotId ? device?.member : '—',
          },
        ]}
      />
    </div>
  );
}

function referenceLabel(object: FirewallObject) {
  const { references: r } = object;
  if (r.coverage === 'restricted') return '受限';
  if (r.coverage === 'unknown' || r.securityPolicies === null) return '未知';
  return r.coverage === 'partial'
    ? `≥ ${r.securityPolicies}`
    : String(r.securityPolicies);
}

export function ReferenceCount({
  object,
  onOpen,
}: {
  object: FirewallObject;
  onOpen: () => void;
}) {
  const variables = useFiremonVariables();
  const { instanceId } = useFiremonScope();
  const references = getRuleReferences(object.id);
  return (
    <Popover
      trigger={['hover', 'focus']}
      placement="leftTop"
      mouseEnterDelay={0.25}
      content={
        <div className="fw-reference-preview" style={variables}>
          <Space>
            <SafetyCertificateOutlined />
            <strong>引用此对象的安全策略</strong>
            <Tag>{referenceLabel(object)} 条</Tag>
          </Space>
          <div className="fw-caption" style={{ marginTop: 6 }}>
            同一策略只计一次；可查看直接引用和经组引用
          </div>
          {references.length ? (
            references.slice(0, 4).map((rule) => (
              <div className="fw-preview-rule" key={rule.id}>
                <span className="fw-preview-index">#{rule.position}</span>
                <div>
                  <div className="fw-object-name-row fw-copy-host">
                    <Typography.Text strong>{rule.name}</Typography.Text>
                    <CopyAction
                      text={
                        getRuleNativeConfig(rule.id, {
                          instanceId,
                          snapshotId: object.snapshotId,
                        })?.text ?? ''
                      }
                      label={`复制 ${rule.name} 的配置片段`}
                    />
                  </div>
                  <div className="fw-caption">
                    {rule.from} → {rule.to}
                    <span className="fw-separator">·</span>
                    {ledgerRules
                      .find((entry) => entry.id === rule.id)
                      ?.fields.service.slice(0, 3)
                      .map((value) => value.value)
                      .join(' · ') ?? rule.service}
                    <span className="fw-separator">·</span>
                    {rule.reference === 'group'
                      ? '经组引用'
                      : rule.reference === 'both'
                        ? '直接 + 经组'
                        : '直接引用'}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div style={{ padding: '18px 0' }}>
              <Typography.Text type="secondary">
                {object.references.coverage === 'complete'
                  ? '当前范围没有已知安全策略引用。'
                  : '当前证据尚不足以确认引用总数。'}
              </Typography.Text>
              {object.references.natPolicies > 0 && (
                <div style={{ marginTop: 8 }}>
                  <Tag color="orange">
                    仍有 {object.references.natPolicies} 条 NAT 引用
                  </Tag>
                </div>
              )}
            </div>
          )}
          <Button type="link" style={{ paddingLeft: 0 }} onClick={onOpen}>
            查看完整引用与路径 <ArrowRightOutlined />
          </Button>
        </div>
      }
    >
      <Button
        type="link"
        className="fw-count-link"
        aria-label={`查看 ${object.name} 的引用策略`}
        onClick={onOpen}
      >
        {referenceLabel(object)}
        <LinkOutlined />
      </Button>
    </Popover>
  );
}

export default function ObjectInspector({
  object,
  initialView = 'object',
  onClose,
  onObjectChange,
  returnPath,
  onViewChange,
}: {
  object: FirewallObject;
  initialView?: 'object' | 'references' | 'native' | 'paths' | 'uses';
  onClose: () => void;
  onObjectChange: (object: FirewallObject) => void;
  returnPath: string;
  onViewChange?: (
    view: 'object' | 'references' | 'native' | 'paths' | 'uses',
  ) => void;
}) {
  const variables = useFiremonVariables();
  const { device, instanceId, snapshotId } = useFiremonScope();
  const [view, setView] = useState<'object' | 'references' | 'policy'>(
    initialView === 'references' ? 'references' : 'object',
  );
  const [definitionTab, setDefinitionTab] = useState(
    initialView === 'native' ||
      initialView === 'paths' ||
      initialView === 'uses'
      ? initialView
      : 'definition',
  );
  const native = getObjectNativeConfig(object.id, {
    instanceId,
    snapshotId: snapshotId ?? 0,
  });
  const [policy, setPolicy] = useState<PolicyRule>();
  const references = getRuleReferences(object.id);
  const r = object.references;
  const natReferences = getNetworkNatReferences(object.id);
  const paths = references.flatMap((rule) =>
    (rule.paths ?? []).map((path, index) => ({
      id: `${rule.id}-${index}`,
      policy: rule,
      path,
    })),
  );
  const showRule = (rule: PolicyRule) => {
    setPolicy(rule);
    setView('policy');
  };
  return (
    <Drawer
      title={
        <Space>
          <BranchesOutlined />
          对象详情 · {object.name}
        </Space>
      }
      open
      onClose={onClose}
      size={780}
      destroyOnHidden
      rootStyle={variables}
      styles={{ wrapper: { maxWidth: '100vw' } }}
      extra={<Tag color="blue">快照 #{object.snapshotId}</Tag>}
    >
      {view !== 'object' && (
        <Button
          type="link"
          icon={<ArrowLeftOutlined />}
          style={{ paddingLeft: 0 }}
          onClick={() => {
            const next = view === 'policy' ? 'references' : 'object';
            setView(next);
            onViewChange?.(next);
          }}
        >
          {view === 'policy' ? '返回引用清单' : '返回对象详情'}
        </Button>
      )}
      {view !== 'object' && (
        <div className="fw-trail">
          <Typography.Text type="secondary">{object.name}</Typography.Text>
          <ArrowRightOutlined />
          <Typography.Text
            type={view === 'references' ? undefined : 'secondary'}
          >
            引用策略
          </Typography.Text>
          {view === 'policy' && (
            <>
              <ArrowRightOutlined />
              <Typography.Text>{policy?.name}</Typography.Text>
            </>
          )}
        </div>
      )}
      {view === 'policy' && policy ? (
        <>
          <RuleEvidence key={policy.id} rule={policy} />
          {policy.paths?.length ? (
            <div className="fw-evidence fw-block-gap">
              <strong>这条策略如何引用当前对象</strong>
              {policy.paths.map((path) => (
                <div
                  key={path}
                  className="fw-code"
                  style={{ paddingTop: 12, lineHeight: 1.8 }}
                >
                  {path}
                </div>
              ))}
            </div>
          ) : null}
          <Button
            className="fw-block-gap"
            type="primary"
            block
            onClick={() =>
              history.push(
                scopeUrl('/firemon/policies', instanceId, {
                  ...(snapshotId !== null
                    ? { snapshotId: String(snapshotId) }
                    : {}),
                  ruleId: String(policy.id),
                  fromObjectId: String(object.id),
                  returnTo: returnPath,
                }),
              )
            }
          >
            在策略工作台打开
          </Button>
        </>
      ) : (
        <>
          <div className="fm-detail-hero">
            <div className="fw-object-name-row fw-copy-host">
              <h2 className="fm-detail-hero-title">{object.name}</h2>
              <ObjectCopyActions
                object={object}
                alwaysVisible
                onViewConfig={() => {
                  setDefinitionTab('native');
                  onViewChange?.('native');
                }}
              />
            </div>
            <Space wrap>
              <Tag>
                {objectTypes.find((entry) => entry.value === object.kind)
                  ?.label ?? object.kind}
              </Tag>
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
          {definitionTab !== 'native' && (
            <div className="fw-inspector-stats">
              <div className="fw-inspector-stat">
                <span className="fw-caption">使用此对象的策略</span>
                <strong>{referenceLabel(object)}</strong>
                <span className="fw-caption">
                  直接 {r.directPolicies} · 经组 {r.indirectPolicies}
                </span>
              </div>
              <div className="fw-inspector-stat">
                <span className="fw-caption">NAT 策略</span>
                <strong>{r.natPolicies}</strong>
                <span className="fw-caption">独立用途</span>
              </div>
              <div className="fw-inspector-stat">
                <span className="fw-caption">直接上级组</span>
                <strong>{r.parentGroups}</strong>
                <span className="fw-caption">直接包含此对象</span>
              </div>
            </div>
          )}
          {r.coverage !== 'complete' && (
            <Alert
              showIcon
              type="warning"
              title="引用结果不完整"
              description="当前仅列出已知引用；尚未解析或无权查看的内容不计为零。"
            />
          )}
          {view === 'object' ? (
            <Tabs
              activeKey={definitionTab}
              onChange={(tab) => {
                setDefinitionTab(tab);
                onViewChange?.(
                  tab === 'native' || tab === 'paths' || tab === 'uses'
                    ? tab
                    : 'object',
                );
              }}
              items={[
                {
                  key: 'definition',
                  label: '对象定义',
                  children: (
                    <>
                      <Descriptions
                        bordered
                        size="small"
                        column={1}
                        items={[
                          {
                            key: 'value',
                            label: object.members
                              ? '组成员'
                              : object.kind === 'service'
                                ? '协议 / 端口'
                                : '地址内容',
                            children: object.members ? (
                              <Typography.Text>
                                {object.members.length} 个直接成员，定义见下方
                              </Typography.Text>
                            ) : (
                              <div className="fw-object-definition-list">
                                {object.values.map((value) => (
                                  <div
                                    className="fw-object-definition-line fw-copy-host"
                                    key={value}
                                  >
                                    <span className="fw-code">{value}</span>
                                    <CopyAction
                                      text={value}
                                      label={`复制 ${object.name} 的定义值 ${value}`}
                                    />
                                  </div>
                                ))}
                              </div>
                            ),
                          },
                          {
                            key: 'scope',
                            label: '配置位置',
                            children:
                              object.scope === 'shared'
                                ? 'shared · 共享对象'
                                : object.scope.replace(
                                    ' / local',
                                    ' · 本地对象',
                                  ),
                          },
                          {
                            key: 'source',
                            label: '来源',
                            children: `声明对象 · ${device?.member ?? '未载入'} · 快照 #${object.snapshotId}`,
                          },
                        ]}
                      />
                      {object.members && (
                        <Table
                          className="fw-block-gap"
                          title={() => '组成员与定义值'}
                          rowKey="name"
                          pagination={false}
                          size="small"
                          dataSource={object.members.map((name) => ({
                            name,
                            object: getGroupMember(object.id, name),
                          }))}
                          columns={[
                            {
                              title: '成员名称',
                              dataIndex: 'name',
                              render: (_, item) => (
                                <div className="fw-object-name-row fw-copy-host">
                                  <Button
                                    type="link"
                                    disabled={!item.object}
                                    onClick={() => {
                                      if (item.object)
                                        onObjectChange(item.object);
                                    }}
                                  >
                                    {item.name}
                                  </Button>
                                  {item.object && (
                                    <ObjectCopyActions object={item.object} />
                                  )}
                                </div>
                              ),
                            },
                            {
                              title: '类型',
                              render: (_, item) => (
                                <Tag>
                                  {!item.object
                                    ? '未解析'
                                    : objectTypes.find(
                                        (entry) =>
                                          entry.value === item.object?.kind,
                                      )?.label}
                                </Tag>
                              ),
                            },
                            {
                              title: '定义值',
                              render: (_, item) =>
                                item.object ? (
                                  <div className="fw-object-definition-list">
                                    {item.object.values
                                      .slice(0, 3)
                                      .map((value) => (
                                        <span className="fw-code" key={value}>
                                          {value}
                                        </span>
                                      ))}
                                    {item.object.values.length > 3 && (
                                      <Typography.Text type="secondary">
                                        另 {item.object.values.length - 3}{' '}
                                        项，点击成员查看
                                      </Typography.Text>
                                    )}
                                  </div>
                                ) : (
                                  <Typography.Text type="secondary">
                                    未解析
                                  </Typography.Text>
                                ),
                            },
                          ]}
                        />
                      )}
                      <div className="fw-action-bar">
                        <Typography.Text type="secondary">
                          查看哪些安全策略正在引用此对象。
                        </Typography.Text>
                        <Button
                          type="primary"
                          onClick={() => {
                            setView('references');
                            onViewChange?.('references');
                          }}
                        >
                          查看引用策略
                        </Button>
                      </div>
                    </>
                  ),
                },
                {
                  key: 'native',
                  label: '原生配置',
                  children: (
                    <NativeConfigPanel
                      document={native}
                      onOpenObject={(id) => {
                        const related = objects.find(
                          (entry) => entry.id === id,
                        );
                        if (related) onObjectChange(related);
                      }}
                    />
                  ),
                },
                {
                  key: 'paths',
                  label: '引用路径',
                  children: (
                    <>
                      {references.some((rule) => rule.pathsIncomplete) && (
                        <Typography.Paragraph type="secondary">
                          仅展示已展开的路径。
                        </Typography.Paragraph>
                      )}
                      {paths.length ? (
                        <Table
                          rowKey="id"
                          pagination={false}
                          size="small"
                          showHeader={false}
                          dataSource={paths}
                          columns={[
                            {
                              render: (_, item) => (
                                <div>
                                  <Typography.Text strong>
                                    {item.policy.name}
                                  </Typography.Text>
                                  <div
                                    className="fw-code"
                                    style={{ marginTop: 6 }}
                                  >
                                    {item.path}
                                  </div>
                                </div>
                              ),
                            },
                            {
                              width: 96,
                              render: (_, item) => (
                                <Button
                                  type="link"
                                  onClick={() => showRule(item.policy)}
                                >
                                  查看规则
                                </Button>
                              ),
                            },
                          ]}
                        />
                      ) : (
                        <Empty
                          image={Empty.PRESENTED_IMAGE_SIMPLE}
                          description="当前没有安全策略引用路径"
                        />
                      )}
                    </>
                  ),
                },
                {
                  key: 'uses',
                  label: '其他用途',
                  children: (
                    <>
                      {r.natPolicies > 0 ? (
                        <>
                          <Typography.Paragraph type="secondary">
                            当前对象仍有 NAT
                            用途，可查看匹配条件、转换前后范围及关联接口。
                          </Typography.Paragraph>
                          <Table<FirewallObject>
                            rowKey="id"
                            size="small"
                            pagination={false}
                            dataSource={natReferences}
                            columns={[
                              {
                                title: 'NAT 策略',
                                dataIndex: 'name',
                                render: (_, entry) => (
                                  <Button
                                    type="link"
                                    onClick={() => onObjectChange(entry)}
                                  >
                                    {entry.name}
                                  </Button>
                                ),
                              },
                              {
                                title: '类型',
                                render: (_, entry) => (
                                  <Tag>
                                    {entry.kind === 'static-nat'
                                      ? '静态 NAT'
                                      : '动态 NAT'}
                                  </Tag>
                                ),
                              },
                              { title: '用途', dataIndex: 'description' },
                            ]}
                          />
                        </>
                      ) : (
                        <Alert
                          showIcon
                          type="info"
                          title="未发现已知 NAT 引用"
                          description="NAT、安全策略与组关系分别核对。是否可清理仍需收敛复核与验证。"
                        />
                      )}
                      {r.parentGroups > 0 && (
                        <Table
                          title={() => '直接上级组'}
                          className="fw-block-gap"
                          rowKey="id"
                          pagination={false}
                          size="small"
                          showHeader={false}
                          dataSource={getParentGroups(object.id)}
                          columns={[
                            {
                              dataIndex: 'name',
                              render: (_, parent) => (
                                <Button
                                  type="link"
                                  onClick={() => onObjectChange(parent)}
                                >
                                  {parent.name}
                                </Button>
                              ),
                            },
                            {
                              render: (_, parent) => (
                                <Tag>
                                  {parent.kind === 'service-group'
                                    ? '服务组'
                                    : '地址组'}
                                </Tag>
                              ),
                            },
                          ]}
                        />
                      )}
                    </>
                  ),
                },
              ]}
            />
          ) : (
            <>
              <Alert
                type="info"
                showIcon
                title="总数取规则并集，直接与经组数量可以交叠"
                description={
                  '同一规则的多个引用字段或多条组路径保留证据，但不重复增加规则计数。'
                }
              />
              <Table<PolicyRule>
                className="fw-block-gap"
                size="middle"
                rowKey="id"
                dataSource={references}
                pagination={false}
                scroll={{ x: 640 }}
                columns={[
                  {
                    title: '顺序 / 策略',
                    dataIndex: 'name',
                    render: (_, row) => (
                      <div>
                        <span className="fw-caption">#{row.position}</span>
                        <br />
                        <Button
                          type="link"
                          style={{ padding: 0 }}
                          onClick={() => showRule(row)}
                        >
                          {row.name}
                        </Button>
                      </div>
                    ),
                  },
                  {
                    title: '区域',
                    render: (_, row) => (
                      <span className="fw-code">
                        {row.from} → {row.to}
                      </span>
                    ),
                  },
                  {
                    title: '服务',
                    dataIndex: 'service',
                    render: (value) => <span className="fw-code">{value}</span>,
                  },
                  {
                    title: '引用方式',
                    render: (_, row) => (
                      <Tag
                        color={
                          row.reference === 'both'
                            ? 'purple'
                            : row.reference === 'group'
                              ? 'blue'
                              : 'default'
                        }
                      >
                        {row.reference === 'both'
                          ? '直接 + 经组'
                          : row.reference === 'group'
                            ? '经组'
                            : '直接'}
                      </Tag>
                    ),
                  },
                  {
                    title: '操作',
                    render: (_, row) => (
                      <Button
                        size="small"
                        type="link"
                        onClick={() => showRule(row)}
                      >
                        详情
                      </Button>
                    ),
                  },
                ]}
              />
              {r.natPolicies > 0 && (
                <Alert
                  className="fw-block-gap"
                  type="warning"
                  showIcon
                  title={`安全策略之外仍有 ${r.natPolicies} 条 NAT 引用`}
                />
              )}
            </>
          )}
        </>
      )}
    </Drawer>
  );
}
