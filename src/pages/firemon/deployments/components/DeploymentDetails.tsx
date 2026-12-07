import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  CloudServerOutlined,
  FileProtectOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  StopOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { history, useAccess } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Empty,
  Popconfirm,
  Progress,
  Space,
  Steps,
  Tabs,
  Tag,
  Timeline,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import {
  type ChangeOrder,
  type DeploymentTask,
  getOrderProgress,
  statusColors,
  taskStatusLabels,
} from '@/services/motor/firemon/change-workflow';
import type { useChangeWorkspace } from '../../components/useChangeWorkspace';

type Action = 'run' | 'retry' | 'reconcile' | 'cancel';
const eventTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});
const clock = (time: string) => eventTime.format(new Date(time));
const stageNames = {
  precheck: '下发前检查',
  apply: '配置下发',
  verify: '回读验证',
};
const stageStatuses = {
  pending: 'wait',
  running: 'process',
  succeeded: 'finish',
  failed: 'error',
  unknown: 'process',
} as const;

function TaskExecution({
  task,
  order,
}: {
  task: DeploymentTask;
  order: ChangeOrder;
}) {
  return (
    <section
      className="firemon-deployment-task"
      aria-label={`工单 ${order.number} 的执行任务`}
    >
      <div className="firemon-deployment-task-heading">
        <div className="firemon-deployment-target">
          <span className="firemon-deployment-target-icon">
            <CloudServerOutlined />
          </span>
          <div>
            <div className="firemon-deployment-target-name">
              {task.deviceName}
            </div>
            <div className="fw-caption">
              {task.context} · {task.member}
              {task.haPeer ? ' · HA 逻辑目标' : ''}
            </div>
          </div>
        </div>
        <Space size={6} wrap>
          <Tag>{task.attempt ? `第 ${task.attempt} 次执行` : '尚未执行'}</Tag>
          <Tag color={statusColors[task.status]}>
            {taskStatusLabels[task.status]}
          </Tag>
        </Space>
      </div>
      <Steps
        size="small"
        current={
          task.status === 'succeeded'
            ? 3
            : task.stages.findIndex((stage) => stage.key === task.stage)
        }
        items={task.stages.map((stage) => ({
          key: stage.key,
          title: stage.label,
          status: stageStatuses[stage.status],
          content:
            stage.status === 'pending'
              ? task.status === 'cancelled'
                ? '工单已取消'
                : '等待前序完成'
              : stage.status === 'running'
                ? '正在处理'
                : stage.status === 'succeeded'
                  ? '已完成'
                  : stage.status === 'unknown'
                    ? '待核对回执'
                    : '未通过',
        }))}
      />
      {task.error && (
        <Alert
          className="firemon-deployment-task-error"
          type={task.status === 'unknown' ? 'warning' : 'error'}
          showIcon
          title={task.status === 'unknown' ? '执行结果待核对' : '本任务未完成'}
          description={task.error}
        />
      )}
      <div className="firemon-deployment-task-meta">
        <span className="firemon-deployment-task-id">
          任务 ID：<span className="fw-code">{task.id}</span>
        </span>
        <span>
          批准基线 #{order.plan.snapshotId} · 方案 v
          {order.approval?.revision ?? order.revision}
        </span>
      </div>
      {task.haPeer && (
        <div className="fw-caption" style={{ marginTop: 6 }}>
          配置写入主成员 {task.member}；{task.haPeer}{' '}
          参与同步核对，共用本工单的执行回执。
        </div>
      )}
    </section>
  );
}

