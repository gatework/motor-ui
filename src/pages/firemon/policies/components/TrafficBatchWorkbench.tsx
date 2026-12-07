import {
  ClearOutlined,
  DownloadOutlined,
  EditOutlined,
  FileExcelOutlined,
  QuestionCircleOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { history, useLocation } from '@umijs/max';
import { Alert, App, Button, Card, Space, Tooltip, Typography } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  analyzeTrafficBatch,
  createTrafficDesignSelection,
  createTrafficDraftRow,
  mergeTrafficDraftRows,
  TRAFFIC_LIMITS,
  type TrafficBatchAnalysis,
  type TrafficDesignSelection,
  type TrafficDraftRow,
  type TrafficScope,
  type TrafficValidation,
  validateTrafficRow,
} from '@/services/motor/firemon/live/traffic';
import { getTrafficDesignDraft } from '@/services/motor/firemon/traffic-design-handoff';
import type { TrafficWorkbookArtifact } from '@/services/motor/firemon/traffic-workbook';
import TrafficBatchResults from './TrafficBatchResults';
import TrafficDraftTable from './TrafficDraftTable';
import TrafficImportPreview, {
  type TrafficImportMode,
  type TrafficImportPreviewData,
} from './TrafficImportPreview';
import './traffic-batch.less';

type Props = {
  scope: TrafficScope;
  canQuery: boolean;
  canDesign: boolean;
  restoreDraftId?: string;
  onCreateDesign: (
    selection: TrafficDesignSelection,
    sourceOrderId?: string,
  ) => string | Promise<string>;
};

function isEmptyRow(row: TrafficDraftRow) {
  return (
    !row.source.trim() &&
    !row.destination.trim() &&
    !row.ports.trim() &&
    !row.remark?.trim() &&
    row.protocol === 'tcp'
  );
}

