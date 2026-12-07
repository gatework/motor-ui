import { type ChangeSubmitInput, defaultChangeTitle } from '../change-workflow';
import {
  TrafficBatchError,
  trafficDigest,
  validateTrafficRow,
} from '../traffic-batch-input';
import {
  TRAFFIC_LIMITS,
  type TrafficBatchAnalysis,
  type TrafficCombinationEvidence,
  type TrafficCoverageSlice,
  type TrafficDesignSelection,
  type TrafficDraftRow,
  type TrafficFieldDiff,
  type TrafficPolicyMatch,
  type TrafficProposal,
  type TrafficRowAnalysis,
  type TrafficScope,
} from '../traffic-batch-types';
import { api } from './api';
import { activeScope, ledgerRules, records } from './catalogue';
import type {
  Analysis,
  Draft,
  DraftDevice,
  Outcome,
  ResultRow,
  SavedRequest,
} from './policy-wire';

export {
  createTrafficDraftRow,
  mergeTrafficDraftRows,
  trafficRowToTsv,
  trafficServiceInput,
  validateTrafficRow,
} from '../traffic-batch-input';
export type {
  TrafficBatchAnalysis,
  TrafficDesignSelection,
  TrafficDraftRow,
  TrafficScope,
  TrafficValidation,
} from '../traffic-batch-types';
export { TRAFFIC_LIMITS };

async function stableKey(value: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
  );
  bytes[6] = (bytes[6] & 15) | 128;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes.slice(0, 16), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}
async function settled<
  T extends { status: string; errorCode?: string; stale?: boolean },
