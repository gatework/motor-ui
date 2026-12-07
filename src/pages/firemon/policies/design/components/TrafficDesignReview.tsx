import {
  ArrowLeftOutlined,
  FileSearchOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { history, useAccess } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  Card,
  Drawer,
  Empty,
  Skeleton,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import { useRef, useState } from 'react';
import { previewLiveRow } from '@/services/motor/firemon/live/traffic';
import {
  trafficRowToTsv,
  trafficServiceInput,
} from '@/services/motor/firemon/traffic-batch-input';
import type { TrafficDraftRow } from '@/services/motor/firemon/traffic-batch-types';
import {
  getTrafficDesignDraft,
  submitTrafficDesignDraft,
  type TrafficDesignDraft,
  trafficDraftInput,
} from '@/services/motor/firemon/traffic-design-handoff';
import { explicitPreviewParams } from '@/utils/navigation';
import CopyAction from '../../../components/CopyAction';
import { scopeUrl } from '../../../components/ScopeBar';
import TrafficChangeEvidence from '../../../components/TrafficChangeEvidence';
import './traffic-design.less';

export default function TrafficDesignReview({
  draftId,
  actorId,
  instanceId,
  snapshotId,
}: {
  draftId: string;
  actorId: number;
  instanceId: number;
  snapshotId: number | null;
}) {
  const access = useAccess();
  const previewParams = explicitPreviewParams(history.location.search);
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const queryKey = [
    'motor',
    'firemon',
    'traffic-design-draft',
    actorId,
    draftId,
  ] as const;
  const query = useQuery({
    queryKey,
    queryFn: () => getTrafficDesignDraft(draftId),
    enabled: actorId > 0,
    staleTime: Infinity,
    retry: false,
  });
  const draft = query.data;
  const [submitting, setSubmitting] = useState(false);
  const [detailRow, setDetailRow] = useState<string>();
  const [showCommands, setShowCommands] = useState(false);
  const submitLock = useRef(false);
  const updateDraft = (value: TrafficDesignDraft) =>
    queryClient.setQueryData(queryKey, value);
  const returnPath = (restoreDraft?: string) =>
    scopeUrl('/firemon/policies', instanceId, {
      tab: 'query',
      snapshotId: String(snapshotId),
      ...(restoreDraft ? { restoreDraft } : {}),
      ...previewParams,
    });
  const submit = async () => {
    if (!draft || draft.restoreOnly || submitLock.current) return;
    submitLock.current = true;
    setSubmitting(true);
    try {
      const updated = await submitTrafficDesignDraft(
        draft.id,
        draft.submissionMeta ?? {},
        updateDraft,
      );
      updateDraft(updated);
      const successes = updated.submissions.filter(
        (item) => item.status === 'submitted',
      ).length;
      if (successes === updated.selection.selectedRowIds.length)
        message.success(`已提交 ${successes} 张申请。`);
      else message.warning('部分申请未提交，可单独重试失败项。');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '申请未能完成。');
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };
  if (query.isLoading)
    return (
      <Card variant="borderless">
        <Skeleton active />
      </Card>
    );
  if (query.error)
    return (
      <Alert
        showIcon
        type="error"
        title="无法恢复设计草稿"
        description={query.error.message}
        action={
          <Button onClick={() => history.push(returnPath())}>
            返回批量查询
          </Button>
        }
      />
    );
  if (!draft) return <Empty description="请先登录并选择访问需求" />;
  if (
    draft.selection.scope.instanceId !== instanceId ||
    draft.selection.scope.snapshotId !== snapshotId
  )
    return (
      <Alert
        showIcon
        type="warning"
        title="草稿与当前设备或快照不一致"
        action={
          <Button
            onClick={() =>
              history.replace(
                scopeUrl(
                  '/firemon/policies/design',
                  draft.selection.scope.instanceId ?? undefined,
                  {
                    batchDraft: draft.id,
                    snapshotId: String(draft.selection.scope.snapshotId),
                    ...previewParams,
                  },
                ),
              )
            }
          >
            返回草稿范围
          </Button>
        }
      />
    );
  if (draft.restoreOnly)
    return (
      <Alert
        showIcon
        type="info"
        title="请重新查询退回的需求"
        description="恢复输入后重新选择需要开通的范围。"
        action={
          <Button onClick={() => history.push(returnPath(draft.id))}>
            返回查询
          </Button>
        }
      />
    );
  const rows = draft.selection.sourceDraft.filter((item) =>
    draft.selection.selectedRowIds.includes(item.id),
  );
  const successes = draft.submissions.filter(
    (item) => item.status === 'submitted',
  ).length;
  const remaining = rows.length - successes;
  const selected = rows.find((row) => row.id === detailRow);
  const proposals = selected
    ? draft.selection.selectedCandidates.filter(
        (item) => item.rowId === selected.id,
      )
    : [];
  const hasDescription = rows.some((row) => row.remark?.trim());
  const addRequests = new Set(
    draft.selection.selectedCandidates
      .filter((item) => item.kind === 'add')
      .map((item) => item.rowId),
  ).size;
  const modifyRequests = new Set(
    draft.selection.selectedCandidates
      .filter((item) => item.kind === 'modify')
      .map((item) => item.rowId),
  ).size;
  const rowNumber = (row: TrafficDraftRow) =>
    draft.selection.sourceDraft.findIndex((item) => item.id === row.id) + 1;
  const cell = (
    value: string,
    row: TrafficDraftRow,
    label: string,
    code = true,
  ) => (
    <div className="fm-batch-value-cell fw-copy-host">
      <Typography.Paragraph
        className={`${code ? 'fw-code ' : ''}fm-batch-review-value`}
        ellipsis={{ rows: 3, expandable: true, symbol: '展开' }}
      >
        {value || '—'}
      </Typography.Paragraph>
      {value && (
        <CopyAction
          text={value}
          label={`复制第 ${rowNumber(row)} 行${label}`}
          tooltip={`复制${label}`}
        />
      )}
    </div>
  );
  let commands = '';
  if (selected && showCommands) {
    try {
      commands = previewLiveRow(
        trafficDraftInput(draft, selected.id),
      ).commands.join('\n');
    } catch (error) {
      commands = error instanceof Error ? error.message : '无法生成命令预览';
    }
  }
  return (
    <div className="fm-batch-review-main">
      <Card
        variant="borderless"
        title="核对访问范围"
        extra={
          <Typography.Text type="secondary">
            {rows.length} 条申请
          </Typography.Text>
        }
      >
        <div className="fm-batch-review-summary">
          <Space size={8} wrap>
            <Tag color="blue">新增申请 {addRequests}</Tag>
            <Tag color="gold">修改申请 {modifyRequests}</Tag>
          </Space>
          <Typography.Text type="secondary">
            每条申请分别由另一位授权账号审批
          </Typography.Text>
        </div>
        <Table<TrafficDraftRow>
          rowKey="id"
          aria-label="待提交的访问需求"
          size="middle"
          pagination={false}
          scroll={{ x: hasDescription ? 1030 : 840 }}
          dataSource={rows}
          columns={[
            { title: '#', width: 50, render: (_, row) => rowNumber(row) },
            {
              title: '源 IP',
              width: 190,
              render: (_, row) => cell(row.source, row, '源 IP'),
            },
            {
              title: '目的 IP',
              width: 190,
              render: (_, row) => cell(row.destination, row, '目的 IP'),
            },
            {
              title: '服务',
              width: 190,
              render: (_, row) => cell(trafficServiceInput(row), row, '服务'),
            },
            ...(hasDescription
              ? [
                  {
                    title: '接口描述',
                    width: 190,
                    render: (_: unknown, row: TrafficDraftRow) =>
                      cell(row.remark ?? '', row, '接口描述', false),
                  },
                ]
              : []),
            {
              title: '变更',
              width: 90,
              render: (_, row) => (
                <Space size={4} wrap>
                  {[
                    ...new Set(
                      draft.selection.selectedCandidates
                        .filter((item) => item.rowId === row.id)
                        .map((item) => item.kind),
                    ),
                  ].map((kind) => (
                    <Tag key={kind} color={kind === 'add' ? 'blue' : 'gold'}>
                      {kind === 'add' ? '新增' : '修改'}
                    </Tag>
                  ))}
                </Space>
              ),
            },
            {
              title: '操作',
              width: 130,
              render: (_, row) => (
                <div className="fm-batch-row-actions fw-copy-host">
                  <Button
                    type="link"
                    size="small"
                    aria-label={`查看第 ${rowNumber(row)} 行变更详情`}
                    onClick={() => {
                      setDetailRow(row.id);
                      setShowCommands(false);
                    }}
                  >
                    详情
                  </Button>
                  <CopyAction
                    text={trafficRowToTsv(row)}
                    label={`复制第 ${rowNumber(row)} 行`}
                    tooltip="复制整行"
                  />
                </div>
              ),
            },
          ]}
        />
        <div className="fm-batch-review-actions">
          <Button
            icon={<ArrowLeftOutlined aria-hidden />}
            disabled={submitting}
            onClick={() => history.push(returnPath(draft.id))}
          >
            返回调整
          </Button>
          {remaining ? (
            <Button
              type="primary"
              icon={<SendOutlined aria-hidden />}
              loading={submitting}
              disabled={!access.canFiremonSubmit}
              onClick={() => void submit()}
            >
              {successes
                ? `重试 ${remaining} 条未提交需求`
                : `提交 ${rows.length} 张申请`}
            </Button>
          ) : (
            <Button
              type="primary"
              icon={<FileSearchOutlined aria-hidden />}
              onClick={() =>
                history.push(
                  `/firemon/approvals?${new URLSearchParams({ requester: 'mine', ...previewParams })}`,
                )
              }
            >
              查看我的申请
            </Button>
          )}
        </div>
      </Card>
      {draft.submissions.length > 0 && (
        <Card
          variant="borderless"
          title="提交结果"
          extra={
            <Tag color={remaining ? 'gold' : 'success'}>
              已提交 {successes} / {rows.length}
            </Tag>
          }
        >
          <Table
            rowKey="rowId"
            pagination={false}
            size="small"
            dataSource={draft.submissions}
            columns={[
              {
                title: '需求',
                width: 90,
                render: (_, row) =>
                  `第 ${draft.selection.sourceDraft.findIndex((item) => item.id === row.rowId) + 1} 条`,
              },
              {
                title: '状态',
                width: 120,
                render: (_, row) => (
                  <Tag color={row.status === 'submitted' ? 'success' : 'error'}>
                    {row.status === 'submitted' ? '待独立审批' : '提交失败'}
                  </Tag>
                ),
              },
              {
                title: '申请 / 原因',
                render: (_, row) =>
                  row.orderId ? (
                    <Button
                      type="link"
                      onClick={() =>
                        history.push(
                          `/firemon/approvals?${new URLSearchParams({ orderId: row.orderId ?? '', ...previewParams })}`,
                        )
                      }
                    >
                      {row.orderNumber}
                    </Button>
                  ) : (
                    row.error
                  ),
              },
            ]}
          />
        </Card>
      )}
      <Drawer
        open={Boolean(selected)}
        title="需求变更详情"
        onClose={() => setDetailRow(undefined)}
        size={Math.min(
          900,
          typeof window === 'undefined' ? 900 : window.innerWidth,
        )}
      >
        {selected && (
          <>
            <TrafficChangeEvidence proposals={proposals} />
            <Button
              style={{ marginTop: 20 }}
              onClick={() => setShowCommands((value) => !value)}
            >
              {showCommands ? '收起命令预览' : '查看命令预览'}
            </Button>
            {showCommands && (
              <Card
                size="small"
                title="命令预览"
                style={{ marginTop: 12 }}
                extra={
                  <CopyAction
                    label="复制本条需求命令预览"
                    tooltip="复制命令预览"
                    text={commands}
                    className="fw-copy-always"
                  />
                }
              >
                <Typography.Paragraph type="secondary">
                  提交时按独立申请分配资源名称。
                </Typography.Paragraph>
                <pre className="fm-batch-command-preview">{commands}</pre>
              </Card>
            )}
          </>
        )}
      </Drawer>
    </div>
  );
}