async function downloadWorkbook(workbook: TrafficWorkbookArtifact) {
  const bytes = new Uint8Array(workbook.bytes);
  const url = URL.createObjectURL(
    new Blob([bytes], { type: workbook.mimeType }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = workbook.filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export default function TrafficBatchWorkbench({
  scope,
  canQuery,
  canDesign,
  restoreDraftId,
  onCreateDesign,
}: Props) {
  const { message, modal } = App.useApp();
  const location = useLocation();
  const [rows, setRows] = useState<TrafficDraftRow[]>(() => [
    createTrafficDraftRow(),
  ]);
  const [analysis, setAnalysis] = useState<TrafficBatchAnalysis>();
  const [editorExpanded, setEditorExpanded] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [stale, setStale] = useState(false);
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [acceptedModificationIds, setAcceptedModificationIds] = useState<
    string[]
  >([]);
  const [preview, setPreview] = useState<TrafficImportPreviewData>();
  const [importMode, setImportMode] = useState<TrafficImportMode>('append');
  const [busy, setBusy] = useState<'import' | 'export' | 'template'>();
  const [creating, setCreating] = useState(false);
  const [restored, setRestored] = useState(false);
  const [sourceOrderId, setSourceOrderId] = useState<string>();
  const fileInput = useRef<HTMLInputElement>(null);
  const unblockRef = useRef<(() => void) | undefined>(undefined);
  const creatingRef = useRef(false);
  const draftRevision = useRef(0);
  const pendingQuery = useRef<AbortController | undefined>(undefined);
  const [querying, setQuerying] = useState(false);
  useEffect(() => () => pendingQuery.current?.abort(), []);
  const restoreAttempt = useRef<string | undefined>(undefined);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const validation = useMemo<Map<string, TrafficValidation>>(
    () =>
      attempted
        ? new Map(rows.map((row) => [row.id, validateTrafficRow(row)]))
        : new Map<string, TrafficValidation>(),
    [rows, attempted],
  );
  const invalidCount = [...validation.values()].filter(
    (item) => !item.valid,
  ).length;
  const meaningfulRows = rows.length === 1 && isEmptyRow(rows[0]) ? [] : rows;
  const reset = useCallback(() => {
    draftRevision.current += 1;
    setRows([createTrafficDraftRow()]);
    setAnalysis(undefined);
    setEditorExpanded(true);
    setSelectedRowIds([]);
    setAcceptedModificationIds([]);
    setDirty(false);
    setAttempted(false);
    setStale(false);
    setRestored(false);
    setSourceOrderId(undefined);
    setPreview(undefined);
  }, []);
  const changeRows = (next: TrafficDraftRow[]) => {
    draftRevision.current += 1;
    setRows(next);
    setEditorExpanded(true);
    setDirty(true);
    setStale((previous) => previous || Boolean(analysis));
    setAnalysis(undefined);
    setSelectedRowIds([]);
    setAcceptedModificationIds([]);
    setRestored(false);
  };

  useEffect(() => {
    if (!dirty) return;
    let confirming = false;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const unblock = history.block((transition) => {
      const next = new URLSearchParams(transition.location.search);
      const sameQuery =
        location.pathname === '/firemon/policies' &&
        new URLSearchParams(location.search).get('tab') === 'query' &&
        transition.location.pathname === '/firemon/policies' &&
        next.get('tab') === 'query' &&
        (next.get('instanceId') ?? String(scope.instanceId)) ===
          String(scope.instanceId) &&
        (next.get('snapshotId') ?? String(scope.snapshotId)) ===
          String(scope.snapshotId) &&
        (next.get('restoreDraft') ?? undefined) === restoreDraftId;
      if (sameQuery) {
        unblock();
        unblockRef.current = undefined;
        transition.retry();
        return;
      }
      if (creatingRef.current) {
        message.info('正在保存设计草稿，请稍候。');
        return;
      }
      if (confirming) return;
      confirming = true;
      modal.confirm({
        title: '离开未保存的批量需求？',
        content:
          '已录入的流量、查询结果和候选选择尚未交接到设计。放弃后需要重新录入。',
        okText: '放弃并离开',
        cancelText: '继续编辑',
        afterClose: () => {
          confirming = false;
        },
        onOk: () => {
          unblock();
          unblockRef.current = undefined;
          reset();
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
  }, [
    dirty,
    location.key,
    location.pathname,
    location.search,
    message,
    modal,
    reset,
    restoreDraftId,
    scope.instanceId,
    scope.snapshotId,
  ]);

  useEffect(() => {
    if (
      !canQuery ||
      !restoreDraftId ||
      restoreAttempt.current === restoreDraftId
    )
      return;
    restoreAttempt.current = restoreDraftId;
    const revision = draftRevision.current;
    void getTrafficDesignDraft(restoreDraftId)
      .then(async (draft) => {
        if (!alive.current) return;
        if (draftRevision.current !== revision) {
          message.warning(
            '输入已发生变化，未覆盖当前草稿；可从设计页重新返回调整。',
          );
          return;
        }
        if (
          draft.selection.scope.instanceId !== scope.instanceId ||
          draft.selection.scope.snapshotId !== scope.snapshotId ||
          draft.selection.scope.context !== scope.context
        )
          throw new Error('设计草稿与当前设备或快照不匹配。');
        const restoredRows = draft.selection.sourceDraft.map((row) => ({
          ...row,
        }));
        const restoredAnalysis = draft.sourceOrderId
          ? undefined
          : await analyzeTrafficBatch(restoredRows, scope, canDesign);
        if (!alive.current || revision !== draftRevision.current) return;
        draftRevision.current += 1;
        setRows(restoredRows);
        setAnalysis(restoredAnalysis);
        setEditorExpanded(Boolean(draft.sourceOrderId));
        setSourceOrderId(draft.sourceOrderId);
        setSelectedRowIds([]);
        setAcceptedModificationIds([]);
        setDirty(true);
        setAttempted(!draft.sourceOrderId);
        setStale(false);
        setRestored(true);
      })
      .catch((error: unknown) => {
        if (alive.current)
          message.error(
            error instanceof Error
              ? error.message
              : '设计草稿恢复失败，当前输入已保留。',
          );
      });
  }, [
    canQuery,
    canDesign,
    restoreDraftId,
    scope.instanceId,
    scope.snapshotId,
    scope.context,
    message,
  ]);

  const clear = () => {
    modal.confirm({
      title: '清空全部流量需求？',
      content: `将清空当前 ${rows.length} 行输入、查询结果和候选选择。`,
      okText: '确认清空',
      cancelText: '继续编辑',
      okButtonProps: { danger: true },
      onOk: reset,
    });
  };
  const query = async () => {
    if (!canQuery || creatingRef.current || pendingQuery.current) return;
    setAttempted(true);
    setSelectedRowIds([]);
    setAcceptedModificationIds([]);
    if (rows.some((row) => !validateTrafficRow(row).valid)) {
      setAnalysis(undefined);
      message.error('请先修正标出的输入问题。');
      return;
    }
    const controller = new AbortController();
    pendingQuery.current = controller;
    const revision = draftRevision.current;
    setQuerying(true);
    try {
      const result = await analyzeTrafficBatch(
        rows,
        scope,
        canDesign,
        controller.signal,
      );
      if (!alive.current || revision !== draftRevision.current) return;
      setAnalysis(result);
      setEditorExpanded(false);
      setStale(false);
    } catch (error) {
      if (
        !alive.current ||
        controller.signal.aborted ||
        revision !== draftRevision.current
      )
        return;
      setAnalysis(undefined);
      message.error(
        error instanceof Error ? error.message : '查询未完成，输入已保留。',
      );
    } finally {
      pendingQuery.current = undefined;
      if (alive.current) setQuerying(false);
    }
  };
  const accept = (proposalId: string, accepted: boolean) => {
    const next = accepted
      ? [...new Set([...acceptedModificationIds, proposalId])]
      : acceptedModificationIds.filter((id) => id !== proposalId);
    setAcceptedModificationIds(next);
    const row = analysis?.rows.find((item) =>
      item.proposals.some((proposal) => proposal.id === proposalId),
    );
    if (!row) return;
    const allAccepted = row.proposals.every(
      (proposal) => !proposal.requiresAcceptance || next.includes(proposal.id),
    );
    setSelectedRowIds((previous) =>
      allAccepted
        ? [...new Set([...previous, row.rowId])]
        : previous.filter((id) => id !== row.rowId),
    );
  };
  const createDesign = async () => {
    if (creatingRef.current || !canDesign || !analysis) return;
    creatingRef.current = true;
    setCreating(true);
    try {
      const selectedModificationIds = analysis.rows
        .filter((row) => selectedRowIds.includes(row.rowId))
        .flatMap((row) => row.proposals)
        .filter(
          (proposal) =>
            proposal.requiresAcceptance &&
            acceptedModificationIds.includes(proposal.id),
        )
        .map((proposal) => proposal.id);
      const selection = createTrafficDesignSelection(
        rows,
        scope,
        selectedRowIds,
        selectedModificationIds,
        analysis,
      );
      if (selection.analysisFingerprint !== analysis.fingerprint)
        throw new Error('查询结果已变化，请重新查询后再设计。');
      const destination = await onCreateDesign(selection, sourceOrderId);
      if (!alive.current) return;
      unblockRef.current?.();
      unblockRef.current = undefined;
      setDirty(false);
      history.push(destination);
    } catch (error) {
      if (alive.current)
        message.error(
          error instanceof Error
            ? error.message
            : '设计草稿保存失败，输入与选择已保留。',
        );
    } finally {
      creatingRef.current = false;
      if (alive.current) setCreating(false);
    }
  };
  const workbookAction = async (kind: 'export' | 'template') => {
    if (busy) return;
    setBusy(kind);
    try {
      const { buildTrafficResultWorkbook, buildTrafficTemplateWorkbook } =
        await import('@/services/motor/firemon/traffic-workbook');
      const workbook =
        kind === 'template'
          ? await buildTrafficTemplateWorkbook()
          : await buildTrafficResultWorkbook({
              rows: meaningfulRows,
              scope,
              analysis: canQuery ? analysis : undefined,
            });
      if (!alive.current) return;
      await downloadWorkbook(workbook);
      message.success(
        kind === 'template' ? '已发起模板下载' : '已发起访问需求表下载',
      );
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : 'Excel 导出未完成，请重试。',
      );
    } finally {
      if (alive.current) setBusy(undefined);
    }
  };
  const importFile = async (file: File) => {
    if (busy) return;
    setBusy('import');
    try {
      if (file.size > TRAFFIC_LIMITS.fileBytes)
        throw new Error('文件不能超过 5 MB，请拆分后导入。');
      const { importTrafficWorkbook } = await import(
        '@/services/motor/firemon/traffic-workbook'
      );
      const result = await importTrafficWorkbook(
        await file.arrayBuffer(),
        file.name,
      );
      if (!alive.current) return;
      setPreview(result);
      setImportMode('append');
    } catch (error) {
      if (alive.current)
        message.error(
          error instanceof Error
            ? error.message
            : '文件读取失败，当前草稿已保留。',
        );
    } finally {
      if (alive.current) setBusy(undefined);
    }
  };

  return (
    <div className="fw-traffic-workbench">
      {restored && (
        <Alert
          type="success"
          showIcon
          closable={{ onClose: () => setRestored(false) }}
          title={
            sourceOrderId
              ? '已恢复本工单的流量需求'
              : '已恢复设计输入并重新查询'
          }
          description={
            sourceOrderId
              ? '请调整这一条需求并重新查询；候选选择与修改接受均需重新确认。'
              : '候选选择与修改接受已清空，请核对后重新选择。'
          }
        />
      )}
      <Card variant="borderless" className="fw-traffic-input-card">
        <div
          className={`fw-traffic-input-heading ${editorExpanded ? '' : 'is-collapsed'}`}
        >
          <div className="fw-traffic-input-title">
            <Typography.Title level={5}>
              {editorExpanded ? '访问需求' : `已查询 ${rows.length} 条需求`}
            </Typography.Title>
            {editorExpanded && (
              <Tooltip
                title="地址支持 IPv4 / CIDR、逗号或换行多值。同一行的源、目的与服务按集合组合；需要一一对应时分行填写。"
                trigger={['hover', 'focus']}
              >
                <Button
                  type="text"
                  size="small"
                  icon={<QuestionCircleOutlined aria-hidden />}
                  aria-label="查看输入说明"
                />
              </Tooltip>
            )}
          </div>
          <Space size={4} wrap>
            {!editorExpanded && (
              <Button
                icon={<EditOutlined aria-hidden />}
                disabled={creating}
                onClick={() => setEditorExpanded(true)}
              >
                编辑需求
              </Button>
            )}
            {editorExpanded && analysis && (
              <Button
                type="text"
                disabled={creating}
                onClick={() => setEditorExpanded(false)}
              >
                收起输入
              </Button>
            )}
            <Tooltip title="下载 Excel 模板" trigger={['hover', 'focus']}>
              <Button
                type="text"
                icon={<FileExcelOutlined aria-hidden />}
                aria-label="下载 Excel 模板"
                loading={busy === 'template'}
                disabled={Boolean(busy) || creating}
                onClick={() => void workbookAction('template')}
              />
            </Tooltip>
            <Button
              icon={<UploadOutlined aria-hidden />}
              loading={busy === 'import'}
              disabled={Boolean(busy) || creating}
              onClick={() => fileInput.current?.click()}
            >
              导入 Excel
            </Button>
            <Tooltip title="导出全部已录入需求，用于批量编辑后重新导入">
              <Button
                icon={<DownloadOutlined aria-hidden />}
                loading={busy === 'export'}
                disabled={
                  Boolean(busy) || creating || meaningfulRows.length === 0
                }
                onClick={() => void workbookAction('export')}
              >
                导出 Excel
              </Button>
            </Tooltip>
          </Space>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".xlsx"
          aria-label="导入流量 Excel 文件"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void importFile(file);
          }}
        />
        {editorExpanded && (
          <>
            <TrafficDraftTable
              rows={rows}
              validation={validation}
              disabled={creating}
              actions={
                <Space size={8}>
                  <Tooltip title="清空全部需求" trigger={['hover', 'focus']}>
                    <Button
                      type="text"
                      icon={<ClearOutlined aria-hidden />}
                      aria-label="清空全部需求"
                      disabled={!dirty || creating}
                      onClick={clear}
                    />
                  </Tooltip>
                  <Button
                    type="primary"
                    icon={<SearchOutlined aria-hidden />}
                    disabled={!canQuery || creating}
                    loading={querying}
                    onClick={query}
                  >
                    查询策略
                  </Button>
                </Space>
              }
              onChange={(id, changes) =>
                changeRows(
                  rows.map((row) =>
                    row.id === id ? { ...row, ...changes, id: row.id } : row,
                  ),
                )
              }
              onAdd={() => {
                if (rows.length < TRAFFIC_LIMITS.rows)
                  changeRows([...rows, createTrafficDraftRow()]);
              }}
              onDelete={(id) => {
                if (rows.length === 1) {
                  if (!isEmptyRow(rows[0])) clear();
                  return;
                }
                const removed = rows.find((row) => row.id === id);
                const position = rows.findIndex((row) => row.id === id);
                const next = rows.filter((row) => row.id !== id);
                changeRows(next);
                const revision = draftRevision.current;
                message.open({
                  key: 'traffic-row-deleted',
                  duration: 5,
                  content: (
                    <Space>
                      已删除第 {position + 1} 行
                      <Button
                        type="link"
                        size="small"
                        onClick={() => {
                          if (draftRevision.current !== revision) {
                            message.info('草稿已更新，不能撤销此前的删除。');
                            return;
                          }
                          if (removed) {
                            const restoredRows = [...next];
                            restoredRows.splice(position, 0, removed);
                            changeRows(restoredRows);
                          }
                          message.destroy('traffic-row-deleted');
                        }}
                      >
                        撤销
                      </Button>
                    </Space>
                  ),
                });
              }}
            />
            {invalidCount > 0 && (
              <Alert
                className="fw-traffic-validation"
                type="error"
                showIcon
                title={`${invalidCount} 行输入需要修正`}
                description={[...validation.values()]
                  .flatMap((item) =>
                    item.errors
                      .filter((issue) => issue.field === 'row')
                      .map((issue) => issue.message),
                  )
                  .join(' ')}
              />
            )}
            {stale && (
              <div className="fw-traffic-stale-note" role="status">
                输入已变更，请重新查询
              </div>
            )}
          </>
        )}
      </Card>
      {canQuery && analysis && (
        <TrafficBatchResults
          analysis={analysis}
          selectedRowIds={selectedRowIds}
          acceptedModificationIds={acceptedModificationIds}
          onSelect={setSelectedRowIds}
          onAccept={accept}
          onCreateDesign={() => void createDesign()}
          canDesign={canDesign}
          creating={creating}
        />
      )}
      <TrafficImportPreview
        preview={preview}
        mode={importMode}
        existingCount={meaningfulRows.length}
        onModeChange={setImportMode}
        onCancel={() => setPreview(undefined)}
        onConfirm={() => {
          if (!preview?.canImport) return;
          try {
            const next = mergeTrafficDraftRows(
              meaningfulRows,
              preview.rows,
              importMode,
            );
            changeRows(next);
            setAttempted(false);
            setPreview(undefined);
            message.success(
              `已导入 ${preview.rows.length} 行，请查询并核对结果。`,
            );
          } catch (error) {
            message.error(
              error instanceof Error
                ? error.message
                : '导入未完成，现有草稿已保留。',
            );
          }
        }}
      />
    </div>
  );
}
