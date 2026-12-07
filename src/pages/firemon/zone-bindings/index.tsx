import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  PartitionOutlined,
  SaveOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { history, useAccess } from '@umijs/max';
import {
  Alert,
  App,
  Badge,
  Button,
  Card,
  Collapse,
  Empty,
  Form,
  Input,
  Result,
  Skeleton,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useFiremonInventory } from '@/services/motor/firemon/live/provider';
import type { Domain } from '@/services/motor/firemon/live/wire';
import type { FirewallDevice } from '@/services/motor/firemon/types';
import CopyAction from '../components/CopyAction';
import FiremonPage from '../components/FiremonPage';
import ScopeBar, { scopeUrl, useFiremonScope } from '../components/ScopeBar';
import {
  formatIpv4Range,
  parseIpv4Cidrs,
  previewZoneRanges,
  type ZoneRangePreview,
} from './range-preview';
import {
  type Drafts,
  readSettings,
  saveZoneSettings,
  type ZoneSettings,
  type ZoneValues,
  zoneRows,
  zoneValues,
} from './settings';
import './style.less';

type ZoneKey = string;
type Preview = {
  zone: ZoneKey;
  values: ZoneValues;
  result?: ZoneRangePreview;
  error?: string;
};
const makePreview = (zone: ZoneKey, values: ZoneValues): Preview => {
  try {
    return {
      zone,
      values,
      result: previewZoneRanges(
        values.included,
        values.excluded,
        values.routeExclusions,
      ),
    };
  } catch (e) {
    return {
      zone,
      values,
      error: e instanceof Error ? e.message : '请核实地址范围',
    };
  }
};
function cidrValidator(required = false) {
  return async (_rule: unknown, value: unknown) => {
    parseIpv4Cidrs(String(value ?? ''), required);
  };
}

