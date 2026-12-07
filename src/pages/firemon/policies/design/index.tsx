import {
  ArrowLeftOutlined,
  FileSearchOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { history, useAccess, useLocation } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Empty,
  Form,
  Input,
  Result,
  Skeleton,
  Tag,
  Typography,
} from 'antd';
import { useEffect, useRef, useState } from 'react';
import type { ChangeOrder } from '@/services/motor/firemon/change-workflow';
import {
  analyzeTrafficBatch,
  createTrafficDesignSelection,
  type TrafficBatchAnalysis,
  type TrafficDraftRow,
} from '@/services/motor/firemon/live/traffic';
import { saveTrafficDesignDraft } from '@/services/motor/firemon/traffic-design-handoff';
import { explicitPreviewParams } from '@/utils/navigation';
import { AccessIntent } from '../../components/ChangeEvidence';
import FiremonPage from '../../components/FiremonPage';
import ScopeBar, { scopeUrl, useFiremonScope } from '../../components/ScopeBar';
import TrafficChangeEvidence from '../../components/TrafficChangeEvidence';
import useChangeWorkspace from '../../components/useChangeWorkspace';
import TrafficBatchWorkbench from '../components/TrafficBatchWorkbench';
import '../../approvals/style.less';
import TrafficDesignReview from './components/TrafficDesignReview';
import './components/traffic-design.less';

type IntentValues = {
  source: string;
  destination: string;
  service: string;
  reason: string;
};

