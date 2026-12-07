import {
  ClockCircleOutlined,
  ClusterOutlined,
  DatabaseOutlined,
  InfoCircleOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import { history, useLocation } from '@umijs/max';
import {
  Alert,
  Badge,
  Button,
  Card,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { activeScope, devices } from '@/services/motor/firemon/live/catalogue';
import { explicitPreviewParams } from '@/utils/navigation';
import './inventory-experience.less';

export function useFiremonScope() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const raw = params.get('instanceId') ?? String(devices[0]?.instanceId ?? '');
  const valid =
    /^[1-9][0-9]*/u.exec(raw)?.[0] === raw && Number.isSafeInteger(Number(raw));
  const device = valid
    ? devices.find((d) => d.instanceId === Number(raw))
    : undefined;
  const snapshotRaw = params.get('snapshotId');
  const snapshotFormatValid =
    snapshotRaw === null ||
    (/^[1-9][0-9]*/u.exec(snapshotRaw)?.[0] === snapshotRaw &&
      Number.isSafeInteger(Number(snapshotRaw)));
  const snapshotId =
    snapshotRaw === null
      ? (device?.snapshotId ?? null)
      : snapshotFormatValid
        ? Number(snapshotRaw)
        : null;
  const scopeValid =
    Boolean(device) &&
    snapshotFormatValid &&
    (snapshotId === device?.snapshotId ||
      (activeScope.instanceId === device?.instanceId &&
        activeScope.snapshotId === snapshotId));
  return {
    device,
    instanceId: device?.instanceId ?? 0,
    snapshotId,
    params,
    scopeValid,
  };
}

export function scopeUrl(
  path: string,
  instanceId = devices[0]?.instanceId,
  extra?: Record<string, string>,
) {
  const device = devices.find((d) => d.instanceId === instanceId);
  return `${path}?${new URLSearchParams({ ...(instanceId ? { instanceId: String(instanceId) } : {}), ...(device?.snapshotId ? { snapshotId: String(device.snapshotId) } : {}), ...extra })}`;
}

/** Only accept a return path within the reviewed firemon workspace. */
export function safeFiremonReturnPath(raw: string | null, fallback: string) {
  if (!raw?.startsWith('/firemon/')) return fallback;
  try {
    const target = new URL(raw, 'http://motor.local');
    if (
      target.origin !== 'http://motor.local' ||
      ![
        '/firemon/devices',
        '/firemon/objects',
        '/firemon/policies',
        '/firemon/governance',
      ].includes(target.pathname)
    )
      return fallback;
    return `${target.pathname}${target.search}`;
  } catch {
    return fallback;
  }
}

export default function ScopeBar({
  onMembers,
  compact = false,
}: {
  onMembers?: () => void;
  compact?: boolean;
}) {
  const { device, instanceId, snapshotId, scopeValid, params } =
    useFiremonScope();
  const location = useLocation();
  const changeInstance = (id: number) => {
    const retained: Record<string, string> = {};
    // Keep the operator's current view, but never carry a selected object or
    // a scope-specific filter into a different firewall.
    const viewKeys =
      location.pathname === '/firemon/objects'
        ? ['kind']
        : location.pathname === '/firemon/policies'
          ? ['tab', 'display']
          : location.pathname === '/firemon/governance'
            ? ['tab']
            : [];
    for (const key of viewKeys) {
      const value = params.get(key);
      if (value) retained[key] = value;
    }
    if (params.has('inventoryReturnTo')) {
      retained.inventoryReturnTo = safeFiremonReturnPath(
        params.get('inventoryReturnTo'),
        '/firemon/devices',
      );
    }
    history.push(
      scopeUrl(location.pathname, id, {
        ...retained,
        ...explicitPreviewParams(location.search),
      }),
    );
  };
  const hasEvidence = scopeValid && snapshotId !== null;
  const instanceSelect = (
    <Select
      aria-label="选择防火墙实例"
      value={device ? instanceId : undefined}
      placeholder="请选择有效实例"
      style={{ width: '100%', minWidth: 0 }}
      variant="borderless"
      options={devices.map((d) => ({
        label: d.name,
        value: d.instanceId,
      }))}
      onChange={changeInstance}
    />
  );
  if (compact)
    return (
      <Card
        variant="borderless"
        size="small"
        className="fw-scope fm-scope fm-scope-compact"
        styles={{ body: { padding: '12px 16px' } }}
      >
        <div className="fm-scope-compact-content">
          <div className="fm-scope-compact-selector">
            <ClusterOutlined className="fm-scope-compact-icon" aria-hidden />
            <span className="fw-caption">防火墙</span>
            <div className="fm-scope-selector">{instanceSelect}</div>
          </div>
          <Space size={14} wrap>
            <span className="fw-code">{device?.context ?? '—'}</span>
            <span className="fw-caption">
              快照 {snapshotId ? `#${snapshotId}` : '—'}
            </span>
            <Badge
              status={hasEvidence ? 'success' : 'warning'}
              text={hasEvidence ? '已载入' : '未载入'}
            />
            <Tooltip
              title={
                hasEvidence
                  ? `采集于 ${device?.capturedAt}；来源 ${device?.member}`
                  : '请重新选择有效设备和配置快照。'
              }
              trigger={['hover', 'focus']}
            >
              <Button
                type="text"
                size="small"
                aria-label="查看配置来源"
                icon={<InfoCircleOutlined aria-hidden />}
              />
            </Tooltip>
          </Space>
        </div>
      </Card>
    );

  return (
    <Card size="small" className="fw-scope fm-scope" variant="borderless">
      <div className="fm-scope-heading">
        <div className="fm-scope-identity">
          <span className="fm-entity-icon" aria-hidden="true">
            <ClusterOutlined />
          </span>
          <div className="fm-scope-selector">
            <Typography.Text type="secondary" className="fm-eyebrow">
              分析上下文
            </Typography.Text>
            {instanceSelect}
          </div>
        </div>
        <Space wrap size={8}>
          {device && (
            <Tag>
              {device.mode} · {device.vendor}
            </Tag>
          )}
          {device && (
            <Tag
              color={
                device.collection === '已采集'
                  ? 'success'
                  : device.collection === '部分采集'
                    ? 'warning'
                    : 'default'
              }
            >
              {device.collection}
            </Tag>
          )}
          {onMembers && device && (
            <Button icon={<SwapOutlined />} onClick={onMembers}>
              HA 成员
            </Button>
          )}
        </Space>
      </div>
      <div className="fm-scope-facts">
        <span>
          <span className="fm-fact-label">策略上下文</span>
          <strong className="fw-code">{device?.context ?? '—'}</strong>
        </span>
        <span>
          <DatabaseOutlined aria-hidden />
          <span className="fm-fact-label">快照</span>
          <strong>
            {snapshotId
              ? `#${snapshotId}${scopeValid ? '' : ' · 未载入'}`
              : scopeValid
                ? '尚未采集'
                : '未载入'}
          </strong>
        </span>
        <span>
          <ClockCircleOutlined aria-hidden />
          <span className="fm-fact-label">采集于</span>
          <strong>{hasEvidence ? device?.capturedAt : '—'}</strong>
        </span>
        <span>
          <span className="fm-fact-label">证据来源</span>
          <strong className="fw-code">
            {hasEvidence ? device?.member : '—'}
          </strong>
        </span>
      </div>
      {!scopeValid && (
        <Alert
          style={{ marginTop: 12 }}
          type="warning"
          showIcon
          title="请求的实例或快照未载入"
          description="当前页面不会静默使用另一份快照。请明确选择有效实例和快照后继续。"
        />
      )}
    </Card>
  );
}