function ZoneEditor({
  device,
  snapshotId,
  coverage,
  domain,
  onSaved,
}: {
  device: FirewallDevice;
  snapshotId: number;
  coverage: ZoneSettings;
  domain: Domain;
  onSaved: () => Promise<void>;
}) {
  const { modal, message } = App.useApp();
  const [form] = Form.useForm<ZoneValues>();
  const access = useAccess();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const zones = useMemo(() => zoneRows(coverage), [coverage]);
  const [zone, setZone] = useState(zones[0].key);
  const [routeText, setRouteText] = useState(
    (domain.ignoredOwnershipRoutes ?? []).join('\n'),
  );
  const initialValues = (key: ZoneKey) => ({
    ...zoneValues(coverage, domain, key),
    routeExclusions: routeText,
  });
  const [keyword, setKeyword] = useState('');
  const [dirty, setDirty] = useState(false);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [expandedRanges, setExpandedRanges] = useState(false);
  const [preview, setPreview] = useState<Preview>(() => {
    return makePreview(zone, initialValues(zone));
  });
  const [previewCurrent, setPreviewCurrent] = useState(true);
  const currentZone = zones.find((item) => item.key === zone) ?? zones[0];
  const hasDrafts = Object.keys(drafts).length > 0;
  const visibleZones = zones.filter((item) =>
    `${item.key} ${item.label} ${item.networks.join(' ')}`
      .toLowerCase()
      .includes(keyword.trim().toLowerCase()),
  );

  useEffect(() => {
    if (!dirty && !hasDrafts) return;
    let confirming = false;
    const unblock = history.block((transition) => {
      if (confirming) return;
      confirming = true;
      modal.confirm({
        title: dirty ? '离开并放弃未暂存的修改？' : '离开并清除本页草稿？',
        content:
          '当前范围设计仅保存在本页。离开页面、切换防火墙或刷新后，未提交的内容将被清除。',
        okText: '放弃并离开',
        cancelText: '继续编辑',
        onOk: () => {
          setDirty(false);
          setDrafts({});
          unblock();
          transition.retry();
        },
        onCancel: () => {
          confirming = false;
        },
      });
    });
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      unblock();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [dirty, hasDrafts, modal]);

  const restorePreview = (next: ZoneKey, values: ZoneValues) => {
    setPreview(makePreview(next, values));
    setPreviewCurrent(true);
    setExpandedRanges(false);
  };

  const selectZone = (next: ZoneKey) => {
    if (next === zone) return;
    const change = () => {
      const values = {
        ...(drafts[next] ?? initialValues(next)),
        routeExclusions: routeText,
      };
      setZone(next);
      form.resetFields();
      form.setFieldsValue(values);
      restorePreview(next, values);
      setDirty(false);
    };
    if (!dirty) {
      change();
      return;
    }
    modal.confirm({
      title: '切换区域并放弃未暂存的修改？',
      content: `当前 ${zone} 区域有未暂存内容。已经暂存的本页草稿仍可继续查看。`,
      okText: '放弃并切换',
      cancelText: '继续编辑',
      onOk: change,
    });
  };

  const previewImpact = async () => {
    try {
      const validated = await form.validateFields();
      const values: ZoneValues = {
        ...initialValues(zone),
        ...form.getFieldsValue(true),
        ...validated,
      };
      restorePreview(zone, values);
    } catch {
      // Form validators retain field-specific errors, including unsupported IPv6.
    }
  };

  const saveDraft = () => {
    if (!previewCurrent || !preview.result) return;
    setRouteText(preview.values.routeExclusions);
    setDrafts((current) => ({ ...current, [zone]: { ...preview.values } }));
    setDirty(false);
    void message.success(
      '已暂存到本页草稿。可切换区域继续设计；离开页面或刷新前会提醒。',
    );
  };

  const publish = async () => {
    if (busy || dirty || !hasDrafts) return;
    setBusy(true);
    setError('');
    try {
      await saveZoneSettings(
        device.instanceId,
        coverage,
        domain,
        drafts,
        routeText,
      );
      setDrafts({});
      setDirty(false);
      await onSaved();
      void message.success('区域与管理域范围已保存');
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存范围失败');
    } finally {
      setBusy(false);
    }
  };
  const result = preview.result;
  return (
    <div className="fm-zone-layout">
      <nav className="fm-zone-nav" aria-label="选择安全区域">
        <div className="fm-zone-nav-heading">
          <Space size={8}>
            <PartitionOutlined />
            <Typography.Text strong>安全区域</Typography.Text>
            <Tag>{zones.length}</Tag>
          </Space>
          <Typography.Text type="secondary">来自当前配置快照</Typography.Text>
        </div>
        <div className="fm-zone-search">
          <Input
            allowClear
            aria-label="搜索安全区域"
            prefix={<SearchOutlined />}
            placeholder="搜索区域或网段"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
        </div>
        <div className="fm-zone-list">
          {visibleZones.map((item) => (
            <button
              type="button"
              key={item.key}
              className={`fm-zone-item${zone === item.key ? ' is-active' : ''}`}
              aria-pressed={zone === item.key}
              onClick={() => selectZone(item.key)}
            >
              <span className="fm-zone-item-title">
                <strong>{item.key}</strong>
                {drafts[item.key] ? (
                  <Badge status="processing" text="草稿" />
                ) : (
                  <span>{item.networks.length} 个网段</span>
                )}
              </span>
              <span className="fm-zone-item-label">{item.label}</span>
              <span className="fm-zone-item-network fw-code">
                {item.networks[0] ?? '未识别网段'}
                {item.networks.length > 1
                  ? ` +${item.networks.length - 1}`
                  : ''}
              </span>
            </button>
          ))}
          {visibleZones.length === 0 && (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="未找到匹配区域"
            >
              <Button size="small" onClick={() => setKeyword('')}>
                清除搜索
              </Button>
            </Empty>
          )}
        </div>
        <div className="fm-zone-nav-note">
          区域归属按逻辑防火墙与策略上下文管理，HA 成员共用同一份范围设计。
        </div>
      </nav>
      <div className="fm-zone-workspace">
        <Card
          className="fm-zone-card"
          title={
            <Space size={10}>
              <span className="fw-code">{zone}</span>
              <Typography.Text type="secondary">
                {currentZone.label}
              </Typography.Text>
            </Space>
          }
          extra={
            <Tag
              color={
                dirty ? 'warning' : drafts[zone] ? 'processing' : 'default'
              }
            >
              {dirty
                ? '有未暂存修改'
                : drafts[zone]
                  ? '本页草稿已暂存'
                  : '范围设计'}
            </Tag>
          }
        >
          {error && <Alert type="error" title={error} showIcon />}
          <div className="fm-zone-context-line">
            <span>
              {currentZone.interfaceCount} 个成员接口 ·{' '}
              {currentZone.networks.length} 个配置网段
            </span>
            <Button
              type="link"
              size="small"
              disabled={!currentZone.id}
              onClick={() =>
                history.push(
                  scopeUrl('/firemon/objects', device.instanceId, {
                    snapshotId: String(snapshotId),
                    kind: 'zone',
                    objectId: String(currentZone.id),
                  }),
                )
              }
            >
              查看区域对象 <ArrowRightOutlined />
            </Button>
          </div>
          <Form<ZoneValues>
            form={form}
            name={`motor-firemon-zone-scope-${device.instanceId}`}
            layout="vertical"
            disabled={!access.canFiremonEdit || busy}
            initialValues={initialValues(zone)}
            onValuesChange={() => {
              setDirty(true);
              setPreviewCurrent(false);
            }}
          >
            <div className="fm-zone-form-grid">
              <Form.Item
                name="included"
                label="包含网段"
                rules={[{ validator: cidrValidator(true) }]}
                extra="每行一个 IPv4 CIDR；重复或重叠的地址只计一次。"
              >
                <Input.TextArea
                  autoSize={{ minRows: 5, maxRows: 9 }}
                  className="fw-code"
                  placeholder="例如 10.64.20.0/24"
                  spellCheck={false}
                />
              </Form.Item>
              <Form.Item
                name="excluded"
                label="区域排除"
                rules={[{ validator: cidrValidator() }]}
                extra="从本条区域归属中减去这些地址，不改变设备转发。"
              >
                <Input.TextArea
                  autoSize={{ minRows: 5, maxRows: 9 }}
                  className="fw-code"
                  placeholder="例如 10.64.20.0/28；留空表示不排除"
                  spellCheck={false}
                />
              </Form.Item>
            </div>
            <div className="fm-zone-protection">
              <div>
                <Typography.Text strong>参与保护范围</Typography.Text>
                <div className="fm-zone-help">
                  控制本条设计是否参与保护范围分析，不会删除包含网段，也不等同于放行或拒绝流量。
                </div>
              </div>
              <Form.Item name="protected" valuePropName="checked" noStyle>
                <Switch
                  aria-label="参与保护范围"
                  checkedChildren="参与"
                  unCheckedChildren="不参与"
                />
              </Form.Item>
            </div>
            <Form.Item name="reason" label="调整说明" style={{ marginTop: 20 }}>
              <Input
                placeholder="说明范围调整的业务原因，方便后续复核"
                maxLength={200}
                showCount
              />
            </Form.Item>
            <Collapse
              ghost
              items={[
                {
                  key: 'advanced',
                  label: '高级设置 · 路由归属推断排除',
                  forceRender: true,
                  children: (
                    <Form.Item
                      name="routeExclusions"
                      label="忽略的精确路由前缀"
                      rules={[{ validator: cidrValidator() }]}
                      extra={`应用于管理域 ${domain.name} 下的实例，仅影响路由归属推断。`}
                    >
                      <Input.TextArea
                        rows={2}
                        className="fw-code"
                        placeholder="每行一个精确路由前缀；留空表示不忽略"
                        spellCheck={false}
                      />
                    </Form.Item>
                  ),
                },
              ]}
            />
          </Form>
          <div className="fm-zone-action-bar">
            <Typography.Text type="secondary">
              IPv4 本地集合预览 · 不修改设备
            </Typography.Text>
            <Space wrap>
              <Button
                disabled={!dirty}
                onClick={() => {
                  const values = {
                    ...(drafts[zone] ?? initialValues(zone)),
                    routeExclusions: routeText,
                  };
                  form.resetFields();
                  form.setFieldsValue(values);
                  setDirty(false);
                  restorePreview(zone, values);
                }}
              >
                重置修改
              </Button>
              <Button
                type="primary"
                icon={<ArrowRightOutlined />}
                onClick={() => {
                  void previewImpact();
                }}
              >
                预览影响
              </Button>
            </Space>
          </div>
        </Card>
        <Card
          className="fm-zone-card"
          title="范围影响预览"
          extra={
            <Tag color={previewCurrent ? 'processing' : 'warning'}>
              {previewCurrent ? '本地计算' : '待重新预览'}
            </Tag>
          }
        >
          {!previewCurrent ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="范围已修改，请重新预览后暂存。"
            >
              <Button
                onClick={() => {
                  void previewImpact();
                }}
              >
                更新预览
              </Button>
            </Empty>
          ) : !result ? (
            <Alert
              type="info"
              showIcon
              title="当前范围尚未生成预览"
              description={preview.error}
            />
          ) : (
            <>
              <div className="fm-zone-result-metrics">
                <div>
                  <span>包含地址</span>
                  <strong>
                    {result.includedAddressCount.toLocaleString('zh-CN')}
                  </strong>
                  <small>包含网段去重后的并集</small>
                </div>
                <div>
                  <span>实际扣除</span>
                  <strong>
                    {result.removedAddressCount.toLocaleString('zh-CN')}
                  </strong>
                  <small>排除与包含集合的交集</small>
                </div>
                <div className="fm-zone-result-final">
                  <span>有效范围</span>
                  <strong>
                    {result.effectiveAddressCount.toLocaleString('zh-CN')}
                  </strong>
                  <small>{result.ranges.length} 段连续地址范围</small>
                </div>
              </div>
              <div className="fm-zone-count-note">
                统计为地址集合大小，含网络地址与广播地址，不表示可用主机数。
              </div>
              {result.outsideExclusionAddressCount > 0 && (
                <Alert
                  style={{ marginBottom: 16 }}
                  showIcon
                  type="warning"
                  title={`排除中有 ${result.outsideExclusionAddressCount.toLocaleString('zh-CN')} 个地址不在包含范围内`}
                  description="这些地址不会改变本条区域绑定。请核对是否选错区域或填写了过宽的前缀。"
                />
              )}
              {result.effectiveAddressCount === 0 ? (
                <Alert
                  showIcon
                  type="warning"
                  title="排除后为空集合"
                  description="本条设计将不再提供地址归属。请复核包含与排除范围，空集合不代表设备没有流量。"
                />
              ) : (
                <div className="fm-zone-effective-ranges">
                  <div className="fm-section-heading">
                    <Typography.Text strong>
                      排除后的有效地址范围
                    </Typography.Text>
                    <CopyAction
                      className="fw-copy-always"
                      text={result.effectiveCidrs.join('\n')}
                      label="复制有效范围的全部 CIDR"
                    />
                  </div>
                  {(expandedRanges
                    ? result.ranges
                    : result.ranges.slice(0, 3)
                  ).map((range) => (
                    <div
                      className="fm-zone-range fw-copy-host"
                      key={`${range.start}:${range.end}`}
                    >
                      <span className="fw-code">{formatIpv4Range(range)}</span>
                      <CopyAction
                        text={formatIpv4Range(range)}
                        label={`复制地址范围 ${formatIpv4Range(range)}`}
                      />
                    </div>
                  ))}
                  {result.ranges.length > 3 && (
                    <Button
                      type="link"
                      size="small"
                      style={{ paddingLeft: 0 }}
                      onClick={() => setExpandedRanges((current) => !current)}
                    >
                      {expandedRanges
                        ? '收起地址范围'
                        : `展开全部 ${result.ranges.length} 段`}
                    </Button>
                  )}
                </div>
              )}
              <div className="fm-zone-preview-settings">
                <div>
                  <span>保护范围</span>
                  <Tag color={preview.values.protected ? 'blue' : 'default'}>
                    {preview.values.protected ? '参与分析' : '不参与分析'}
                  </Tag>
                </div>
                <div>
                  <span>路由推断排除</span>
                  <strong>
                    {result.routeExclusionCidrs.length > 0
                      ? `${result.routeExclusionCidrs.length} 个精确前缀`
                      : '未设置'}
                  </strong>
                </div>
                <div>
                  <span>区域</span>
                  <strong className="fw-code">
                    {preview.zone} / {device.context}
                  </strong>
                </div>
              </div>
              <div className="fm-operator-note">
                预览只计算本条人工绑定的包含与排除集合。跨区域归属、动态路由与实际流量需结合对应分析证据确认。
              </div>
              <div className="fm-zone-action-bar">
                <Typography.Text type="secondary">
                  <CheckCircleOutlined /> 本页草稿 · 离开或刷新前会提醒
                </Typography.Text>
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  disabled={!access.canFiremonEdit || busy}
                  onClick={saveDraft}
                >
                  暂存本页草稿
                </Button>
              </div>
            </>
          )}
          {hasDrafts && (
            <div className="fm-zone-action-bar">
              <Typography.Text type="secondary">
                待保存 {Object.keys(drafts).length} 个区域
              </Typography.Text>
              <Button
                type="primary"
                icon={<SaveOutlined />}
                loading={busy}
                disabled={dirty || !access.canFiremonEdit}
                onClick={() => void publish()}
              >
                保存范围设置
              </Button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function ZoneBindingsPage() {
  const { device, instanceId, snapshotId, scopeValid } = useFiremonScope();
  const inventory = useFiremonInventory();
  const domainId = inventory.devices.find(
    (item) => item.instanceId === instanceId,
  )?.instance.domainId;
  const supported = Boolean(device && scopeValid && snapshotId && domainId);
  const settings = useQuery({
    queryKey: ['firemon-zone-settings', instanceId, snapshotId, domainId],
    enabled: supported,
    queryFn: ({ signal }) => readSettings(instanceId, domainId ?? 0, signal),
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
  const state = settings.data;
  return (
    <FiremonPage
      title="区域与网段"
      subTitle="确定区域的地址归属，预览包含与排除后的有效范围"
    >
      <ScopeBar />
      {supported && settings.isPending ? (
        <Card>
          <Skeleton active />
        </Card>
      ) : settings.isError ? (
        <Alert
          type="error"
          showIcon
          title={settings.error.message}
          action={<Button onClick={() => void settings.refetch()}>重试</Button>}
        />
      ) : supported &&
        state &&
        state.coverage.snapshotId === snapshotId &&
        state.coverage.zones.length &&
        device &&
        snapshotId ? (
        <ZoneEditor
          key={`${instanceId}:${snapshotId}:${state.coverage.version}`}
          device={device}
          snapshotId={snapshotId}
          coverage={state.coverage}
          domain={state.domain}
          onSaved={async () => {
            await settings.refetch({ throwOnError: true });
            await inventory.refresh();
          }}
        />
      ) : (
        <Card>
          <Result
            status="info"
            title={
              device
                ? '当前上下文暂无可编辑的区域范围'
                : '请选择有效的防火墙实例'
            }
            subTitle="区域设置以实例当前快照中的安全区域为依据。"
          />
        </Card>
      )}
    </FiremonPage>
  );
}