export default function DeploymentDetails({
  order,
  workspace,
  onApproval,
  onOpen,
}: {
  order: ChangeOrder;
  workspace: ReturnType<typeof useChangeWorkspace>;
  onApproval: () => void;
  onOpen: (order: ChangeOrder) => void;
}) {
  const { message } = App.useApp();
  const access = useAccess();
  const [pending, setPending] = useState<Action>();
  const [windowTime, setWindowTime] = useState(Date.now);
  const windowStart = order.windowStart
    ? Date.parse(order.windowStart)
    : -Infinity;
  const windowEnd = order.windowEnd ? Date.parse(order.windowEnd) : Infinity;
  useEffect(() => {
    if (order.status !== 'queued') return;
    let timer: number | undefined;
    const update = () => {
      const now = Date.now();
      setWindowTime(now);
      const next = now < windowStart ? windowStart : windowEnd;
      if (Number.isFinite(next) && next > now)
        timer = window.setTimeout(update, Math.min(next - now, 2_147_483_647));
    };
    update();
    return () => window.clearTimeout(timer);
  }, [order.status, windowStart, windowEnd]);
  const inWindow = windowTime >= windowStart && windowTime < windowEnd;
  const isOwner = workspace.actor?.id === order.requester.id;
  const tasks = order.tasks.filter((task) => task.orderId === order.id);
  const otherLock = workspace.orders.find(
    (other) =>
      other.id !== order.id &&
      ['running', 'unknown'].includes(other.status) &&
      other.plan.instanceId === order.plan.instanceId &&
      other.plan.context === order.plan.context,
  );
  const logs = tasks
    .flatMap((task) => task.logs.map((log) => ({ ...log, task })))
    .sort((a, b) => a.at.localeCompare(b.at));
  const descriptions: Record<
    ChangeOrder['status'],
    { title: string; detail: string }
  > = {
    pending_approval: {
      title: '等待当前用户确认',
      detail: '确认申请内容后，才能创建本工单的下发任务。',
    },
    queued: {
      title: '本工单已确认，等待下发',
      detail: '开始后依次执行基线检查、配置下发和回读验证。',
    },
    running: {
      title: '正在执行本工单',
      detail: '进度和日志持续记录在本工单中，其他工单保持各自状态。',
    },
    succeeded: {
      title: '本工单回读验证完成',
      detail: '全部任务已完成验证，可回看批准内容及每个执行阶段的记录。',
    },
    failed: {
      title: '本工单需要处理',
      detail: '检查失败原因后，可显式重试本工单中允许重试的失败任务。',
    },
    unknown: {
      title: '先核对执行结果',
      detail: '下发回执不明确。核对完成前，保留目标占用，避免重复写入配置。',
    },
    returned: {
      title: '申请已退回修改',
      detail: '修订后需要重新提交确认，当前内容没有下发任务。',
    },
    cancelled: {
      title: '本工单已取消',
      detail: '等待中的任务已停止，不会继续进入下发阶段。',
    },
  };
  const act = async (action: Action) => {
    if (pending || !isOwner) return;
    setPending(action);
    try {
      const result =
        action === 'run'
          ? await workspace.run(order.id)
          : action === 'retry'
            ? await workspace.retry(order.id)
            : action === 'reconcile'
              ? await workspace.reconcile(order.id)
              : await workspace.cancel(order.id);
      if (action === 'retry') {
        message.success(`已新建待审工单 ${result.number}`);
        history.push(
          `/firemon/approvals?orderId=${encodeURIComponent(result.id)}`,
        );
      } else if (result.status === 'succeeded')
        message.success(`${result.number}：回读验证完成`);
      else if (result.status === 'cancelled')
        message.success(`${result.number}：已取消等待任务`);
      else if (result.status === 'unknown')
        message.warning(`${result.number}：结果待核对，请核对执行回执`);
      else if (result.status === 'failed')
        message.warning(`${result.number}：执行未完成，请查看本工单记录`);
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : '操作未完成，请重试',
      );
    } finally {
      setPending(undefined);
    }
  };
  const runDisabled = Boolean(pending || otherLock || !isOwner);
  return (
    <div className="firemon-deployment-layout">
      <div className="firemon-deployment-main">
        <Card
          variant="borderless"
          title={
            <Space>
              <FileProtectOutlined />
              本工单执行任务
            </Space>
          }
          extra={<Tag color="blue">{tasks.length} 个逻辑目标</Tag>}
        >
          <div className="firemon-deployment-intent">
            <div>
              <span className="firemon-deployment-field-label">
                源地址 · {order.plan.sourceZone}
              </span>
              <strong className="firemon-deployment-field-value fw-code">
                {order.intent.source}
              </strong>
            </div>
            <ArrowRightOutlined className="firemon-deployment-arrow" />
            <div>
              <span className="firemon-deployment-field-label">
                目的地址 · {order.plan.destinationZone}
              </span>
              <strong className="firemon-deployment-field-value fw-code">
                {order.intent.destination}
              </strong>
            </div>
            <div className="firemon-deployment-service">
              <span className="firemon-deployment-field-label">目标服务</span>
              <strong className="firemon-deployment-field-value fw-code">
                {order.intent.service}
              </strong>
            </div>
          </div>
          <div className="firemon-deployment-order-scope">
            <Typography.Text type="secondary">
              任务范围：<Typography.Text strong>{order.number}</Typography.Text>
            </Typography.Text>
            <Space size={8}>
              <span className="fw-caption">阶段进度</span>
              <Progress
                size="small"
                style={{ width: 124 }}
                percent={getOrderProgress(order)}
                status={
                  order.status === 'failed'
                    ? 'exception'
                    : order.status === 'succeeded'
                      ? 'success'
                      : order.status === 'running'
                        ? 'active'
                        : 'normal'
                }
              />
            </Space>
          </div>
          {tasks.length ? (
            tasks.map((task) => (
              <TaskExecution key={task.id} task={task} order={order} />
            ))
          ) : (
            <Empty description="当前工单尚未创建下发任务" />
          )}
        </Card>
        <Card variant="borderless">
          <Tabs
            items={[
              {
                key: 'logs',
                label: `执行日志 ${logs.length}`,
                children: logs.length ? (
                  <Timeline
                    items={logs.map((log) => ({
                      key: log.id,
                      color:
                        log.level === 'error'
                          ? 'red'
                          : log.level === 'success'
                            ? 'green'
                            : log.level === 'warning'
                              ? 'orange'
                              : 'blue',
                      title: (
                        <span className="firemon-deployment-log-time">
                          {clock(log.at)} · {stageNames[log.stage]}
                        </span>
                      ),
                      content: (
                        <div>
                          <div className="firemon-deployment-log-message">
                            {log.message}
                          </div>
                          <div className="firemon-deployment-log-scope">
                            {order.number} · {log.task.member}
                          </div>
                        </div>
                      ),
                    }))}
                  />
                ) : (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="开始本工单后，在这里查看分阶段的执行记录"
                  />
                ),
              },
              {
                key: 'plan',
                label: '已确认方案',
                children: (
                  <>
                    <div className="firemon-deployment-plan-note">
                      执行内容绑定本次确认的方案版本，执行中保持只读。
                    </div>
                    <Descriptions
                      column={1}
                      size="small"
                      items={[
                        {
                          key: 'rule',
                          label: '规则名称',
                          children: (
                            <span className="fw-code">
                              {order.plan.ruleName}
                            </span>
                          ),
                        },
                        {
                          key: 'summary',
                          label: '变更摘要',
                          children: order.plan.summary,
                        },
                        {
                          key: 'baseline',
                          label: '配置基线',
                          children: `快照 #${order.plan.snapshotId} · ${order.plan.context}`,
                        },
                        {
                          key: 'reason',
                          label: '业务说明',
                          children: order.intent.reason,
                        },
                        {
                          key: 'version',
                          label: '确认版本',
                          children: `v${order.approval?.revision ?? order.revision}`,
                        },
                        {
                          key: 'digest',
                          label: '方案摘要标识',
                          children: (
                            <Typography.Text
                              className="fw-code"
                              style={{ overflowWrap: 'anywhere' }}
                            >
                              {order.approval?.planDigest ?? order.plan.digest}
                            </Typography.Text>
                          ),
                        },
                      ]}
                    />
                  </>
                ),
              },
              {
                key: 'commands',
                label: `变更命令 ${order.plan.commands.length}`,
                children: (
                  <>
                    <div className="firemon-deployment-plan-note">
                      {order.plan.member} · {order.plan.context} · 方案 v
                      {order.approval?.revision ?? order.revision}
                    </div>
                    <pre className="firemon-deployment-command">
                      {order.plan.commands.join('\n')}
                    </pre>
                  </>
                ),
              },
            ]}
          />
        </Card>
      </div>
      <aside
        className="firemon-deployment-side"
        aria-label="本工单操作与确认记录"
      >
        <Card
          variant="borderless"
          title={isOwner ? '本工单操作' : '工单只读信息'}
        >
          <div className="firemon-deployment-current-actor">
            <span className="firemon-deployment-actor-icon">
              <UserOutlined />
            </span>
            <div>
              <Typography.Text strong>
                {workspace.actor?.name ?? '未登录'}
              </Typography.Text>
              <div className="fw-caption">
                {isOwner ? '当前操作用户' : '当前查看用户'}
              </div>
            </div>
          </div>
          {!isOwner && (
            <Alert
              type="info"
              showIcon
              title="他人创建的工单 · 只读"
              description={`申请人：${order.requester.name}。可查看方案、进度与记录，操作由工单创建者执行。`}
              style={{ marginBottom: 16 }}
            />
          )}
          <div className="firemon-deployment-status-summary">
            <strong>{descriptions[order.status].title}</strong>
            <p>{descriptions[order.status].detail}</p>
          </div>
          {isOwner &&
            otherLock &&
            ['queued', 'failed'].includes(order.status) && (
              <Alert
                type="info"
                showIcon
                title="目标正在处理另一张工单"
                description={
                  <>
                    <span>
                      {otherLock.number} 占用当前策略上下文。本工单继续等待。
                    </span>
                    <Button
                      type="link"
                      size="small"
                      style={{ padding: 0 }}
                      onClick={() => onOpen(otherLock)}
                    >
                      查看占用工单
                    </Button>
                  </>
                }
                style={{ marginBottom: 16 }}
              />
            )}
          {order.status === 'queued' && (
            <div className="firemon-deployment-scenario">
              <Typography.Text type="secondary">
                {order.executionEnabled
                  ? `已批准的变更窗口 ${order.windowStart ? new Date(order.windowStart).toLocaleString('zh-CN') : '—'} 至 ${order.windowEnd ? new Date(order.windowEnd).toLocaleString('zh-CN') : '—'}`
                  : '服务器尚未启用下发执行'}
              </Typography.Text>
            </div>
          )}
          <div className="firemon-deployment-action-group">
            {isOwner &&
              order.status === 'queued' &&
              access.canFiremonExecute && (
                <Button
                  type="primary"
                  block
                  icon={<PlayCircleOutlined />}
                  disabled={runDisabled || !order.executionEnabled || !inWindow}
                  loading={pending === 'run'}
                  onClick={() => void act('run')}
                >
                  开始本工单下发
                </Button>
              )}
            {isOwner && order.status === 'running' && (
              <Button type="primary" block loading disabled>
                本工单执行中
              </Button>
            )}
            {isOwner && order.status === 'failed' && access.canFiremonRetry && (
              <Button
                type="primary"
                block
                icon={<ReloadOutlined />}
                disabled={runDisabled || !order.canRetry}
                loading={pending === 'retry'}
                onClick={() => void act('retry')}
              >
                重新创建待审工单
              </Button>
            )}
            {isOwner &&
              order.status === 'unknown' &&
              access.canFiremonExecute && (
                <Button
                  type="primary"
                  block
                  icon={<SearchOutlined />}
                  disabled={Boolean(
                    pending || !workspace.actor || !order.canReconcile,
                  )}
                  loading={pending === 'reconcile'}
                  onClick={() => void act('reconcile')}
                >
                  核对执行结果
                </Button>
              )}
            {isOwner &&
              order.status === 'queued' &&
              access.canFiremonCancel && (
                <Popconfirm
                  title="取消本工单的等待任务？"
                  description={`${order.number} 的任务将从等待队列停止。`}
                  okText="确认取消"
                  cancelText="继续等待"
                  onConfirm={() => act('cancel')}
                  disabled={Boolean(pending)}
                >
                  <Button
                    block
                    icon={<StopOutlined />}
                    disabled={Boolean(pending)}
                    loading={pending === 'cancel'}
                  >
                    取消本工单
                  </Button>
                </Popconfirm>
              )}
            {order.status === 'succeeded' && (
              <Space style={{ justifyContent: 'center', padding: '5px 0' }}>
                <CheckCircleOutlined style={{ color: '#52c41a' }} />
                <Typography.Text>本工单全部任务已完成</Typography.Text>
              </Space>
            )}
          </div>
          <div className="firemon-deployment-screen-note">
            执行进度、命令回执与核对结果来自 Motor。
          </div>
        </Card>
        <Card
          variant="borderless"
          title={
            <Space>
              <SafetyCertificateOutlined />
              确认记录
            </Space>
          }
          extra={
            <Button type="link" size="small" onClick={onApproval}>
              查看申请
            </Button>
          }
        >
          <Descriptions
            column={1}
            size="small"
            items={[
              {
                key: 'requester',
                label: '申请人',
                children: order.requester.name,
              },
              {
                key: 'approver',
                label: '确认人',
                children: order.approval?.actor.name ?? '—',
              },
              {
                key: 'approvalAt',
                label: '确认时间',
                children: order.approval ? clock(order.approval.at) : '—',
              },
              {
                key: 'revision',
                label: '方案版本',
                children: `v${order.approval?.revision ?? order.revision}`,
              },
            ]}
          />
          {order.approval?.comment && (
            <div className="firemon-deployment-approval-note">
              {order.approval.comment}
            </div>
          )}
        </Card>
        <Card variant="borderless" title="工单流转">
          <div className="firemon-deployment-evidence">
            {order.events.slice(-5).map((event) => (
              <div className="firemon-deployment-event" key={event.id}>
                <div className="firemon-deployment-event-title">
                  {event.title}
                </div>
                <div className="firemon-deployment-event-detail">
                  {event.detail}
                </div>
                <div className="firemon-deployment-log-time">
                  {clock(event.at)} · {event.actorName}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </aside>
    </div>
  );
}
