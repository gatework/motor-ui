import {
  ArrowLeftOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { type ProColumns, ProTable } from '@ant-design/pro-components';
import { history, useAccess } from '@umijs/max';
import {
  Badge,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Segmented,
  Space,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { getRuleNativeConfig } from '@/services/motor/firemon/native-config';
import { objects } from '@/services/motor/firemon/object-catalog';
import {
  fieldLabels,
  type LedgerRule,
  ledgerLookupParams,
  ledgerRules,
  type PolicyField,
  policyAction,
  readLedgerLookupState,
} from '@/services/motor/firemon/policy-ledger';
import { saveTrafficDesignDraft } from '@/services/motor/firemon/traffic-design-handoff';
import { explicitPreviewParams } from '@/utils/navigation';
import CopyAction from '../components/CopyAction';
import FiremonPage, { useFiremonVariables } from '../components/FiremonPage';
import NativeConfigPanel from '../components/NativeConfigPanel';
import PolicyLedgerLookup from '../components/PolicyLedgerLookup';
import PolicyValueCell, {
  type PolicyValueMode,
} from '../components/PolicyValueCell';
import PolicyValueInspector from '../components/PolicyValueInspector';
import ScopeBar, {
  safeFiremonReturnPath,
  scopeUrl,
  useFiremonScope,
} from '../components/ScopeBar';
import TrafficBatchWorkbench from './components/TrafficBatchWorkbench';
import './policy-ledger.less';

function positiveId(raw: string | null) {
  if (!raw || /^[1-9][0-9]*/u.exec(raw)?.[0] !== raw) return undefined;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : undefined;
}

export default function FiremonPolicies() {
  const access = useAccess();
  const { device, instanceId, snapshotId, params, scopeValid } =
    useFiremonScope();
  const variables = useFiremonVariables();
  const covered = Boolean(device && scopeValid && snapshotId);
  const activeTab = ['rules', 'addresses', 'services', 'query'].includes(
    params.get('tab') ?? '',
  )
    ? (params.get('tab') ?? 'rules')
    : 'rules';
  const valueMode: PolicyValueMode =
    params.get('display') === 'objects' ? 'objects' : 'resolved';
  const selectedId = positiveId(params.get('ruleId'));
  const selectedField = (['source', 'destination', 'service'] as const).find(
    (field) => field === params.get('field'),
  );
  const fromObjectId = positiveId(params.get('fromObjectId'));
  const hasSourceReturn = Boolean(params.get('returnTo') || fromObjectId);
  const selected = covered
    ? ledgerRules.find((rule) => rule.id === selectedId)
    : undefined;
  const updateParams = (
    values: Record<string, string | undefined>,
    replace = false,
  ) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) next.delete(key);
      else next.set(key, value);
    }
    const url = `/firemon/policies?${next}`;
    if (replace) history.replace(url);
    else history.push(url);
  };
  const openRule = (id: number) =>
    updateParams({
      ruleId: String(id),
      field: undefined,
      detailTab: undefined,
    });
  const openNativeConfig = (id: number) =>
    updateParams({ ruleId: String(id), field: undefined, detailTab: 'native' });
  const openField = (id: number, field: PolicyField) =>
    updateParams({ ruleId: String(id), field, detailTab: undefined });
  const nativeConfig = (id: number) =>
    covered
      ? getRuleNativeConfig(id, {
          instanceId,
          snapshotId: snapshotId ?? 0,
          context: device?.context,
        })
      : undefined;
  const selectedNative = selected ? nativeConfig(selected.id) : undefined;
  const openDesign = () =>
    history.push(scopeUrl('/firemon/policies/design', instanceId));
  const sourceReturn = safeFiremonReturnPath(
    params.get('returnTo'),
    scopeUrl('/firemon/objects', instanceId, {
      ...(fromObjectId ? { objectId: String(fromObjectId) } : {}),
      view: 'references',
    }),
  );
  const sourcePath = sourceReturn.split('?')[0];
  const sourceReturnLabel = fromObjectId
    ? '返回对象引用'
    : sourcePath === '/firemon/governance'
      ? '返回风险与收敛'
      : sourcePath === '/firemon/objects'
        ? '返回对象工作台'
        : '返回来源页面';
  const openObject = (id: number) => {
    const object = objects.find((item) => item.id === id);
    if (!object) return;
    history.push(
      scopeUrl('/firemon/objects', instanceId, {
        objectId: String(id),
        kind: object.kind,
        policyReturnTo: `/firemon/policies?${params}`,
      }),
    );
  };
  const columns: ProColumns<LedgerRule>[] = [
    {
      title: '关键词',
      dataIndex: 'keyword',
      hideInTable: true,
      fieldProps: { placeholder: '策略名称、IP、端口或对象名称' },
    },
    {
      title: '动作',
      dataIndex: 'action',
      hideInTable: true,
      valueType: 'select',
      valueEnum: { allow: '允许', deny: '拒绝' },
    },
    {
      title: '状态',
      dataIndex: 'status',
      hideInTable: true,
      valueType: 'select',
      valueEnum: { enabled: '启用', disabled: '停用' },
    },
    {
      title: '顺序',
      dataIndex: 'position',
      search: false,
      width: 58,
      render: (value) => (
        <Typography.Text type="secondary">#{value}</Typography.Text>
      ),
    },
    {
      title: '策略名称',
      dataIndex: 'name',
      search: false,
      width: 240,
      render: (_, rule) => {
        const native = nativeConfig(rule.id);
        return (
          <div>
            <div className="fw-ledger-rule-heading fw-copy-host">
              <Button
                type="link"
                className="fw-ledger-rule-name"
                onClick={() => openRule(rule.id)}
              >
                {rule.name}
              </Button>
              <CopyAction
                text={native?.text ?? ''}
                label={`复制 ${rule.name} 配置片段`}
                tooltip="复制当前快照保留的配置片段"
                disabled={!native?.copyable}
              />
            </div>
            <div className="fw-ledger-rule-meta">
              <Badge
                status={rule.status === 'enabled' ? 'success' : 'default'}
                text={rule.status === 'enabled' ? '启用' : '停用'}
              />
              <span>{rule.owner}</span>
            </div>
          </div>
        );
      },
    },
    ...(['source', 'destination', 'service'] as const).map((field) => ({
      title:
        field === 'source'
          ? '源区域 / 地址'
          : field === 'destination'
            ? '目的区域 / 地址'
            : '应用 / 服务',
      dataIndex: field,
      search: false,
      width: 205,
      render: (_: unknown, rule: LedgerRule) => (
        <div>
          <div className="fw-ledger-field-context">
            {field === 'service' ? (
              <Tooltip title="应用是独立匹配条件；未采集不代表 any。">
                <span>
                  应用 ·{' '}
                  {nativeConfig(rule.id)?.application?.join('、') ?? '未采集'}
                </span>
              </Tooltip>
            ) : (
              <span>
                {field === 'source' ? '源区' : '目的区'} ·{' '}
                <strong>{field === 'source' ? rule.from : rule.to}</strong>
              </span>
            )}
          </div>
          <PolicyValueCell
            values={rule.fields[field]}
            label={fieldLabels[field]}
            mode={valueMode}
            onExpand={() => openField(rule.id, field)}
          />
        </div>
      ),
    })),
    {
      title: '动作 / 日志',
      key: 'decision',
      search: false,
      width: 110,
      render: (_, rule) => (
        <Space orientation="vertical" size={7}>
          <Tag color={policyAction(rule).color}>{policyAction(rule).label}</Tag>
          <Tooltip title={rule.logEvidence}>
            <Typography.Text type="secondary" className="fw-ledger-log-state">
              {rule.log ? '日志开启' : '日志关闭'}
            </Typography.Text>
          </Tooltip>
        </Space>
      ),
    },
    {
      title: '操作',
      valueType: 'option',
      fixed: 'right',
      width: 90,
      render: (_, rule) => (
        <Space orientation="vertical" size={2}>
          <Button type="link" size="small" onClick={() => openRule(rule.id)}>
            详情
          </Button>
          <Button
            type="link"
            size="small"
            aria-label={`查看 ${rule.name} 配置片段`}
            onClick={() => openNativeConfig(rule.id)}
          >
            原生配置
          </Button>
        </Space>
      ),
    },
  ];
  return (
    <FiremonPage
      title={activeTab === 'query' ? '策略查询' : '策略工作台'}
      breadcrumb={{
        items: [
          { title: '网络安全' },
          { title: activeTab === 'query' ? '策略查询' : '策略工作台' },
        ],
      }}
      extra={
        activeTab === 'query' ? undefined : (
          <Space wrap>
            <Button
              icon={<PlusOutlined />}
              disabled={!covered || !access.canFiremonDesign}
              onClick={openDesign}
            >
              新建策略设计
            </Button>
            <Button
              type="primary"
              icon={<SearchOutlined />}
              disabled={!scopeValid || !access.canFiremonQuery}
              onClick={() =>
                updateParams(
                  {
                    tab: 'query',
                    ruleId: undefined,
                    field: undefined,
                    detailTab: undefined,
                  },
                  true,
                )
              }
            >
              批量查询与设计
            </Button>
          </Space>
        )
      }
    >
      <ScopeBar compact={activeTab === 'query'} />
      {!scopeValid ? (
        <Card variant="borderless">
          <Empty
            description={
              scopeValid
                ? '当前实例尚无已发布策略台账'
                : '快照与实例不匹配，请重新选择上下文'
            }
          />
        </Card>
      ) : (
        <>
          {hasSourceReturn && (
            <Button
              type="link"
              icon={<ArrowLeftOutlined />}
              style={{ paddingLeft: 0, marginBottom: 12 }}
              onClick={() => history.push(sourceReturn)}
            >
              {sourceReturnLabel}
            </Button>
          )}
          <Tabs
            activeKey={activeTab}
            onChange={(tab) =>
              updateParams(
                {
                  tab,
                  ruleId: undefined,
                  field: undefined,
                  detailTab: undefined,
                },
                true,
              )
            }
            items={[
              {
                key: 'rules',
                label: '策略清单',
                children: covered ? (
                  <>
                    <ProTable<LedgerRule>
                      key={`${String(instanceId)}-${snapshotId}`}
                      rowKey="id"
                      rowClassName={(rule) =>
                        rule.status === 'disabled'
                          ? 'fw-ledger-rule-disabled'
                          : ''
                      }
                      columns={columns}
                      size="middle"
                      headerTitle={
                        <Space>
                          <span>策略清单</span>
                          <Tag>快照内 {ledgerRules.length} 条</Tag>
                        </Space>
                      }
                      form={{
                        name: `motor-firemon-policy-search-${instanceId}-${snapshotId}`,
                        initialValues: {
                          keyword: params.get('keyword') ?? undefined,
                          action: params.get('action') ?? undefined,
                          status: params.get('status') ?? undefined,
                        },
                      }}
                      onSubmit={(values) =>
                        updateParams(
                          {
                            keyword: values.keyword,
                            action: values.action,
                            status: values.status,
                          },
                          true,
                        )
                      }
                      onReset={() =>
                        updateParams(
                          {
                            keyword: undefined,
                            action: undefined,
                            status: undefined,
                          },
                          true,
                        )
                      }
                      search={{
                        labelWidth: 'auto',
                        defaultCollapsed: false,
                        span: { xs: 24, sm: 12, md: 12, lg: 8, xl: 6, xxl: 6 },
                      }}
                      scroll={{ x: 1130 }}
                      pagination={{ pageSize: 10 }}
                      options={{ density: false, fullScreen: false }}
                      request={async (query) => {
                        const keyword = String(query.keyword ?? '')
                          .trim()
                          .toLowerCase();
                        const filtered = ledgerRules.filter((rule) => {
                          const content = [
                            rule.name,
                            rule.source,
                            rule.destination,
                            rule.service,
                            ...Object.values(rule.fields).flatMap((values) =>
                              values.flatMap((value) => [
                                value.value,
                                ...value.origins.map((origin) =>
                                  origin.path.join(' '),
                                ),
                              ]),
                            ),
                          ]
                            .join(' ')
                            .toLowerCase();
                          return (
                            (!keyword || content.includes(keyword)) &&
                            (!query.action ||
                              (rule.actionKnown !== false &&
                                rule.action === query.action)) &&
                            (!query.status || rule.status === query.status)
                          );
                        });
                        const start =
                          ((query.current ?? 1) - 1) * (query.pageSize ?? 10);
                        return {
                          data: filtered.slice(
                            start,
                            start + (query.pageSize ?? 10),
                          ),
                          total: filtered.length,
                          success: true,
                        };
                      }}
                      toolBarRender={() => [
                        <Typography.Text
                          key="density"
                          type="secondary"
                          className="fw-ledger-toolbar-note"
                        >
                          原生顺序 · 每格最多 3 项
                        </Typography.Text>,
                        <Segmented<PolicyValueMode>
                          key="mode"
                          value={valueMode}
                          onChange={(display) =>
                            updateParams({ display }, true)
                          }
                          options={[
                            { value: 'resolved', label: '解析值' },
                            { value: 'objects', label: '对象名称' },
                          ]}
                        />,
                      ]}
                    />
                    <div className="fw-caption" style={{ marginTop: 12 }}>
                      按设备规则顺序从上向下显示。切换“对象名称”可对照设备配置；
                      “解析值”直接查看
                      IP、网段和协议/端口。悬停字段可复制，展开后查看全部值与引用对象。
                    </div>
                  </>
                ) : (
                  <Card variant="borderless">
                    <Empty description="当前实例尚无已发布策略台账，可使用批量查询录入需求" />
                  </Card>
                ),
              },
              {
                key: 'addresses',
                label: '地址台账',
                children: covered ? (
                  <PolicyLedgerLookup
                    kind="address"
                    state={readLedgerLookupState(params, 'address')}
                    onStateChange={(state) =>
                      updateParams(ledgerLookupParams('address', state), true)
                    }
                    onOpenRule={openRule}
                    onExpand={openField}
                  />
                ) : (
                  <Card variant="borderless">
                    <Empty description="当前实例尚无已发布策略台账，可使用批量查询录入需求" />
                  </Card>
                ),
              },
              {
                key: 'services',
                label: '服务台账',
                children: covered ? (
                  <PolicyLedgerLookup
                    kind="service"
                    state={readLedgerLookupState(params, 'service')}
                    onStateChange={(state) =>
                      updateParams(ledgerLookupParams('service', state), true)
                    }
                    onOpenRule={openRule}
                    onExpand={openField}
                  />
                ) : (
                  <Card variant="borderless">
                    <Empty description="当前实例尚无已发布策略台账，可使用批量查询录入需求" />
                  </Card>
                ),
              },
              {
                key: 'query',
                label: '策略查询',
                children: (
                  <TrafficBatchWorkbench
                    key={`${String(instanceId)}-${snapshotId}`}
                    scope={{ instanceId, snapshotId, context: device?.context }}
                    canQuery={access.canFiremonQuery}
                    canDesign={access.canFiremonDesign}
                    restoreDraftId={params.get('restoreDraft') ?? undefined}
                    onCreateDesign={async (selection, sourceOrderId) => {
                      const draftId = await saveTrafficDesignDraft(
                        selection,
                        sourceOrderId,
                      );
                      return scopeUrl('/firemon/policies/design', instanceId, {
                        batchDraft: draftId,
                        snapshotId: String(snapshotId),
                        ...explicitPreviewParams(history.location.search),
                      });
                    }}
                  />
                ),
              },
            ]}
          />
        </>
      )}
      <Drawer
        title={
          selected && selectedField
            ? `${fieldLabels[selectedField]} · 全部定义值`
            : '策略详情'
        }
        open={params.has('ruleId')}
        onClose={() =>
          updateParams(
            { ruleId: undefined, field: undefined, detailTab: undefined },
            true,
          )
        }
        size={850}
        destroyOnHidden
        rootStyle={variables}
        extra={selected && <Tag>快照 #{snapshotId}</Tag>}
      >
        {selected ? (
          <>
            {selectedField ? (
              <>
                <Button
                  type="link"
                  icon={<ArrowLeftOutlined />}
                  style={{ paddingLeft: 0, marginBottom: 12 }}
                  onClick={() => updateParams({ field: undefined }, true)}
                >
                  返回策略详情
                </Button>
                <PolicyValueInspector
                  key={String(selected.id) + selectedField}
                  rule={selected}
                  field={selectedField}
                  onOpenObject={openObject}
                />
              </>
            ) : (
              <>
                <Space wrap>
                  <Tag color="blue">规则顺序 #{selected.position}</Tag>
                  <Tag color={policyAction(selected).color}>
                    {policyAction(selected).label}
                  </Tag>
                  <Badge
                    status={
                      selected.status === 'enabled' ? 'success' : 'default'
                    }
                    text={selected.status === 'enabled' ? '启用' : '停用'}
                  />
                </Space>
                <div className="fw-ledger-detail-heading">
                  <Typography.Title level={4}>{selected.name}</Typography.Title>
                  <CopyAction
                    text={selectedNative?.text ?? ''}
                    label="复制本条配置片段"
                    tooltip="复制本规则已知字段，不包含依赖对象定义"
                    className="fw-copy-always"
                    disabled={!selectedNative?.copyable}
                  />
                </div>
                <Tabs
                  activeKey={
                    params.get('detailTab') === 'native' ? 'native' : 'overview'
                  }
                  onChange={(tab) =>
                    updateParams(
                      { detailTab: tab === 'native' ? 'native' : undefined },
                      true,
                    )
                  }
                  items={[
                    {
                      key: 'overview',
                      label: '规则信息',
                      children: (
                        <>
                          <Descriptions
                            size="small"
                            column={2}
                            items={[
                              {
                                key: 'sourceZone',
                                label: '源区域',
                                children: selected.from,
                              },
                              {
                                key: 'destinationZone',
                                label: '目的区域',
                                children: selected.to,
                              },
                              {
                                key: 'owner',
                                label: '负责人',
                                children: selected.owner || '未提供',
                              },
                              {
                                key: 'scope',
                                label: '上下文',
                                children: device?.context || '默认',
                              },
                              {
                                key: 'log',
                                label: '日志记录',
                                children: selected.logEvidence ?? '未提供',
                              },
                              {
                                key: 'application',
                                label: '应用',
                                children: selectedNative?.application
                                  ? selectedNative.application.join('、') ||
                                    '任意应用'
                                  : '未提供',
                              },
                            ]}
                          />
                          {!!selected.evidenceNotes?.length && (
                            <Typography.Paragraph type="secondary">
                              {selected.evidenceNotes.join(' · ')}
                            </Typography.Paragraph>
                          )}
                          <div
                            className="fw-ledger-details-grid"
                            style={{ marginTop: 22 }}
                          >
                            {(
                              ['source', 'destination', 'service'] as const
                            ).map((field) => (
                              <div
                                className="fw-ledger-detail-block"
                                key={field}
                              >
                                <div className="fw-ledger-detail-label">
                                  {fieldLabels[field]} ·{' '}
                                  {selected.fields[field].length} 项
                                </div>
                                <PolicyValueCell
                                  values={selected.fields[field]}
                                  label={fieldLabels[field]}
                                  onExpand={() => openField(selected.id, field)}
                                />
                              </div>
                            ))}
                          </div>
                          <Typography.Paragraph
                            type="secondary"
                            style={{ marginTop: 20 }}
                          >
                            地址和服务各预览 3
                            项，展开可查看全部范围与引用对象。
                            策略顺序、应用条件和 NAT 共同影响最终匹配结果。
                          </Typography.Paragraph>
                        </>
                      ),
                    },
                    {
                      key: 'native',
                      label: '原生配置',
                      children: (
                        <NativeConfigPanel
                          document={selectedNative}
                          onOpenObject={openObject}
                        />
                      ),
                    },
                  ]}
                />
              </>
            )}
            {hasSourceReturn && (
              <Button
                block
                className="fw-block-gap"
                icon={<ArrowLeftOutlined />}
                onClick={() => history.push(sourceReturn)}
              >
                {sourceReturnLabel}
              </Button>
            )}
          </>
        ) : (
          <Empty description="当前快照中无法定位此规则，未加载其他实例的数据" />
        )}
      </Drawer>
    </FiremonPage>
  );
}