>(path: string, signal?: AbortSignal): Promise<T> {
  const until = Date.now() + 240000;
  while (Date.now() < until) {
    signal?.throwIfAborted();
    const result = await api<T>(path, { signal });
    if (result.stale) throw new Error('快照或区域依据已变更，请重新查询。');
    if (result.status === 'succeeded') return result;
    if (!['queued', 'running'].includes(result.status))
      throw new Error(result.errorCode || '后台任务未成功');
    await new Promise((resolve) => setTimeout(resolve, 450));
  }
  throw new Error('后台任务仍在运行，请稍后重试。');
}
function slices(
  values: string[],
  ids: number[],
  reason: string,
): TrafficCoverageSlice[] {
  return (values ?? []).map((v) => {
    const parts = /^(.*?) -> (\S+) (.+)$/u.exec(v);
    return {
      source: parts?.[1] ?? '—',
      destination: parts?.[2] ?? '—',
      service: parts?.[3] ?? v,
      ruleIds: ids,
      reason,
    };
  });
}
function matches(outcomes: Outcome[], evidence: string) {
  const result = new Map<number, TrafficPolicyMatch>();
  for (const o of outcomes)
    for (const r of o.rules ?? []) {
      const raw = [...records.values()].find(
        (n) =>
          n.kind === 'rule' &&
          n.nativeId === r.id &&
          n.snapshotId === o.snapshotId,
      );
      if (!raw) continue;
      const l = ledgerRules.find((x) => x.id === raw.id);
      if (!l) continue;
      result.set(raw.id, {
        evidenceSetId: evidence,
        ruleId: raw.id,
        ruleName: raw.name,
        position: l.position,
        action: l.action,
        status: l.status,
        kind: r.disabled
          ? 'disabled'
          : o.conditional
            ? 'uncertain'
            : l.action === 'allow'
              ? 'covered'
              : 'deny',
        sources: l.fields.source.map((v) => v.value),
        destinations: l.fields.destination.map((v) => v.value),
        services: l.fields.service.map((v) => v.value),
        notes: [o.fromZone + ' → ' + o.toZone, o.path].filter(Boolean),
      });
    }
  return [...result.values()];
}
function proposalsForRow(
  row: TrafficDraftRow,
  r: ResultRow,
  analysis: Analysis,
  draft: Draft | undefined,
  device: DraftDevice | undefined,
  outcomes: Outcome[],
  evidence: string,
): TrafficProposal[] {
  if (
    !device?.plan?.verified ||
    !draft?.result?.verified ||
    !device.plan.proof.targetSatisfied ||
    !device.plan.proof.outsidePreserved ||
    !device.plan.proof.natUnchanged
  )
    return [];
  const plan = device.plan;
  return device.changes
    .filter((c) => ['create_rule', 'append_members'].includes(c.kind))
    .map((c, index) => {
      const kind = c.kind === 'append_members' ? 'modify' : 'add',
        existing = [...records.values()].find(
          (o) =>
            o.kind === 'rule' &&
            o.snapshotId === device.snapshotId &&
            o.nativeId === c.rule,
        ),
        old = ledgerRules.find((l) => l.id === existing?.id);
      const diff: TrafficFieldDiff[] = (
        ['source', 'destination', 'service'] as const
      )
        .map((field, i) => {
          const added = [c.sources, c.destinations, c.services][i] ?? [];
          const before =
            kind === 'modify' ? (old?.definitions[field] ?? []) : [];
          return {
            field,
            before,
            after: [...new Set([...before, ...added])],
            retained: before,
            added,
            removed: [],
          };
        })
        .filter((d) => d.added.length);
      return {
        id: `draft-${draft.id}-${draft.version}-${index}`,
        evidenceSetId: evidence,
        rowId: row.id,
        kind,
        ruleId: existing?.id,
        ruleName: c.rule,
        sources: r.sources,
        destinations: r.destinations,
        services: r.services,
        uncoveredCombinations: outcomes.flatMap((o) =>
          slices(
            [...(o.denied ?? []), ...(o.unmatched ?? [])],
            [],
            '需变更的流量',
          ),
        ),
        conditions: {
          evidenceSource: evidence,
          sourceZone: [...new Set(outcomes.map((o) => o.fromZone))].join(', '),
          destinationZone: [...new Set(outcomes.map((o) => o.toZone))].join(
            ', ',
          ),
          application: '按设备规则证明',
          nat: outcomes.some((o) => o.nat)
            ? '存在地址转换，详见路径证据'
            : '未记录转换',
          routing: [...new Set(outcomes.map((o) => o.path))].join(', '),
        },
        diff,
        reason:
          kind === 'add'
            ? '在基准快照上验证新增规则。'
            : '将新增成员并入指定规则，保留范围外行为。',
        requiresAcceptance: kind === 'modify',
        configurationOnly: true,
        motor: {
          analysisId: analysis.id,
          draftId: draft.id,
          version: draft.version,
          instanceId: device.instanceId,
          snapshotId: device.snapshotId,
          commands: plan.commands,
          baseline: plan.proof.baseDigest,
          expected: plan.proof.resultDigest,
        },
      };
    });
}
function wireRow(row: TrafficDraftRow) {
  const values = validateTrafficRow(row).normalized;
  if (!values) throw new Error('需求行包含无效的流量范围。');
  return {
    key: row.id,
    source: values.sources.join(','),
    destination: values.destinations.join(','),
    service: row.protocol === 'ip' ? 'any' : values.services.join(','),
    notes: row.remark ?? '',
  };
}
export async function analyzeTrafficBatch(
  rows: readonly TrafficDraftRow[],
  scope: TrafficScope,
  canDesign: boolean,
  signal?: AbortSignal,
): Promise<TrafficBatchAnalysis> {
  const inst = activeScope.device?.instance;
  if (
    !inst ||
    inst.id !== scope.instanceId ||
    !scope.snapshotId ||
    activeScope.snapshotId !== scope.snapshotId
  )
    throw new Error('请先选择有配置快照的防火墙。');
  const validations = rows.map(validateTrafficRow);
  if (
    !rows.length ||
    rows.length > TRAFFIC_LIMITS.rows ||
    new Set(rows.map((r) => r.id)).size !== rows.length ||
    validations.some((v) => !v.valid)
  )
    throw new Error('请修正无效的需求行。');
  if (
    validations.reduce((n, v) => n + (v.normalized?.combinationCount ?? 0), 0) >
    TRAFFIC_LIMITS.combinationsPerBatch
  )
    throw new Error('流量组合超过批次上限，请拆分查询。');
  const input = rows.map(wireRow);
  const title = defaultChangeTitle({
    source: input[0].source,
    destination: input[0].destination,
    service: input[0].service,
  }).slice(0, 198);
  const saved = await api<SavedRequest>('/requests', {
    method: 'POST',
    body: { domainId: inst.domainId, title, rows: input },
    signal,
  });
  const job = await api<Analysis>(`/requests/${saved.id}/analyses`, {
    method: 'POST',
    body: { version: saved.version, requestKey: crypto.randomUUID() },
    signal,
  });
  const analysis = await settled<Analysis>('/analyses/' + job.id, signal);
  if (analysis.basis?.snapshots[inst.id] !== scope.snapshotId)
    throw new Error(
      '所选快照与 Motor 当前分析依据不同，请打开当前快照后重试。',
    );
  const evidence = 'motor:' + analysis.id + ':' + scope.snapshotId,
    results: TrafficRowAnalysis[] = [];
  for (const [index, row] of rows.entries()) {
    const r = analysis.result?.rows.find((x) => x.key === row.id);
    if (!r) throw new Error('后台分析缺少需求行。');
    const view = (r.outcomes ?? []).filter(
        (o) => o.instanceId === inst.id && o.snapshotId === scope.snapshotId,
      ),
      hits = matches(view, evidence);
    const reasons = (r.issues ?? []).map((i) => i.message || i.code),
      complete =
        !!view.length &&
        view.every(
          (o) =>
            o.inScope &&
            !o.conditional &&
            !o.unknown?.length &&
            o.verdict !== 'unknown',
        );
    let draft: Draft | undefined;
    if (canDesign && complete && ['denied', 'partial'].includes(r.verdict)) {
      const queued = await api<Draft>('/drafts', {
        method: 'POST',
        body: {
          requestKey: await stableKey('preview:' + analysis.id + ':' + row.id),
          title,
          analysisId: analysis.id,
          rowKeys: [row.id],
        },
        signal,
      });
      try {
        draft = await settled<Draft>('/drafts/' + queued.id, signal);
      } catch (error) {
        if (signal?.aborted) throw error;
        reasons.push(error instanceof Error ? error.message : '方案无法验证');
      }
    }
    const suggestions = proposalsForRow(
      row,
      r,
      analysis,
      draft,
      draft?.result?.devices.find(
        (d) => d.instanceId === inst.id && d.snapshotId === scope.snapshotId,
      ),
      view,
      evidence,
    );
    const status: TrafficRowAnalysis['status'] =
      r.verdict === 'allowed' &&
      complete &&
      view.every((o) => o.verdict === 'allowed')
        ? 'existing'
        : suggestions.length
          ? suggestions.some((p) => p.kind === 'modify')
            ? 'modify'
            : 'add'
          : 'review';
    if (!view.length) reasons.push('没有定位到此防火墙的路径。');
    if (!suggestions.length && status === 'review')
      reasons.push(
        ...(draft?.result?.issues ?? []).map((i) => i.message || i.code),
      );
    if (!reasons.length && status === 'review')
      reasons.push('当前证据尚不足以生成可提交的变更。');
    const combos: TrafficCombinationEvidence[] = view.flatMap((outcome, i) => {
      const pathSpaces = slices(outcome.traffic, [], outcome.path);
      // One outcome can contain several first-match decisions. Motor lists the rules
      // for the whole path, so retain an empty ruleIds array on individual slices.
      return [
        {
          id: row.id + '-' + i,
          source:
            [...new Set(pathSpaces.map((s) => s.source))].join(', ') || '—',
          destination:
            [...new Set(pathSpaces.map((s) => s.destination))].join(', ') ||
            '—',
          service:
            [...new Set(pathSpaces.map((s) => s.service))].join(', ') || '—',
          status:
            outcome.verdict === 'allowed'
              ? 'covered'
              : outcome.verdict === 'partial'
                ? 'partial'
                : outcome.verdict === 'denied'
                  ? 'uncovered'
                  : 'review',
          covered: slices(outcome.allowed, [], '配置放行'),
          uncovered: [
            ...slices(outcome.denied, [], '策略拒绝'),
            ...slices(outcome.unmatched, [], '未匹配显式策略'),
          ],
          review: slices(outcome.unknown, [], '条件或路径未确定'),
        },
      ];
    });
    const coverage = {
      total: combos.length,
      covered: 0,
      partial: 0,
      uncovered: 0,
      review: 0,
    };
    for (const c of combos) coverage[c.status]++;
    results.push({
      rowId: row.id,
      input: { ...row },
      status,
      validation: validations[index],
      normalized: validations[index].normalized,
      matches: hits,
      proposals: suggestions,
      combinations: combos,
      coverage,
      reasons,
      reachability: 'not-evaluated',
      fingerprint: trafficDigest([evidence, row, suggestions]),
    });
  }
  const summary = {
    total: rows.length,
    valid: rows.length,
    invalid: 0,
    existing: 0,
    add: 0,
    modify: 0,
    review: 0,
    combinations: validations.reduce(
      (n, v) => n + (v.normalized?.combinationCount ?? 0),
      0,
    ),
    proposalCount: 0,
  };
  for (const r of results) {
    summary[r.status]++;
    summary.proposalCount += r.proposals.length;
  }
  return {
    evidenceSetId: evidence,
    scope: { ...scope },
    supported: true,
    analysisKind: 'device-configuration-coverage',
    rows: results,
    limitations: [
      '依据 Motor 保存的快照、路由与规则分析。运行时连通性需单独验证。',
    ],
    summary,
    fingerprint: trafficDigest([
      analysis.id,
      scope,
      results.map((r) => r.fingerprint),
    ]),
  };
}

