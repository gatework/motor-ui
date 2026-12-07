import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  EditOutlined,
  FileTextOutlined,
  PlusOutlined,
  SendOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { type ProColumns, ProTable } from '@ant-design/pro-components';
import { history, useAccess, useLocation } from '@umijs/max';
import {
  Alert,
  App,
  Avatar,
  Button,
  Card,
  DatePicker,
  Form,
  Input,
  Modal,
  Popconfirm,
  Result,
  Select,
  Skeleton,
  Space,
  Steps,
  Tabs,
  Tag,
  Timeline,
  Typography,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import {
  type ChangeOrder,
  statusColors,
  statusLabels,
} from '@/services/motor/firemon/change-workflow';
import type { TrafficDesignSelection } from '@/services/motor/firemon/traffic-batch-types';
import { saveTrafficDesignDraft } from '@/services/motor/firemon/traffic-design-handoff';
import { explicitPreviewParams } from '@/utils/navigation';
import ChangeEvidence from '../components/ChangeEvidence';
import FiremonPage from '../components/FiremonPage';
import { scopeUrl } from '../components/ScopeBar';
import useChangeWorkspace from '../components/useChangeWorkspace';
import './style.less';

type TabKey = 'pending' | 'confirmed' | 'returned' | 'all';
type RequesterFilter = 'all' | 'mine';
function localTime(value: string) {
  return new Date(value).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
function listPath(
  tab: TabKey,
  keyword = '',
  requester: RequesterFilter = 'mine',
) {
  const query = new URLSearchParams({ tab, requester });
  if (keyword) query.set('keyword', keyword);
  return `/firemon/approvals?${query}`;
}
function orderPath(
  id: string,
  tab: TabKey = 'pending',
  keyword = '',
  requester: RequesterFilter = 'mine',
) {
  const query = new URLSearchParams({ orderId: id, tab, requester });
  if (keyword) query.set('keyword', keyword);
  return `/firemon/approvals?${query}`;
}
function deploymentPath(id: string) {
  return `/firemon/deployments?${new URLSearchParams({ orderId: id, ...explicitPreviewParams(history.location.search) })}`;
}

function ApprovalDetails({
  order,
  workspace,
  listTab,
  keyword,
  requester,
}: {
  order: ChangeOrder;
  workspace: ReturnType<typeof useChangeWorkspace>;
  listTab: TabKey;
  keyword: string;
  requester: RequesterFilter;
}) {
  const access = useAccess();
  const { message } = App.useApp();
  const [form] = Form.useForm<{ comment?: string; window: [Dayjs, Dayjs] }>();
  const [returnForm] = Form.useForm<{ reason: string }>();
  const [showComment, setShowComment] = useState(false);
  const [busy, setBusy] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const actionLock = useRef(false);
  const pending = order.status === 'pending_approval';
  const actor = workspace.actor;
  const isOwner = order.requester.id === actor?.id;
  const canReview =
    !!actor &&
    !isOwner &&
    actor.id !== order.lastEditorId &&
    access.canFiremonApprove;
  const confirm = async ({
    comment,
    window,
  }: {
    comment?: string;
    window: [Dayjs, Dayjs];
  }) => {
    if (!canReview || actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    try {
      await workspace.approve(
        order.id,
        comment?.trim() ?? '',
        window[0].toISOString(),
        window[1].toISOString(),
      );
      message.success(`${order.number} 已确认并加入独立下发队列`);
      history.push(deploymentPath(order.id));
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : '确认失败，请检查后重试',
      );
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  };
  const returnOrder = async ({ reason }: { reason: string }) => {
    if (!canReview || actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    try {
      await workspace.returnForRevision(order.id, reason.trim());
      setReturnOpen(false);
      message.success('已退回本工单，可修改需求后重新申请');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '退回失败');
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  };
  const cancelOrder = async () => {
    if (!isOwner || actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    try {
      await workspace.cancel(order.id);
      message.success(`已撤销 ${order.number}`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '撤销失败');
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  };
  const reviseOrder = async () => {
    if (
      !isOwner ||
      order.status !== 'returned' ||
      actionLock.current ||
      !access.canFiremonSubmit ||
      !access.canFiremonDesign
    )
      return;
    actionLock.current = true;
    setBusy(true);
    try {
      const rowId = order.rowKey;
      const selection: TrafficDesignSelection | undefined =
        order.traffic?.selection ??
        (rowId
          ? {
              version: 1,
              scope: {
                instanceId: order.plan.instanceId,
                snapshotId: order.plan.snapshotId,
                context: order.plan.context,
              },
              sourceDraft: [
                {
                  id: rowId,
                  source: order.intent.source,
                  destination: order.intent.destination,
                  protocol:
                    order.intent.service === 'any' ||
                    order.intent.service === '任意'
                      ? 'ip'
                      : 'tcp',
                  ports:
                    order.intent.service === 'any' ||
                    order.intent.service === '任意'
                      ? ''
                      : order.intent.service,
                  remark: order.intent.reason,
                },
              ],
              selectedRowIds: [rowId],
              selectedCandidates: [],
              acceptedModificationIds: [],
              analysisFingerprint: '',
            }
          : undefined);
      if (selection) {
        const draftId = await saveTrafficDesignDraft(selection, order.id, {
          restoreOnly: true,
        });
        history.push(
          scopeUrl('/firemon/policies', order.plan.instanceId, {
            tab: 'query',
            snapshotId: String(order.plan.snapshotId),
            restoreDraft: draftId,
            ...explicitPreviewParams(history.location.search),
          }),
        );
      } else {
        history.push(
          scopeUrl('/firemon/policies/design', order.plan.instanceId, {
            snapshotId: String(order.plan.snapshotId),
            sourceOrderId: order.id,
            ...explicitPreviewParams(history.location.search),
          }),
        );
      }
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : '需求恢复失败，请重试',
      );
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  };
  const progressStep =
    pending || order.status === 'returned'
      ? 1
      : order.status === 'cancelled'
        ? order.approval
          ? 2
          : 1
        : order.status === 'queued'
          ? 2
          : order.status === 'succeeded'
            ? 4
            : 3;
  const nextStep: Record<ChangeOrder['status'], string> = {
    pending_approval: canReview
      ? '核对访问范围、配置基线与变更窗口，再批准或退回本工单。'
      : '等待独立审批人核对。申请人和最近编辑人不能审批此工单。',
    queued: '申请已确认，前往本工单的下发详情查看目标状态并开始执行。',
    running: '本工单正在执行，查看独立任务的预检、配置与回读进度。',
    succeeded: '执行与回读验证已完成，可在下发详情检查本工单的结果证据。',
    failed: '执行遇到明确失败，先查看失败阶段与日志，再决定是否重试。',
    unknown: '设备结果尚未明确，请先核对实际配置；核对完成前保留目标锁。',
    returned: '根据退回意见修改需求并生成新申请，原工单与审阅记录保留。',
    cancelled: '本工单已撤销。再次开通需要新建申请并重新确认。',
  };
  return (
    <>
      <Card variant="borderless" style={{ marginBottom: 20 }}>
        <div className="fm-change-heading">
          <div>
            <h2>{order.title}</h2>
            <div className="fm-change-meta">
              <Typography.Text copyable className="fw-code">
                {order.number}
              </Typography.Text>
              <span>申请人：{order.requester.name}</span>
              <span>{localTime(order.submittedAt)} 提交</span>
              <span>版本 v{order.revision}</span>
            </div>
          </div>
          <Tag color={statusColors[order.status]}>
            {statusLabels[order.status]}
          </Tag>
        </div>
        <div className="fm-change-steps" style={{ marginTop: 20 }}>
          <Steps
            size="small"
            current={progressStep}
            status={order.status === 'returned' ? 'error' : undefined}
            items={[
              { title: '申请已提交' },
              { title: '审批确认' },
              { title: '独立排队' },
              { title: '下发与验证' },
            ]}
          />
        </div>
        <div className="fm-change-next-step">
          <span>{isOwner ? '下一步' : '流程说明'}</span>
          <Typography.Text>{nextStep[order.status]}</Typography.Text>
          {pending && <Tag>{canReview ? '可独立审批' : '等待独立审批'}</Tag>}
        </div>
        {order.retryOfId && (
          <div className="fm-change-footer-note">
            重新申请自{' '}
            <Button
              type="link"
              size="small"
              onClick={() =>
                history.push(
                  orderPath(String(order.retryOfId), 'all', keyword, requester),
                )
              }
            >
              原工单 #{order.retryOfId}
            </Button>
          </div>
        )}
        {order.sourceOrderId && (
          <div className="fm-change-footer-note">
            来源申请：
            <Button
              type="link"
              size="small"
              onClick={() =>
                history.push(
                  orderPath(
                    order.sourceOrderId ?? '',
                    listTab,
                    keyword,
                    requester,
                  ),
                )
              }
            >
              查看已退回的原工单
            </Button>
          </div>
        )}
      </Card>
      <div className="fm-change-grid">
        <ChangeEvidence order={order} />
        <aside className="fm-change-aside">
          {!isOwner && !(pending && canReview) ? (
            <Card variant="borderless" title="管理员只读查看">
              <div className="fm-change-person">
                <Avatar icon={<UserOutlined />} />
                <div>
                  <strong>{order.requester.name}</strong>
                  <span>{order.requester.username} · 工单申请人</span>
                </div>
              </div>
              <Alert
                type="info"
                showIcon
                title="此工单由其他用户创建"
                description="可查阅本工单的申请、审批与执行记录。待审工单由独立账号审批，申请人可撤销或修改已退回的申请。"
              />
              {order.approval && (
                <div style={{ marginTop: 18 }}>
                  <div className="fm-change-inline-label">确认记录</div>
                  <Typography.Paragraph>
                    {order.approval.actor.name} · {localTime(order.approval.at)}
                  </Typography.Paragraph>
                  <Typography.Paragraph type="secondary">
                    {order.approval.comment}
                  </Typography.Paragraph>
                </div>
              )}
              {order.tasks.length > 0 && (
                <Button
                  block
                  className="fm-change-submit"
                  onClick={() => history.push(deploymentPath(order.id))}
                >
                  查看本工单下发
                </Button>
              )}
            </Card>
          ) : pending ? (
            <Card
              variant="borderless"
              title="确认申请"
              className="fm-change-confirm-card"
            >
              <div className="fm-change-note" style={{ marginBottom: 18 }}>
                审批绑定当前版本和变更窗口。申请人及最近编辑人须由其他账号审批。
              </div>
              <Form
                form={form}
                name={`motor-firemon-approval-${order.id}-${order.revision}`}
                layout="vertical"
                initialValues={{
                  comment: '',
                  window: [
                    dayjs().startOf('minute'),
                    dayjs().add(1, 'hour').startOf('minute'),
                  ],
                }}
                onFinish={confirm}
              >
                <Form.Item
                  label="变更窗口"
                  name="window"
                  rules={[
                    { required: true, message: '请选择变更窗口' },
                    {
                      validator: (_, range) =>
                        !range ||
                        (range[1]?.isAfter(range[0]) &&
                          range[1]?.isAfter(dayjs()))
                          ? Promise.resolve()
                          : Promise.reject(
                              new Error('结束时间必须晚于开始时间和当前时间'),
                            ),
                    },
                  ]}
                >
                  <DatePicker.RangePicker
                    showTime
                    disabled={!canReview || busy}
                    style={{ width: '100%' }}
                  />
                </Form.Item>
                {!showComment && (
                  <Button
                    type="text"
                    size="small"
                    onClick={() => setShowComment(true)}
                  >
                    添加确认备注
                  </Button>
                )}
                <Form.Item
                  name="comment"
                  label="确认备注（选填）"
                  hidden={!showComment}
                  rules={[{ max: 300, message: '备注最多300字' }]}
                >
                  <Input.TextArea
                    aria-label="确认备注（选填）"
                    rows={2}
                    maxLength={300}
                    placeholder="有需要时补充"
                  />
                </Form.Item>
                <Button
                  className="fm-change-submit"
                  type="primary"
                  htmlType="submit"
                  icon={<CheckCircleOutlined />}
                  block
                  loading={busy}
                  disabled={!canReview}
                  aria-label="确认并加入队列"
                >
                  确认并加入队列
                </Button>
                {!canReview && (
                  <div className="fm-change-footer-note">
                    请由具备审批权限的其他账号确认，提交人和最近编辑人不能审批。
                  </div>
                )}
              </Form>
              <Space style={{ marginTop: 16 }} wrap>
                <Button
                  disabled={busy || !canReview}
                  onClick={() => setReturnOpen(true)}
                  aria-label="退回修改"
                >
                  退回修改
                </Button>
                <Popconfirm
                  title="撤销这张申请工单？"
                  description={`仅撤销 ${order.number}，其他工单保持原状态。`}
                  okText="确认撤销"
                  cancelText="保留申请"
                  onConfirm={cancelOrder}
                >
                  <Button
                    disabled={busy || !isOwner || !access.canFiremonCancel}
                    danger
                    type="text"
                  >
                    撤销申请
                  </Button>
                </Popconfirm>
              </Space>
            </Card>
          ) : order.status === 'returned' ? (
            <Card variant="borderless" title="修改后重新申请">
              <Alert
                type="warning"
                showIcon
                title="本工单已退回"
                description={
                  order.events.filter((item) => item.type === 'returned').at(-1)
                    ?.detail ?? order.events.at(-1)?.detail
                }
              />
              <Typography.Paragraph
                className="fm-change-note"
                style={{ marginTop: 16 }}
              >
                原申请与退回意见继续保留。修改需求将创建关联的新工单，重新核对后才能下发。
              </Typography.Paragraph>
              <Button
                type="primary"
                icon={<EditOutlined />}
                block
                disabled={
                  busy ||
                  !isOwner ||
                  !access.canFiremonSubmit ||
                  !access.canFiremonDesign
                }
                loading={busy}
                onClick={() => void reviseOrder()}
              >
                修改并重新申请
              </Button>
            </Card>
          ) : order.status === 'cancelled' ? (
            <Card variant="borderless" title="申请已取消">
              <Typography.Paragraph type="secondary">
                本工单已结束，保留申请与操作记录。
              </Typography.Paragraph>
              <Button
                block
                onClick={() =>
                  history.push(scopeUrl('/firemon/policies/design'))
                }
                disabled={!access.canFiremonSubmit}
              >
                发起新申请
              </Button>
            </Card>
          ) : (
            <Card variant="borderless" title="确认记录">
              <div className="fm-change-person">
                <Avatar icon={<UserOutlined />} />
                <div>
                  <strong>{order.approval?.actor.name ?? '—'}</strong>
                  <span>
                    {order.approval ? localTime(order.approval.at) : '—'} 确认
                  </span>
                </div>
              </div>
              <Typography.Paragraph>
                {order.approval?.comment}
              </Typography.Paragraph>
              <div className="fm-change-note">
                已确认版本 v{order.approval?.revision}
                ，本工单的执行状态、任务和回读结果单独记录。
              </div>
              <Button
                className="fm-change-submit"
                type="primary"
                icon={<SendOutlined />}
                block
                onClick={() => history.push(deploymentPath(order.id))}
              >
                查看本工单下发
              </Button>
            </Card>
          )}
          <Card variant="borderless" title="工单记录">
            <Timeline
              className="fm-change-timeline"
              items={order.events
                .slice()
                .reverse()
                .map((item) => ({
                  key: item.id,
                  title: <Typography.Text strong>{item.title}</Typography.Text>,
                  content: (
                    <div>
                      <div className="fw-caption">
                        {item.actorName} · {localTime(item.at)}
                      </div>
                      <div className="fm-change-note">{item.detail}</div>
                    </div>
                  ),
                  color:
                    item.type === 'returned' || item.type === 'cancelled'
                      ? 'gray'
                      : 'blue',
                }))}
            />
          </Card>
          <Button
            icon={<ArrowLeftOutlined />}
            onClick={() => history.push(listPath(listTab, keyword, requester))}
          >
            返回申请列表
          </Button>
        </aside>
      </div>
      <Modal
        title="退回本工单修改"
        open={canReview && returnOpen}
        onCancel={() => !busy && setReturnOpen(false)}
        footer={null}
        destroyOnHidden
      >
        <Typography.Paragraph type="secondary">
          {order.number} · {order.title}
        </Typography.Paragraph>
        <Form
          form={returnForm}
          name={`motor-firemon-return-${order.id}`}
          layout="vertical"
          onFinish={returnOrder}
        >
          <Form.Item
            label="退回原因"
            name="reason"
            rules={[
              {
                required: true,
                whitespace: true,
                message: '请填写需要修改的原因',
              },
            ]}
          >
            <Input.TextArea
              aria-label="退回原因"
              rows={4}
              maxLength={300}
              showCount
              placeholder="明确需要补充或调整的访问范围、用途或设计内容"
            />
          </Form.Item>
          <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button disabled={busy} onClick={() => setReturnOpen(false)}>
              取消
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={busy}
              aria-label="确认退回本工单"
            >
              确认退回本工单
            </Button>
          </Space>
        </Form>
      </Modal>
    </>
  );
}

function ApprovalList({
  workspace,
  tab,
  keyword,
  requester,
}: {
  workspace: ReturnType<typeof useChangeWorkspace>;
  tab: TabKey;
  keyword: string;
  requester: RequesterFilter;
}) {
  const access = useAccess();
  const [draftKeyword, setDraftKeyword] = useState(keyword);
  useEffect(() => setDraftKeyword(keyword), [keyword]);
  const canViewAll = workspace.actor?.changeOrderScope === 'all';
  const ownOrders = workspace.orders.filter(
    (order) => order.requester.id === workspace.actor?.id,
  );
  const orders =
    canViewAll && requester === 'all' ? workspace.orders : ownOrders;
  const ownPending = orders.filter(
    (order) =>
      order.status === 'pending_approval' &&
      order.requester.id !== workspace.actor?.id &&
      order.lastEditorId !== workspace.actor?.id &&
      access.canFiremonApprove,
  );
  const confirmed = orders.filter((order) => Boolean(order.approval));
  const returned = orders.filter((order) => order.status === 'returned');
  const pending = orders.filter((order) => order.status === 'pending_approval');
  const filtered = (
    tab === 'pending'
      ? pending
      : tab === 'confirmed'
        ? confirmed
        : tab === 'returned'
          ? returned
          : orders
  ).filter((order) =>
    `${order.number} ${order.title} ${order.intent.source} ${order.intent.destination}`
      .toLowerCase()
      .includes(keyword.toLowerCase()),
  );
  const columns: ProColumns<ChangeOrder>[] = [
    {
      title: '工单 / 需求',
      dataIndex: 'number',
      width: 300,
      render: (_, order) => (
        <div>
          <Button
            type="link"
            className="fm-change-order-link fw-code"
            onClick={() =>
              history.push(orderPath(order.id, tab, keyword, requester))
            }
          >
            {order.number}
          </Button>
          <div className="fm-change-order-title">{order.title}</div>
        </div>
      ),
    },
    {
      title: '访问范围',
      key: 'flow',
      width: 240,
      render: (_, order) => (
        <div>
          <div className="fw-code">
            {order.intent.source} → {order.intent.destination}
          </div>
          <div className="fw-caption">
            {order.intent.service} · {order.plan.sourceZone} →{' '}
            {order.plan.destinationZone}
          </div>
        </div>
      ),
    },
    {
      title: '目标防火墙',
      key: 'target',
      width: 190,
      render: (_, order) => (
        <div>
          {order.plan.deviceName}
          <div className="fw-caption">
            {order.plan.context} · 快照 #{order.plan.snapshotId}
          </div>
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 150,
      render: (_, order) => (
        <Tag color={statusColors[order.status]}>
          {statusLabels[order.status]}
        </Tag>
      ),
    },
    {
      title: '申请人',
      key: 'requester',
      width: 132,
      render: (_, order) => (
        <div>
          {order.requester.name}
          <div className="fw-caption">
            {order.requester.username}
            {order.requester.id === workspace.actor?.id ? ' · 本人' : ''}
          </div>
        </div>
      ),
    },
    {
      title: '提交时间',
      dataIndex: 'submittedAt',
      width: 130,
      render: (_, order) => <div>{localTime(order.submittedAt)}</div>,
    },
    {
      title: '操作',
      valueType: 'option',
      width: 96,
      render: (_, order) => [
        <Button
          key="detail"
          type="link"
          size="small"
          onClick={() =>
            history.push(orderPath(order.id, tab, keyword, requester))
          }
        >
          {access.canFiremonApprove &&
          order.status === 'pending_approval' &&
          order.requester.id !== workspace.actor?.id &&
          order.lastEditorId !== workspace.actor?.id
            ? '审阅确认'
            : '查看详情'}
        </Button>,
      ],
    },
  ];
  return (
    <>
      <Card variant="borderless" className="fm-change-overview-card">
        <div className="fm-change-toolbar" style={{ marginBottom: 0 }}>
          <div className="fm-change-metrics">
            {[
              {
                label: '待我确认',
                value: ownPending.length,
                tab: 'pending' as const,
                scope: 'mine' as const,
                note: '独立审批 · 核对后入队',
              },
              {
                label: '已确认',
                value: confirmed.length,
                tab: 'confirmed' as const,
                scope: requester,
                note: '确认记录 · 进入独立执行',
              },
              {
                label: '已退回',
                value: returned.length,
                tab: 'returned' as const,
                scope: requester,
                note: '补充需求 · 生成新申请',
              },
            ].map((metric) => (
              <button
                type="button"
                key={metric.label}
                className="fm-change-metric"
                aria-label={`查看${metric.label}的工单`}
                onClick={() =>
                  history.replace(listPath(metric.tab, '', metric.scope))
                }
              >
                <span>{metric.label}</span>
                <strong>{metric.value}</strong>
                <small>{metric.note}</small>
              </button>
            ))}
          </div>
          <Space wrap>
            <Tag color={canViewAll && requester === 'all' ? 'blue' : 'default'}>
              {canViewAll && requester === 'all' ? '全部工单' : '我的工单'}
            </Tag>
            {canViewAll ? (
              <Select
                aria-label="筛选申请人"
                value={requester}
                style={{ width: 156 }}
                options={[
                  { value: 'all', label: '所有申请人' },
                  { value: 'mine', label: '仅我的申请' },
                ]}
                onChange={(value: RequesterFilter) =>
                  history.replace(listPath(tab, keyword, value))
                }
              />
            ) : (
              <Typography.Text type="secondary">
                {workspace.actor?.name ?? '—'} 的申请
              </Typography.Text>
            )}
          </Space>
        </div>
        <div className="fm-change-footer-note">
          {canViewAll && requester === 'all'
            ? '“待我确认”统计可由当前账号独立审批的申请。'
            : '状态计数覆盖本人申请。每张工单由独立账号核对后进入下发队列。'}
        </div>
      </Card>
      <ProTable<ChangeOrder>
        rowKey="id"
        columns={columns}
        dataSource={filtered}
        search={false}
        headerTitle={
          <Space>
            <FileTextOutlined />
            {canViewAll && requester === 'all' ? '全部工单' : '我的工单'}
          </Space>
        }
        options={{
          reload: false,
          fullScreen: false,
          density: true,
          setting: false,
        }}
        scroll={{ x: 1250 }}
        pagination={{
          pageSize: 8,
          hideOnSinglePage: true,
          showTotal: (total) => `共 ${total} 张工单`,
        }}
        tableRender={(_, dom) => (
          <>
            <Tabs
              activeKey={tab}
              onChange={(key) =>
                history.replace(listPath(key as TabKey, keyword, requester))
              }
              style={{ padding: '0 24px' }}
              items={[
                { key: 'pending', label: `待确认 ${pending.length}` },
                { key: 'confirmed', label: `已确认 ${confirmed.length}` },
                { key: 'returned', label: `已退回 ${returned.length}` },
                { key: 'all', label: `全部 ${orders.length}` },
              ]}
            />
            {dom}
          </>
        )}
        toolBarRender={() => [
          <Input.Search
            key="search"
            aria-label="搜索申请工单"
            placeholder="工单号、需求或地址"
            allowClear
            value={draftKeyword}
            onChange={(event) => setDraftKeyword(event.target.value)}
            onSearch={(value) =>
              history.replace(listPath(tab, value.trim(), requester))
            }
            style={{ width: 240 }}
          />,
          <Button
            key="new"
            type="primary"
            icon={<PlusOutlined />}
            disabled={!access.canFiremonSubmit}
            onClick={() => history.push(scopeUrl('/firemon/policies/design'))}
          >
            申请策略开通
          </Button>,
        ]}
      />
    </>
  );
}

export default function FiremonApprovals() {
  const workspace = useChangeWorkspace();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const orderId = params.get('orderId');
  const rawTab = params.get('tab');
  const keyword = params.get('keyword') ?? '';
  const canViewAll = workspace.actor?.changeOrderScope === 'all';
  const requester: RequesterFilter =
    canViewAll && params.get('requester') !== 'mine' ? 'all' : 'mine';
  const tab: TabKey =
    rawTab === 'confirmed' || rawTab === 'returned' || rawTab === 'all'
      ? rawTab
      : 'pending';
  const order = orderId
    ? workspace.orders.find((item) => item.id === orderId)
    : undefined;
  return (
    <FiremonPage
      title={orderId ? '审批确认' : '策略申请与审批'}
      subTitle={
        orderId
          ? order && order.requester.id !== workspace.actor?.id
            ? '查看申请证据与独立审批记录'
            : '核对当前申请，确认后仅将本工单加入下发队列'
          : canViewAll
            ? '查看申请、独立审批和逐单执行记录'
            : '查看并操作本人创建的申请工单'
      }
      breadcrumb={{
        items: [
          { title: '网络安全' },
          { title: '策略申请与审批' },
          ...(orderId ? [{ title: '工单详情' }] : []),
        ],
      }}
      extra={
        orderId ? (
          <Button
            icon={<ArrowLeftOutlined />}
            onClick={() => history.push(listPath(tab, keyword, requester))}
          >
            返回申请列表
          </Button>
        ) : (
          <Button onClick={() => history.push('/firemon/deployments')}>
            下发队列
          </Button>
        )
      }
    >
      {workspace.notice && (
        <Alert
          style={{ marginBottom: 20 }}
          showIcon
          type="warning"
          title={workspace.notice}
        />
      )}
      {workspace.error ? (
        <Alert
          type="error"
          showIcon
          title="无法加载申请工单"
          description={workspace.error.message}
        />
      ) : workspace.isLoading ? (
        <Card variant="borderless">
          <Skeleton active />
        </Card>
      ) : orderId ? (
        order ? (
          <ApprovalDetails
            key={`${workspace.actor?.id}:${order.id}:${order.revision}`}
            order={order}
            workspace={workspace}
            listTab={tab}
            keyword={keyword}
            requester={requester}
          />
        ) : (
          <Card variant="borderless">
            <Result
              status="404"
              title="未找到这张工单"
              subTitle="请核对工单链接，或返回当前用户的申请列表。"
              extra={
                <Button
                  onClick={() =>
                    history.push(listPath(tab, keyword, requester))
                  }
                >
                  返回申请列表
                </Button>
              }
            />
          </Card>
        )
      ) : (
        <ApprovalList
          key={`${workspace.actor?.id}:${tab}:${keyword}:${requester}`}
          workspace={workspace}
          tab={tab}
          keyword={keyword}
          requester={requester}
        />
      )}
    </FiremonPage>
  );
}
