import {
  ClockCircleOutlined,
  FileSearchOutlined,
  PlusOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { history, useModel } from '@umijs/max';
import {
  Alert,
  App,
  Badge,
  Button,
  Card,
  DatePicker,
  Empty,
  Input,
  Popconfirm,
  Result,
  Segmented,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { type Key, useEffect, useMemo, useRef, useState } from 'react';
import {
  approveException,
  type GovernanceRecord,
  governanceModels,
  jobPending,
  cleanupCandidates as makeCandidates,
  revokeException as revokeApproved,
  runLifecycle,
  runRiskReview,
  saveRiskSettings,
  servicesIn,
} from '@/services/motor/firemon/governance-api';
import { useFiremonInventory } from '@/services/motor/firemon/live/provider';
import {
  exceptionLabels,
  findingLabels,
  type PortDefinition,
  type RiskControl,
  type RiskException,
  type RiskFinding,
  severityLabels,
} from '@/services/motor/firemon/risk-governance';
import { hasPermission } from '@/utils/permission';
import FiremonPage from '../components/FiremonPage';
import ScopeBar, { scopeUrl, useFiremonScope } from '../components/ScopeBar';
import {
  type CleanupCandidate,
  ConvergencePlanDrawer,
  ExceptionDetails,
} from './RiskDetailDrawers';
import {
  ControlEditor,
  defaultControl,
  ExceptionEditor,
  instantTime,
  localTime,
  PortLibrary,
} from './RiskEditors';
import RiskFindingDrawer from './RiskFindingDrawer';
import {
  clockLabel,
  exceptionColor,
  statusColor,
  ValueLines,
} from './RiskPresentation';
import {
  useConvergenceReviews,
  useGovernanceReview,
} from './useGovernanceReviews';
import './risk-governance.less';

function GovernanceWorkspace({
  instanceId,
  snapshotId,
  initialTab,
  initialFinding,
  initialPanel,
  initialView,
  initialKeyword,
  initialSeverity,
  initialReviewTime,
}: {
  instanceId: number;
  snapshotId: number;
  initialTab: string;
  initialFinding: string | null;
  initialPanel: string | null;
  initialView: string;
  initialKeyword: string;
  initialSeverity: string;
  initialReviewTime: string | null;
}) {
  const { message } = App.useApp();
  const inventory = useFiremonInventory();
  const { initialState } = useModel('@@initialState');
  const review = useGovernanceReview(snapshotId, initialReviewTime);
  const data = review.value;
  const [savedSettings, setSavedSettings] =
    useState<GovernanceRecord['settings']>();
  const { ports, controls, settingsVersion, findings, exceptions } = useMemo(
    () => governanceModels(data, inventory.ledgerRules, savedSettings),
    [data, inventory.ledgerRules, savedSettings],
  );
  const now = data?.at ?? initialReviewTime ?? new Date().toISOString();
  const canManage = Boolean(
    data?.writable &&
      hasPermission(
        initialState?.currentUser?.permissions,
        'network:firemon:govern',
      ),
  );
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const editedVersion = useRef<number | undefined>(undefined);
  const exceptionKey = useRef({ payload: '', key: '' });
  const [tab, setTab] = useState(initialTab);
  const [view, setView] = useState(initialView);
  const [keyword, setKeyword] = useState(initialKeyword);
  const [severity, setSeverity] = useState(initialSeverity);
  const [findingId, setFindingId] = useState<string | null>(initialFinding);
  const [controlEdit, setControlEdit] = useState<RiskControl>();
  const [portsOpen, setPortsOpen] = useState(initialPanel === 'ports');
  useEffect(() => {
    if (portsOpen && editedVersion.current === undefined)
      editedVersion.current = settingsVersion;
  }, [portsOpen, settingsVersion]);
  const [exceptionFilter, setExceptionFilter] = useState('all');
  const [exceptionDetail, setExceptionDetail] = useState<string>();
  const [exceptionEdit, setExceptionEdit] = useState<{
    findingId?: string;
    renewId?: string;
  }>();
  const [selected, setSelected] = useState<Key[]>([]);
  const convergence = useConvergenceReviews(
    snapshotId,
    tab === 'plans',
    !!data?.canReview,
  );
  const cleanupCandidates = useMemo(
    () =>
      makeCandidates(
        convergence.review,
        inventory.objects,
        inventory.ledgerRules,
      ),
    [convergence.review, inventory.objects, inventory.ledgerRules],
  );
  const savedCandidates = useMemo(
    () =>
      makeCandidates(
        convergence.basis,
        inventory.objects,
        inventory.ledgerRules,
      ).filter((c) => convergence.plan?.findingIds?.includes(c.id)),
    [
      convergence.basis,
      convergence.plan,
      inventory.objects,
      inventory.ledgerRules,
    ],
  );
  const [planDialog, setPlanDialog] = useState<{
    basis: number;
    candidates: CleanupCandidate[];
    saved: boolean;
  }>();
  const riskReady = data?.review?.status === 'succeeded';
  useEffect(() => {
    setTab(initialTab);
    setView(initialView);
    setKeyword(initialKeyword);
    setSeverity(initialSeverity);
    setFindingId(initialFinding);
  }, [
    initialTab,
    initialView,
    initialKeyword,
    initialSeverity,
    initialFinding,
    initialReviewTime,
  ]);
  const detail = findings.find((item) => item.id === findingId);
  const currentException = exceptions.find(
    (item) => item.id === exceptionDetail,
  );
  const currentState = (item: RiskException) => item.currentState ?? 'review';
  const effective = findings.filter((item) => item.status !== 'excepted');
  const visible = findings.filter(
    (item) =>
      (view === 'all' ||
        (view === 'pending'
          ? item.status !== 'excepted'
          : item.status === view)) &&
      (severity === 'all' || item.control.severity === severity) &&
      `${item.control.name} ${item.policy.name} ${item.control.id}`
        .toLowerCase()
        .includes(keyword.toLowerCase()),
  );
  const visibleExceptions = exceptions.filter(
    (item) =>
      exceptionFilter === 'all' ||
      (exceptionFilter === 'expiring'
        ? currentState(item) === 'active' &&
          Date.parse(item.endsAt) - Date.parse(now) <= 24 * 3600_000
        : currentState(item) === exceptionFilter),
  );
  const activeExceptions = exceptions.filter(
    (item) => currentState(item) === 'active',
  );
  const expiring = activeExceptions.filter(
    (item) => Date.parse(item.endsAt) - Date.parse(now) <= 24 * 3600_000,
  );
  const renewing = exceptions.find(
    (item) => item.id === exceptionEdit?.renewId,
  );
  const exceptionFinding = findings.find(
    (item) =>
      item.id === exceptionEdit?.findingId ||
      (renewing &&
        item.control.id === renewing.controlId &&
        item.evidence?.nativeRuleId === renewing.nativeRuleId),
  );
  const exceptionPolicy = exceptionFinding?.policy;
  const exceptionControl = exceptionFinding?.control;
  const openPolicy = (id: number) =>
    history.push(
      scopeUrl('/firemon/policies', instanceId, {
        snapshotId: String(snapshotId),
        ruleId: String(id),
        returnTo: scopeUrl('/firemon/governance', instanceId, {
          snapshotId: String(snapshotId),
          tab,
          findingId: findingId ?? '',
          view,
          keyword,
          severity,
          reviewAt: initialReviewTime ?? '',
        }),
      }),
    );
  const replaceWorkspaceRoute = (patch: Record<string, string>) => {
    history.replace(
      scopeUrl('/firemon/governance', instanceId, {
        snapshotId: String(snapshotId),
        tab,
        view,
        keyword,
        severity,
        reviewAt: initialReviewTime ?? '',
        findingId: findingId ?? '',
        ...patch,
      }),
    );
  };
  const changeTab = (key: string) => {
    setTab(key);
    replaceWorkspaceRoute({ tab: key });
  };
  const showFindings = (nextView: string) => {
    setTab('findings');
    setView(nextView);
    setKeyword('');
    setSeverity('all');
    replaceWorkspaceRoute({
      tab: 'findings',
      view: nextView,
      keyword: '',
      severity: 'all',
    });
  };
  const changeReviewTime = (value: string) =>
    replaceWorkspaceRoute({ reviewAt: value });
  const act = async (work: () => Promise<void>) => {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    setPending(true);
    try {
      await work();
      return true;
    } catch (err) {
      void message.error(
        err instanceof Error ? err.message : '操作失败，请重试',
      );
      return false;
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };
  const editControl = (control: RiskControl) => {
    editedVersion.current = settingsVersion;
    setControlEdit(control);
  };
  const saveSettings = async (
    nextPorts: PortDefinition[],
    nextControls: RiskControl[],
    version: number | undefined,
  ) => {
    if (!version || !data) throw new Error('当前版本尚未载入');
    if (version !== settingsVersion)
      throw new Error('设置已更新，请重新打开编辑器后核对修改。');
    const settings = await saveRiskSettings(
      snapshotId,
      version,
      nextPorts,
      nextControls,
    );
    setSavedSettings(settings);
    try {
      await runRiskReview(snapshotId, settings.version);
    } catch (err) {
      void message.warning(
        `设置已保存，重新检查未提交。${err instanceof Error ? err.message : ''}`,
      );
    } finally {
      review.reload();
    }
    return settings.version;
  };
  const saveControl = (next: RiskControl) =>
    act(async () => {
      const exists = controls.some((row) => row.id === next.id);
      await saveSettings(
        ports,
        exists
          ? controls.map((row) => (row.id === next.id ? next : row))
          : [...controls, next],
        editedVersion.current,
      );
      setControlEdit(undefined);
      void message.success('检查规则已保存，正在重新检查');
    });
  const savePort = (next: PortDefinition) =>
    act(async () => {
      const exists = ports.some((row) => row.id === next.id);
      editedVersion.current = await saveSettings(
        exists
          ? ports.map((row) => (row.id === next.id ? next : row))
          : [...ports, next],
        controls,
        editedVersion.current,
      );
      void message.success('端口定义已保存，正在重新检查');
    });
  const saveException = (next: RiskException) =>
    act(async () => {
      if (
        !data?.review ||
        !exceptionFinding ||
        next.policyFingerprint !== exceptionFinding.policy.fingerprint ||
        next.controlVersion !== exceptionFinding.control.version
      )
        throw new Error('检查或策略依据已变化，请重新核对风险发现');
      const payload = JSON.stringify([
        data.review.id,
        next.title,
        next.owner,
        next.reason,
        next.startsAt,
        next.endsAt,
        next.sourceNetworks,
        next.destinationNetworks,
        next.services,
      ]);
      if (exceptionKey.current.payload !== payload)
        exceptionKey.current = { payload, key: crypto.randomUUID() };
      await approveException(
        snapshotId,
        data.review.id,
        exceptionFinding,
        next,
        exceptionKey.current.key,
      );
      setExceptionEdit(undefined);
      setFindingId(null);
      review.reload();
      void message.success('限时例外已保存，到期后对应访问重新参与检查');
    });
  const revokeException = (id: string) =>
    act(async () => {
      await revokeApproved(id);
      review.reload();
      void message.success('例外已撤销');
    });
  const recheck = () =>
    act(async () => {
      if (!data) {
        review.reload();
        return;
      }
      if (tab === 'plans') {
        await runLifecycle(snapshotId, 'convergence');
        setSelected([]);
        convergence.reload();
      } else {
        await runRiskReview(
          snapshotId,
          settingsVersion ?? data.settings.version,
        );
        review.reload();
      }
    });
  const plan = convergence.plan;
  const columns: ColumnsType<RiskFinding> = [
    {
      title: '风险发现 / 检查依据',
      key: 'name',
      width: 300,
      render: (_, item) => (
        <>
          <Button
            type="link"
            className="risk-name-button"
            onClick={() => setFindingId(item.id)}
          >
            <span className="risk-name">{item.control.name}</span>
          </Button>
          <div className="risk-rule-meta">
            {item.control.id} · v{item.control.version} · {item.policy.from} →{' '}
            {item.policy.to}
          </div>
        </>
      ),
    },
    {
      title: '关联策略',
      key: 'policy',
      width: 240,
      render: (_, item) => (
        <>
          <Button
            type="link"
            className="risk-name-button"
            disabled={!item.policy.id}
            onClick={() => openPolicy(item.policy.id)}
          >
            {item.policy.name}
          </Button>
          <div className="risk-rule-meta">
            #{item.policy.position}{' '}
            {item.policy.owner && `· ${item.policy.owner}`}
          </div>
        </>
      ),
    },
    {
      title: '当前风险范围',
      key: 'scope',
      width: 195,
      render: (_, item) =>
        item.status === 'unknown' ? (
          <Typography.Text type="secondary">
            对象 / 服务尚未完全解析
          </Typography.Text>
        ) : (
          <>
            <ValueLines
              values={servicesIn(
                (item.status === 'excepted'
                  ? item.evidence?.raw
                  : item.evidence?.remaining) ?? [],
              )}
            />
            <div className="risk-rule-meta">
              {item.status === 'excepted'
                ? '匹配流量已全部例外'
                : item.status === 'partial'
                  ? '仅剩余服务继续发现'
                  : '按精确访问范围检查'}
            </div>
          </>
        ),
    },
    {
      title: '级别',
      width: 76,
      render: (_, item) => (
        <Tag
          color={
            item.status === 'unknown'
              ? 'default'
              : item.control.severity === 'critical'
                ? 'magenta'
                : item.control.severity === 'high'
                  ? 'red'
                  : 'gold'
          }
        >
          {item.status === 'unknown'
            ? '待定'
            : severityLabels[item.control.severity]}
        </Tag>
      ),
    },
    {
      title: '状态',
      key: 'state',
      width: 130,
      render: (_, item) => (
        <>
          <Tag color={statusColor[item.status]}>
            {findingLabels[item.status]}
          </Tag>
          {exceptions.some(
            (exception) =>
              exception.controlId === item.control.id &&
              exception.policyFingerprint === item.policy.fingerprint &&
              currentState(exception) === 'expired',
          ) &&
            item.status !== 'excepted' && (
              <div className="risk-rule-meta">
                <ClockCircleOutlined /> 例外到期后复现
              </div>
            )}
        </>
      ),
    },
    {
      title: '操作',
      fixed: 'right',
      width: 160,
      render: (_, item) => (
        <Space size={0}>
          <Button
            type="link"
            size="small"
            onClick={() => setFindingId(item.id)}
          >
            查看依据
          </Button>
          <Button
            type="link"
            size="small"
            disabled={
              !canManage ||
              pending ||
              item.status === 'unknown' ||
              item.status === 'excepted'
            }
            onClick={() => setExceptionEdit({ findingId: item.id })}
          >
            限时例外
          </Button>
        </Space>
      ),
    },
  ];
  const controlColumns: ColumnsType<RiskControl> = [
    {
      title: '检查规则',
      width: 260,
      render: (_, item) => (
        <>
          <Button
            type="link"
            className="risk-name-button"
            disabled={!canManage}
            onClick={() => editControl(item)}
          >
            {item.name}
          </Button>
          <div className="risk-rule-meta">
            {item.id} · v{item.version} ·{' '}
            {item.kind === 'ports' ? '高危服务端口' : '对象解析完整性'}
          </div>
        </>
      ),
    },
    {
      title: '匹配条件',
      render: (_, item) => (
        <>
          <div className="risk-condition">
            <Tag>
              {item.fromZones.includes('*')
                ? '任意源区域'
                : item.fromZones.join(' / ')}
            </Tag>
            <span>→</span>
            <Tag>
              {item.toZones.includes('*')
                ? '任意目的区域'
                : item.toZones.join(' / ')}
            </Tag>
            <span className="risk-condition-and">AND</span>
            <span>
              {item.action === 'allow'
                ? '允许'
                : item.action === 'deny'
                  ? '拒绝'
                  : '任意动作'}
            </span>
          </div>
          <div className="risk-rule-meta">
            {item.kind === 'ports'
              ? `${ports
                  .filter((port) => item.portIds.includes(port.id))
                  .map((port) => `${port.name} ${port.protocol}/${port.ports}`)
                  .join(
                    '、',
                  )} · ${item.includeAnyService ? '包含 ANY 覆盖' : '不检查 ANY 服务'}`
              : 'FQDN / 动态组 / application-default 解析依据'}
          </div>
        </>
      ),
    },
    {
      title: '级别',
      width: 76,
      render: (_, item) => (
        <Tag
          color={
            item.severity === 'critical'
              ? 'magenta'
              : item.severity === 'high'
                ? 'red'
                : 'gold'
          }
        >
          {severityLabels[item.severity]}
        </Tag>
      ),
    },
    {
      title: '启用',
      width: 90,
      render: (_, item) => (
        <Switch
          size="small"
          checked={item.enabled}
          aria-label={`启用检查 ${item.name}`}
          disabled={!canManage || pending}
          onChange={(enabled) =>
            void act(async () => {
              await saveSettings(
                ports,
                controls.map((row) =>
                  row.id === item.id ? { ...row, enabled } : row,
                ),
                settingsVersion,
              );
              void message.success(enabled ? '已启用检查' : '已暂停检查');
            })
          }
        />
      ),
    },
    {
      title: '操作',
      width: 110,
      render: (_, item) => (
        <Space size={0}>
          <Button
            type="link"
            size="small"
            disabled={!canManage}
            onClick={() => editControl(item)}
          >
            编辑
          </Button>
          <Popconfirm
            title="删除这项检查规则？"
            description="历史例外保留，当前规则停止检查。"
            onConfirm={() =>
              act(async () => {
                await saveSettings(
                  ports,
                  controls.filter((c) => c.id !== item.id),
                  settingsVersion,
                );
                void message.success('检查规则已删除');
              })
            }
          >
            <Button
              type="link"
              danger
              size="small"
              disabled={!canManage || pending}
            >
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];
  const exceptionColumns: ColumnsType<RiskException> = [
    {
      title: '例外 / 适用检查',
      width: 260,
      render: (_, item) => (
        <>
          <Button
            type="link"
            className="risk-name-button"
            onClick={() => setExceptionDetail(item.id)}
          >
            {item.title}
          </Button>
          <div className="risk-rule-meta">
            {item.id} · {item.controlId} v{item.controlVersion}
          </div>
        </>
      ),
    },
    {
      title: '批准的服务',
      width: 180,
      render: (_, item) => <ValueLines values={item.services} />,
    },
    { title: '责任人', dataIndex: 'owner', width: 160 },
    {
      title: '有效期 · 北京时间',
      width: 200,
      render: (_, item) => (
        <div className="risk-window">
          <span>{clockLabel(item.startsAt)}</span>
          <span>至 {clockLabel(item.endsAt)}</span>
        </div>
      ),
    },
    {
      title: '状态',
      width: 100,
      render: (_, item) => (
        <Tag color={exceptionColor[currentState(item)]}>
          {exceptionLabels[currentState(item)]}
        </Tag>
      ),
    },
    {
      title: '操作',
      fixed: 'right',
      width: 160,
      render: (_, item) => (
        <Space size={0}>
          <Button
            type="link"
            size="small"
            onClick={() => setExceptionDetail(item.id)}
          >
            详情
          </Button>
          {['active', 'scheduled'].includes(currentState(item)) ? (
            <Popconfirm
              title="撤销这条例外？"
              description="相应访问范围将重新参与风险发现，历史记录保留。"
              okText="撤销例外"
              cancelText="保留"
              onConfirm={() => revokeException(item.id)}
            >
              <Button
                type="link"
                danger
                size="small"
                disabled={!canManage || pending}
              >
                撤销
              </Button>
            </Popconfirm>
          ) : (
            <Button
              type="link"
              size="small"
              disabled={
                !canManage ||
                !findings.some(
                  (f) =>
                    f.control.id === item.controlId &&
                    f.evidence?.nativeRuleId === item.nativeRuleId &&
                    !!f.evidence?.raw.length,
                )
              }
              onClick={() => setExceptionEdit({ renewId: item.id })}
            >
              重新申请
            </Button>
          )}
        </Space>
      ),
    },
  ];
  const chosen = cleanupCandidates.filter(
    (item) => item.state === 'ready' && selected.includes(item.id),
  );
  return (
    <>
      <div className="risk-toolbar">
        <div className="risk-toolbar-left">
          <Typography.Text type="secondary">评审时间</Typography.Text>
          <DatePicker
            aria-label="评审时间"
            value={dayjs(localTime(now))}
            format="YYYY-MM-DD HH:mm"
            showTime={{ format: 'HH:mm' }}
            needConfirm={false}
            allowClear={false}
            style={{ width: 215 }}
            onChange={(value) => {
              if (value)
                changeReviewTime(instantTime(value.format('YYYY-MM-DDTHH:mm')));
            }}
          />
          <Tag>北京时间</Tag>
          <Button
            size="small"
            icon={<ClockCircleOutlined />}
            disabled={!initialReviewTime && !activeExceptions.length}
            onClick={() =>
              changeReviewTime(
                initialReviewTime
                  ? ''
                  : activeExceptions.reduce(
                      (earliest, e) =>
                        Date.parse(e.endsAt) < Date.parse(earliest)
                          ? e.endsAt
                          : earliest,
                      activeExceptions[0].endsAt,
                    ),
              )
            }
          >
            {initialReviewTime ? '返回当前时间' : '查看到期后'}
          </Button>
        </div>
        <Button
          icon={<ReloadOutlined />}
          loading={
            pending ||
            jobPending(tab === 'plans' ? convergence.review : data?.review)
          }
          disabled={!!data && !data.canReview}
          onClick={() => void recheck()}
        >
          重新检查
        </Button>
      </div>
      {(review.error || (tab === 'plans' && convergence.error)) && (
        <Alert
          showIcon
          type="error"
          title={review.error || convergence.error}
          action={
            <Button
              onClick={() => {
                review.reload();
                convergence.reload();
              }}
            >
              重试
            </Button>
          }
        />
      )}
      {data && !data.canReview && (
        <Alert
          showIcon
          type="warning"
          title="该快照不可发起新的检查"
          description="请使用完整的当前解析版本快照。已有的检查依据仍可查看。"
        />
      )}
      {data?.truncated && (
        <Alert
          showIcon
          type="warning"
          title="检查结果达到上限，请缩小匹配范围继续检查"
        />
      )}
      {data?.review && !riskReady && (
        <Alert
          showIcon
          type={jobPending(data.review) ? 'info' : 'warning'}
          title={
            jobPending(data.review)
              ? '正在检查快照风险'
              : `检查未完成 · ${data.review.errorCode || data.review.status}`
          }
        />
      )}
      <div className="fw-summary-strip">
        {[
          {
            label: '待处置事项',
            value: effective.length,
            note: '风险与证据缺口',
            onClick: () => showFindings('pending'),
          },
          {
            label: '待核实',
            value: effective.filter((item) => item.status === 'unknown').length,
            note: '待处置中的证据缺口',
            onClick: () => showFindings('unknown'),
          },
          {
            label: '生效中的例外',
            value: activeExceptions.length,
            note: '精确访问范围',
            onClick: () => {
              setExceptionFilter('active');
              changeTab('exceptions');
            },
          },
          {
            label: '24 小时内到期',
            value: expiring.length,
            note: '到期重新发现',
            onClick: () => {
              setExceptionFilter('expiring');
              changeTab('exceptions');
            },
          },
        ].map((metric) => (
          <button
            type="button"
            className="fw-metric risk-metric-button"
            key={metric.label}
            aria-label={`查看${metric.label}`}
            onClick={metric.onClick}
          >
            <div className="fw-metric-label">{metric.label}</div>
            <div className="fw-metric-value">
              {riskReady ||
              metric.label.includes('例外') ||
              metric.label.includes('到期')
                ? metric.value
                : '—'}
              <span className="fw-metric-note">{metric.note}</span>
            </div>
          </button>
        ))}
      </div>
      <Card variant="borderless" className="risk-workspace-card">
        <Tabs
          activeKey={tab}
          onChange={changeTab}
          tabBarExtraContent={
            tab === 'controls' ? (
              <Space>
                <Button
                  icon={<SettingOutlined />}
                  onClick={() => {
                    editedVersion.current = settingsVersion;
                    setPortsOpen(true);
                  }}
                >
                  高危端口库
                </Button>
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  disabled={!canManage || pending}
                  onClick={() =>
                    editControl(
                      defaultControl(`RC-${crypto.randomUUID().slice(0, 8)}`),
                    )
                  }
                >
                  新增检查规则
                </Button>
              </Space>
            ) : undefined
          }
          items={[
            {
              key: 'findings',
              label: (
                <Space>
                  风险发现
                  <Badge count={effective.length} color="var(--fw-primary)" />
                </Space>
              ),
              children: (
                <>
                  <div className="risk-toolbar">
                    <div className="risk-toolbar-left">
                      <Input.Search
                        aria-label="搜索风险发现"
                        placeholder="检查名称、策略或检查编号"
                        allowClear
                        style={{ width: 280 }}
                        value={keyword}
                        onChange={(event) => {
                          setKeyword(event.target.value);
                          replaceWorkspaceRoute({
                            keyword: event.target.value,
                          });
                        }}
                      />
                      <Select
                        aria-label="风险级别"
                        value={severity}
                        style={{ width: 124 }}
                        onChange={(value) => {
                          setSeverity(value);
                          replaceWorkspaceRoute({ severity: value });
                        }}
                        options={[
                          { value: 'all', label: '全部级别' },
                          ...Object.entries(severityLabels).map(
                            ([value, label]) => ({ value, label }),
                          ),
                        ]}
                      />
                    </div>
                    <Segmented
                      aria-label="风险状态视图"
                      value={view}
                      onChange={(value) => {
                        setView(value);
                        replaceWorkspaceRoute({ view: value });
                      }}
                      options={[
                        { value: 'pending', label: '待处理' },
                        { value: 'unknown', label: '待核实' },
                        { value: 'excepted', label: '已例外' },
                        { value: 'all', label: '全部' },
                      ]}
                    />
                  </div>
                  <Table<RiskFinding>
                    loading={!data && !review.error}
                    rowKey="id"
                    columns={columns}
                    dataSource={visible}
                    scroll={{ x: 1100 }}
                    pagination={
                      visible.length > 50
                        ? { pageSize: 50, showSizeChanger: false }
                        : false
                    }
                    size="middle"
                    locale={{
                      emptyText: (
                        <Empty
                          image={Empty.PRESENTED_IMAGE_SIMPLE}
                          description={
                            riskReady
                              ? '当前条件下没有风险发现'
                              : '尚无已完成的风险检查'
                          }
                        />
                      ),
                    }}
                  />
                  <div className="risk-quiet-note">
                    风险项按“检查规则 +
                    策略”汇总。部分访问获批不会隐藏整条策略；已例外的原始证据仍可查看。
                  </div>
                </>
              ),
            },
            {
              key: 'controls',
              label: (
                <Space>
                  检查规则<Tag>{controls.length}</Tag>
                </Space>
              ),
              children: (
                <>
                  <div className="risk-inline-summary">
                    <SafetyCertificateOutlined />
                    <Typography.Text>
                      明确什么条件触发发现，再指定风险级别与处置建议。
                    </Typography.Text>
                    <Tag color="blue">条件之间 AND · 同一列表内 OR</Tag>
                  </div>
                  <Table<RiskControl>
                    rowKey="id"
                    columns={controlColumns}
                    dataSource={controls}
                    scroll={{ x: 980 }}
                    pagination={false}
                  />
                  <div className="risk-quiet-note">
                    更改协议、端口或匹配条件会升级检查版本。例外按版本复核，暂停检查与批准单次例外分别管理。
                  </div>
                </>
              ),
            },
            {
              key: 'exceptions',
              label: (
                <Space>
                  例外管理<Tag>{exceptions.length}</Tag>
                </Space>
              ),
              children: (
                <>
                  <div className="risk-toolbar">
                    <Space>
                      <Select
                        aria-label="例外状态"
                        value={exceptionFilter}
                        style={{ width: 160 }}
                        onChange={setExceptionFilter}
                        options={[
                          { value: 'all', label: '全部状态' },
                          { value: 'expiring', label: '24 小时内到期' },
                          ...Object.entries(exceptionLabels).map(
                            ([value, label]) => ({ value, label }),
                          ),
                        ]}
                      />
                      <Typography.Text type="secondary">
                        源、目的、服务与有效期均明确的访问批准
                      </Typography.Text>
                    </Space>
                    <Button onClick={() => changeTab('findings')}>
                      从风险发现创建
                    </Button>
                  </div>
                  <Table<RiskException>
                    rowKey="id"
                    dataSource={visibleExceptions}
                    columns={exceptionColumns}
                    pagination={false}
                    scroll={{ x: 1080 }}
                  />
                  <div className="risk-quiet-note">
                    有效区间为 [开始时间,
                    到期时间)。已到期、撤销或需复核的例外不再排除风险；记录保留。
                  </div>
                </>
              ),
            },
            {
              key: 'plans',
              label: <Space>收敛计划{plan && <Tag color="blue">1</Tag>}</Space>,
              children: (
                <>
                  <div className="risk-inline-summary">
                    <FileSearchOutlined />
                    <Typography.Text>
                      清理候选与风险整改分别确认；风险高并不表示可以删除。
                    </Typography.Text>
                  </div>
                  {convergence.review &&
                    convergence.review.status !== 'succeeded' && (
                      <Alert
                        showIcon
                        type={
                          jobPending(convergence.review) ? 'info' : 'warning'
                        }
                        title={
                          jobPending(convergence.review)
                            ? '正在分析收敛候选'
                            : `收敛分析未完成 · ${convergence.review.errorCode || convergence.review.status}`
                        }
                      />
                    )}
                  {!!convergence.review?.result?.review?.incomplete?.length && (
                    <Alert
                      type="warning"
                      showIcon
                      title="部分策略超出分析范围"
                      description={convergence.review.result.review.incomplete.join(
                        '、',
                      )}
                    />
                  )}
                  <Table<CleanupCandidate>
                    rowKey="id"
                    pagination={false}
                    dataSource={cleanupCandidates}
                    rowSelection={{
                      selectedRowKeys: selected,
                      onChange: setSelected,
                      getCheckboxProps: (item) => ({
                        disabled: item.state !== 'ready' || !data?.canReview,
                        title:
                          item.state === 'ready'
                            ? '选择候选'
                            : '需要业务复核后再确定整改方式',
                      }),
                    }}
                    columns={[
                      {
                        title: '候选目标',
                        dataIndex: 'target',
                        render: (_, item) => (
                          <Button
                            type="link"
                            className="risk-name-button"
                            disabled={!item.ruleId && !item.objectId}
                            onClick={() =>
                              item.ruleId
                                ? openPolicy(item.ruleId)
                                : history.push(
                                    scopeUrl('/firemon/objects', instanceId, {
                                      snapshotId: String(snapshotId),
                                      objectId: String(item.objectId),
                                    }),
                                  )
                            }
                          >
                            {item.target}
                          </Button>
                        ),
                      },
                      { title: '建议方式', dataIndex: 'type', width: 150 },
                      { title: '依据', dataIndex: 'reason' },
                      {
                        title: '处置条件',
                        width: 140,
                        render: (_, item) => (
                          <Tag
                            color={
                              item.state === 'ready' ? 'processing' : 'warning'
                            }
                          >
                            {item.state === 'ready'
                              ? '可生成计划'
                              : '待业务复核'}
                          </Tag>
                        ),
                      },
                    ]}
                    scroll={{ x: 900 }}
                  />
                  <div className="fw-action-bar">
                    <Typography.Text type="secondary">
                      已选择 {chosen.length} 项；不默认选择全部候选
                    </Typography.Text>
                    <Button
                      type="primary"
                      icon={<FileSearchOutlined />}
                      disabled={!chosen.length || !data?.canReview || pending}
                      onClick={() => {
                        if (convergence.review)
                          setPlanDialog({
                            basis: convergence.review.id,
                            candidates: chosen,
                            saved: false,
                          });
                      }}
                    >
                      生成收敛计划
                    </Button>
                  </div>
                  {plan && (
                    <Card
                      size="small"
                      className="risk-evidence-card"
                      title={
                        plan.status === 'failed' || plan.result?.blocked
                          ? '收敛计划 · 验证未通过'
                          : '收敛计划 · 待复核'
                      }
                      extra={
                        <Button
                          type="link"
                          onClick={() =>
                            setPlanDialog({
                              basis: plan.reviewId ?? 0,
                              candidates: savedCandidates,
                              saved: true,
                            })
                          }
                        >
                          打开计划
                        </Button>
                      }
                    >
                      <Typography.Text>
                        {plan.findingIds?.length ?? 0} 项候选 · 快照 #
                        {snapshotId} · 保留选择、证据和后续审批步骤
                      </Typography.Text>
                    </Card>
                  )}
                </>
              ),
            },
          ]}
        />
      </Card>
      <div className="risk-quiet-note">
        风险按快照中启用的策略及其声明范围检查。选择评审时间可复查例外状态。
      </div>
      <RiskFindingDrawer
        canManage={canManage && !pending}
        detail={detail}
        now={now}
        snapshotId={snapshotId}
        exceptions={exceptions}
        currentState={currentState}
        onClose={() => setFindingId(null)}
        onOpenPolicy={openPolicy}
        onCreateException={(id) => {
          setExceptionEdit({ findingId: id });
          setFindingId(null);
        }}
      />
      {controlEdit && (
        <ControlEditor
          key={controlEdit.id}
          zones={data?.zones ?? []}
          busy={pending}
          value={controlEdit}
          ports={ports}
          onClose={() => setControlEdit(undefined)}
          onSave={saveControl}
        />
      )}
      {portsOpen && (
        <PortLibrary
          inUse={controls.flatMap((c) => c.portIds)}
          onRemove={(id) =>
            act(async () => {
              editedVersion.current = await saveSettings(
                ports.filter((p) => p.id !== id),
                controls,
                editedVersion.current ?? settingsVersion,
              );
              void message.success('端口定义已删除');
            })
          }
          writable={canManage}
          busy={pending}
          ports={ports}
          onSave={savePort}
          onClose={() => setPortsOpen(false)}
        />
      )}
      {exceptionEdit && exceptionPolicy && exceptionControl && (
        <ExceptionEditor
          busy={pending}
          finding={exceptionFinding}
          policy={exceptionPolicy}
          control={exceptionControl}
          now={now}
          existing={renewing}
          onSave={saveException}
          onClose={() => setExceptionEdit(undefined)}
        />
      )}
      <ExceptionDetails
        currentException={currentException}
        state={currentException ? currentState(currentException) : 'review'}
        policyName={
          findings.find(
            (item) =>
              item.policy.fingerprint === currentException?.policyFingerprint,
          )?.policy.name ?? currentException?.nativeRuleId
        }
        onClose={() => setExceptionDetail(undefined)}
      />
      <ConvergencePlanDrawer
        open={!!planDialog}
        candidates={planDialog?.candidates ?? []}
        savedJob={planDialog?.saved ? plan : undefined}
        busy={pending}
        snapshotId={snapshotId}
        onClose={() => setPlanDialog(undefined)}
        onSave={() =>
          void act(async () => {
            if (!planDialog || planDialog.saved) return;
            await runLifecycle(snapshotId, 'cleanup', {
              reviewId: planDialog.basis,
              findingIds: planDialog.candidates.map((item) => item.id),
            });
            setPlanDialog(undefined);
            setSelected([]);
            convergence.reload();
            void message.success('收敛计划已保存，正在离线验证');
          })
        }
      />
    </>
  );
}

export default function GovernancePage() {
  const { device, instanceId, snapshotId, scopeValid, params } =
    useFiremonScope();
  const supported = !!instanceId && scopeValid && !!snapshotId;
  const tab = params.get('tab') ?? 'findings';
  return (
    <FiremonPage
      title="风险与收敛"
      subTitle="明确检查规则，按访问范围管理风险与限时例外"
    >
      <ScopeBar />
      {supported ? (
        <GovernanceWorkspace
          key={`${instanceId}:${snapshotId}`}
          instanceId={instanceId}
          snapshotId={snapshotId}
          initialTab={
            ['findings', 'controls', 'exceptions', 'plans'].includes(tab)
              ? tab
              : 'findings'
          }
          initialFinding={params.get('findingId')}
          initialPanel={params.get('panel')}
          initialView={
            ['pending', 'unknown', 'excepted', 'all'].includes(
              params.get('view') ?? '',
            )
              ? (params.get('view') ?? 'pending')
              : 'pending'
          }
          initialKeyword={params.get('keyword') ?? ''}
          initialSeverity={
            ['critical', 'high', 'medium'].includes(
              params.get('severity') ?? '',
            )
              ? (params.get('severity') ?? 'all')
              : 'all'
          }
          initialReviewTime={
            Number.isFinite(Date.parse(params.get('reviewAt') ?? ''))
              ? params.get('reviewAt')
              : null
          }
        />
      ) : (
        <Card variant="borderless">
          <Result
            status={device?.collection === '部分采集' ? 'warning' : 'info'}
            title="当前上下文暂无可评审快照"
            subTitle="请在分析上下文中选择已导入或采集配置的实例和快照。"
          />
        </Card>
      )}
    </FiremonPage>
  );
}