export function createTrafficDesignSelection(
  rows: readonly TrafficDraftRow[],
  scope: TrafficScope,
  ids: readonly string[],
  accepted: readonly string[],
  analysis: TrafficBatchAnalysis,
): TrafficDesignSelection {
  if (
    analysis.scope.instanceId !== scope.instanceId ||
    analysis.scope.snapshotId !== scope.snapshotId ||
    trafficDigest(rows) !== trafficDigest(analysis.rows.map((r) => r.input))
  )
    throw new Error('录入或依据已变化，请重新查询。');
  const selection = {
    version: 1 as const,
    scope,
    sourceDraft: [...rows],
    selectedRowIds: [...ids],
    selectedCandidates: analysis.rows
      .filter((r) => ids.includes(r.rowId))
      .flatMap((r) => r.proposals),
    acceptedModificationIds: [...accepted],
    analysisFingerprint: analysis.fingerprint,
  };
  return validateTrafficDesignSelection(selection);
}
export function validateTrafficDesignSelection(s: TrafficDesignSelection) {
  if (
    s?.version !== 1 ||
    !Array.isArray(s.sourceDraft) ||
    !Array.isArray(s.selectedRowIds) ||
    !s.selectedRowIds.length ||
    !Array.isArray(s.selectedCandidates) ||
    !Array.isArray(s.acceptedModificationIds) ||
    !s.scope?.snapshotId ||
    new Set(s.selectedCandidates.map((p) => p.id)).size !==
      s.selectedCandidates.length ||
    new Set(s.selectedRowIds).size !== s.selectedRowIds.length ||
    s.selectedRowIds.some(
      (id) =>
        !s.sourceDraft.some((r) => r.id === id) ||
        !s.selectedCandidates.some((p) => p.rowId === id),
    )
  )
    throw new TrafficBatchError(
      'invalid_selection',
      '请重新选择有已验证方案的需求行。',
    );
  const modifications = new Set(
    s.selectedCandidates.filter((p) => p.kind === 'modify').map((p) => p.id),
  );
  if (
    s.selectedCandidates.some(
      (p) =>
        !p.motor ||
        p.motor.instanceId !== s.scope.instanceId ||
        p.motor.snapshotId !== s.scope.snapshotId ||
        !s.selectedRowIds.includes(p.rowId),
    ) ||
    new Set(s.acceptedModificationIds).size !==
      s.acceptedModificationIds.length ||
    modifications.size !== s.acceptedModificationIds.length ||
    s.acceptedModificationIds.some((id) => !modifications.has(id))
  )
    throw new Error('必须逐项接受当前快照的修改建议。');
  return s;
}
export function previewLiveRow(input: ChangeSubmitInput) {
  const proposal = input.traffic?.selection.selectedCandidates.find(
    (p) => p.rowId === input.traffic?.rowId,
  );
  if (!proposal?.motor) throw new Error('缺少 Motor 已验证的设计。');
  return { commands: proposal.motor.commands };
}
export async function submitLiveRow(
  input: ChangeSubmitInput,
  actorId: number,
): Promise<number> {
  if (!input.traffic) throw new Error('请从当前快照重新查询后申请。');
  const { selection, rowId } = input.traffic;
  validateTrafficDesignSelection(selection);
  const proposals = selection.selectedCandidates.filter(
    (p) => p.rowId === rowId,
  );
  const motor = proposals[0]?.motor;
  if (
    !motor ||
    motor.instanceId !== input.instanceId ||
    motor.snapshotId !== input.snapshotId
  )
    throw new Error('工单作用域与设计不符。');
  const [fresh, analysis] = await Promise.all([
    api<Draft>('/drafts/' + motor.draftId),
    api<Analysis>('/analyses/' + motor.analysisId),
  ]);
  const raw = selection.sourceDraft.find((r) => r.id === rowId),
    saved = analysis.result?.rows.find((r) => r.key === rowId);
  if (
    !raw ||
    !saved ||
    analysis.stale ||
    analysis.status !== 'succeeded' ||
    analysis.basis?.snapshots[motor.instanceId] !== motor.snapshotId ||
    fresh.analysisId !== analysis.id ||
    fresh.rowKeys.length !== 1 ||
    fresh.rowKeys[0] !== rowId
  )
    throw new Error('原申请、设计或快照依据已变化。');
  const row = wireRow(raw);
  if (
    saved.source !== row.source ||
    saved.destination !== row.destination ||
    saved.service !== row.service ||
    (saved.notes || '') !== row.notes
  )
    throw new Error('当前草稿与已核对的访问需求不一致，请重新查询。');
  const device = fresh.result?.devices.find(
    (d) => d.instanceId === motor.instanceId,
  );
  if (
    fresh.stale ||
    fresh.status !== 'succeeded' ||
    fresh.version !== motor.version ||
    !fresh.result?.verified ||
    !device?.plan?.verified ||
    device.plan.proof.baseDigest !== motor.baseline ||
    device.plan.proof.resultDigest !== motor.expected ||
    JSON.stringify(device.plan.commands) !== JSON.stringify(motor.commands)
  )
    throw new Error('设计或基准快照已变更，请重新核对。');
  const reviewed = proposalsForRow(
    raw,
    saved,
    analysis,
    fresh,
    device,
    (saved.outcomes ?? []).filter(
      (o) =>
        o.instanceId === motor.instanceId && o.snapshotId === motor.snapshotId,
    ),
    'motor:' + analysis.id + ':' + motor.snapshotId,
  );
  if (trafficDigest(reviewed) !== trafficDigest(proposals))
    throw new Error('变更差异与后台保存的版本不同，请重新核对。');
  const response = await api<{ id: number }>(
    `/drafts/${fresh.id}/deployments`,
    {
      method: 'POST',
      body: {
        requestKey: await stableKey(actorId + ':' + input.requestKey),
        title: (input.title || defaultChangeTitle(input.intent)).slice(0, 200),
        version: fresh.version,
        instanceId: motor.instanceId,
        acceptModifications: proposals.some((p) => p.kind === 'modify'),
        sourceOrderId: input.sourceOrderId
          ? Number(input.sourceOrderId)
          : undefined,
        batchId: input.traffic.batchId,
        rowKey: rowId,
      },
    },
  );
  return response.id;
}