function DesignFlow({
  workspace,
  sourceOrder,
}: {
  workspace: ReturnType<typeof useChangeWorkspace>;
  sourceOrder: ChangeOrder;
}) {
  const { message, modal } = App.useApp();
  const access = useAccess();
  const previewParams = explicitPreviewParams(history.location.search);
  const initial: IntentValues = {
    ...sourceOrder.intent,
  };
  const [form] = Form.useForm<IntentValues>();
  const [intent, setIntent] = useState<IntentValues>(initial);
  const [reviewing, setReviewing] = useState(false);
  const [uncovered, setUncovered] = useState(false);
  const [showDescription, setShowDescription] = useState(
    Boolean(initial.reason),
  );
  const [submitting, setSubmitting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const submitLock = useRef(false);
  const unblockRef = useRef<(() => void) | undefined>(undefined);
  const requestKey = useRef(crypto.randomUUID());
  const { instanceId, snapshotId, device } = useFiremonScope();
  const [analysis, setAnalysis] = useState<TrafficBatchAnalysis>();
  const [accepted, setAccepted] = useState<string[]>([]);
  const selected = analysis?.rows[0];
  const ready =
    !!selected?.proposals.length &&
    selected.proposals.every(
      (p) => !p.requiresAcceptance || accepted.includes(p.id),
    );
  useEffect(() => {
    if (!dirty) return;
    let asking = false;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const unblock = history.block((transition) => {
      if (submitLock.current || asking) return;
      asking = true;
      modal.confirm({
        title: '离开未提交的申请？',
        content: '本次修改尚未保存。',
        okText: '离开',
        cancelText: '继续编辑',
        afterClose: () => {
          asking = false;
        },
        onOk: () => {
          unblock();
          unblockRef.current = undefined;
          setDirty(false);
          transition.retry();
        },
      });
    });
    unblockRef.current = unblock;
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      unblock();
      unblockRef.current = undefined;
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [dirty, modal]);
  const submit = async () => {
    if (submitLock.current || sourceOrder.requester.id !== workspace.actor?.id)
      return;
    if (!ready || !analysis || !selected) return;
    submitLock.current = true;
    setSubmitting(true);
    try {
      const order = await workspace.submit({
        requestKey: requestKey.current,
        intent: {
          source: intent.source,
          destination: intent.destination,
          service: intent.service,
          reason: intent.reason,
        },
        instanceId: sourceOrder.plan.instanceId,
        snapshotId: snapshotId ?? 0,
        traffic: {
          batchId: requestKey.current,
          rowId: selected.rowId,
          selection: createTrafficDesignSelection(
            [selected.input],
            analysis.scope,
            [selected.rowId],
            accepted,
            analysis,
          ),
        },
        sourceOrderId: sourceOrder.id,
      });
      unblockRef.current?.();
      unblockRef.current = undefined;
      setDirty(false);
      message.success('申请已提交');
      history.push(
        `/firemon/approvals?${new URLSearchParams({ orderId: order.id, ...previewParams })}`,
      );
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : '提交失败，请重试',
      );
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };
  return (
    <div className="fm-simple-design">
      <Card
        variant="borderless"
        title={reviewing ? '核对变更' : '调整访问需求'}
        extra={<Tag>来源 {sourceOrder.number}</Tag>}
      >
        {!reviewing ? (
          <Form<IntentValues>
            form={form}
            name={`motor-firemon-returned-intent-${sourceOrder.id}`}
            layout="vertical"
            initialValues={initial}
            onValuesChange={() => {
              setDirty(true);
              setUncovered(false);
            }}
            onFinish={async (values) => {
              const next = {
                source: values.source.trim(),
                destination: values.destination.trim(),
                service: values.service.trim(),
                reason: values.reason?.trim() ?? '',
              };
              const ip =
                next.service.toUpperCase() === 'IP' ||
                next.service.toLowerCase() === 'any';
              const row: TrafficDraftRow = {
                id:
                  sourceOrder.rowKey ||
                  sourceOrder.traffic?.rowId ||
                  'returned-' + sourceOrder.id,
                source: next.source,
                destination: next.destination,
                protocol: ip ? 'ip' : 'tcp',
                ports: ip ? '' : next.service,
                remark: next.reason,
              };
              setSubmitting(true);
              try {
                const result = await analyzeTrafficBatch(
                  [row],
                  { instanceId, snapshotId, context: device?.context },
                  access.canFiremonDesign,
                );
                if (!result.rows[0].proposals.length) {
                  setUncovered(true);
                  return;
                }
                setAnalysis(result);
                setAccepted([]);
                requestKey.current = crypto.randomUUID();
              } catch (error) {
                message.error(
                  error instanceof Error ? error.message : '无法生成设计',
                );
                return;
              } finally {
                setSubmitting(false);
              }
              setIntent(next);
              setReviewing(true);
              setDirty(true);
            }}
          >
            <div className="fm-simple-design-fields">
              <Form.Item
                name="source"
                label="源 IP"
                rules={[
                  { required: true, whitespace: true, message: '请输入源 IP' },
                ]}
              >
                <Input />
              </Form.Item>
              <Form.Item
                name="destination"
                label="目的 IP"
                rules={[
                  {
                    required: true,
                    whitespace: true,
                    message: '请输入目的 IP',
                  },
                ]}
              >
                <Input />
              </Form.Item>
              <Form.Item
                name="service"
                label="服务"
                rules={[{ required: true, message: '请选择服务' }]}
              >
                <Input placeholder="TCP/443，UDP/53 或 IP" />
              </Form.Item>
            </div>
            {!showDescription && (
              <Button
                type="text"
                size="small"
                onClick={() => setShowDescription(true)}
              >
                添加接口描述
              </Button>
            )}
            <Form.Item
              name="reason"
              label="接口描述（选填）"
              hidden={!showDescription}
            >
              <Input.TextArea
                rows={2}
                maxLength={2000}
                placeholder="例如：应用访问健康检查接口"
              />
            </Form.Item>
            {uncovered && (
              <Alert
                type="warning"
                showIcon
                title="当前范围需要重新查询"
                description="请从策略查询中录入并分析新的访问范围。"
              />
            )}
            <div className="fm-batch-review-actions">
              <Button
                onClick={() =>
                  history.push(
                    `/firemon/approvals?${new URLSearchParams({ orderId: sourceOrder.id, ...previewParams })}`,
                  )
                }
              >
                返回申请
              </Button>
              <Button
                type="primary"
                htmlType="submit"
                disabled={!access.canFiremonSubmit}
                loading={submitting}
              >
                查看变更
              </Button>
            </div>
          </Form>
        ) : (
          <>
            <AccessIntent
              {...intent}
              sourceZone={selected?.proposals[0]?.conditions.sourceZone || '—'}
              destinationZone={
                selected?.proposals[0]?.conditions.destinationZone || '—'
              }
            />
            <TrafficChangeEvidence proposals={selected?.proposals ?? []} />
            {selected?.proposals
              .filter((p) => p.requiresAcceptance)
              .map((p) => (
                <Checkbox
                  key={p.id}
                  checked={accepted.includes(p.id)}
                  onChange={(e) =>
                    setAccepted((v) =>
                      e.target.checked
                        ? [...v, p.id]
                        : v.filter((id) => id !== p.id),
                    )
                  }
                >
                  接受对 {p.ruleName} 的修改
                </Checkbox>
              ))}
            {intent.reason && (
              <Typography.Paragraph className="fm-simple-design-note">
                接口描述：{intent.reason}
              </Typography.Paragraph>
            )}
            <div className="fm-batch-review-actions">
              <Button
                icon={<ArrowLeftOutlined />}
                disabled={submitting}
                onClick={() => setReviewing(false)}
              >
                返回调整
              </Button>
              <Button
                type="primary"
                icon={<SendOutlined />}
                loading={submitting}
                disabled={
                  !workspace.actor || !access.canFiremonSubmit || !ready
                }
                onClick={() => void submit()}
              >
                提交申请
              </Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

export default function FiremonPolicyDesign() {
  const { device, instanceId, snapshotId, scopeValid } = useFiremonScope();
  const access = useAccess();
  const workspace = useChangeWorkspace();
  const location = useLocation();
  const ownApplicationsPath = `/firemon/approvals?${new URLSearchParams({ requester: 'mine', ...explicitPreviewParams(location.search) })}`;
  const batchDraftId = new URLSearchParams(location.search).get('batchDraft');
  const sourceOrderId = new URLSearchParams(location.search).get(
    'sourceOrderId',
  );
  const sourceOrder = sourceOrderId
    ? workspace.orders.find((item) => item.id === sourceOrderId)
    : undefined;
  const covered = Boolean(device && scopeValid && snapshotId);
  return (
    <FiremonPage
      title="策略设计"
      breadcrumb={{ items: [{ title: '网络安全' }, { title: '策略设计' }] }}
      extra={
        <Button
          icon={<FileSearchOutlined aria-hidden />}
          onClick={() => history.push(ownApplicationsPath)}
        >
          我的申请
        </Button>
      }
    >
      <ScopeBar compact />
      {workspace.error ? (
        <Alert
          type="error"
          showIcon
          title="无法加载申请工作区"
          description={workspace.error.message}
        />
      ) : workspace.isLoading ? (
        <Card variant="borderless">
          <Skeleton active />
        </Card>
      ) : batchDraftId ? (
        <TrafficDesignReview
          key={`${batchDraftId}:${workspace.actor?.id}`}
          draftId={batchDraftId}
          actorId={workspace.actor?.id ?? 0}
          instanceId={instanceId}
          snapshotId={snapshotId}
        />
      ) : sourceOrderId &&
        (sourceOrder?.status !== 'returned' ||
          sourceOrder.requester.id !== workspace.actor?.id) ? (
        <Card variant="borderless">
          <Result
            status="404"
            title="来源工单不可用于重新申请"
            subTitle="请从已退回的本人申请进入修改流程。"
            extra={
              <Button onClick={() => history.push(ownApplicationsPath)}>
                返回工单列表
              </Button>
            }
          />
        </Card>
      ) : covered && sourceOrder ? (
        <DesignFlow
          key={`${instanceId}-${snapshotId}-${sourceOrderId ?? 'new'}`}
          workspace={workspace}
          sourceOrder={sourceOrder}
        />
      ) : !sourceOrderId ? (
        <TrafficBatchWorkbench
          key={`${instanceId}-${snapshotId}`}
          scope={{ instanceId, snapshotId, context: device?.context }}
          canQuery={access.canFiremonQuery}
          canDesign={access.canFiremonDesign}
          restoreDraftId={
            new URLSearchParams(location.search).get('restoreDraft') ??
            undefined
          }
          onCreateDesign={async (selection, originalOrderId) => {
            const id = await saveTrafficDesignDraft(selection, originalOrderId);
            return scopeUrl('/firemon/policies/design', instanceId, {
              batchDraft: id,
              snapshotId: String(snapshotId),
              ...explicitPreviewParams(location.search),
            });
          }}
        />
      ) : (
        <Card variant="borderless">
          <Empty
            description={
              scopeValid
                ? '当前实例尚无配置快照，请先导入或采集配置。'
                : '快照与实例不匹配，无法沿用此前设计结论'
            }
          >
            <Button
              onClick={() => history.push(scopeUrl('/firemon/policies/design'))}
            >
              打开可用防火墙
            </Button>
          </Empty>
        </Card>
      )}
    </FiremonPage>
  );
}
