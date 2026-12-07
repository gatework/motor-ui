import {
  normalizeTrafficServices,
  parseTrafficAddress,
  parseTrafficServices,
  rangesToAddresses,
  serviceText,
  TrafficBatchError,
  trafficDigest,
  validateTrafficRow,
} from '../../../src/services/motor/firemon/traffic-batch-input';
import {
  TRAFFIC_LIMITS,
  type TrafficAddressRange,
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
  type TrafficServiceRange,
} from '../../../src/services/motor/firemon/traffic-batch-types';

export {
  createTrafficDraftRow,
  mergeTrafficDraftRows,
  parseTrafficAddressSet,
  parseTrafficServices,
  TrafficBatchError,
  trafficRowToTsv,
  trafficServiceInput,
  validateTrafficRow,
} from '../../../src/services/motor/firemon/traffic-batch-input';
export * from '../../../src/services/motor/firemon/traffic-batch-types';

export const TRAFFIC_EVIDENCE_SET_ID = 'traffic-config-v3.2' as const;
export const TRAFFIC_ANALYSIS_LIMITATIONS = [
  '设计评审样例 traffic-config-v3.2 与旧策略台账独立；本结果不代表生产快照存在这些规则。',
  '仅比较声明范围内的单设备静态配置；不证明端到端连通、实际流量、返回路径或设备实时状态。',
  '应用 any、区域、无 NAT 与静态路径来自本评审样例的显式证据，不为缺失字段自动补值。',
  '真实接入需统一后端快照证据集，并重新验证应用、路由、NAT、身份和设备动作权限。',
] as const;

type Box = {
  s0: number;
  s1: number;
  d0: number;
  d1: number;
  p0: number;
  p1: number;
  protocol: 'tcp' | 'udp';
};
type FixturePolicy = {
  id: number;
  name: string;
  position: number;
  sources: TrafficAddressRange[];
  destinations: TrafficAddressRange[];
  services: TrafficServiceRange[];
  action: 'allow' | 'deny';
  status: 'enabled' | 'disabled';
  application: 'any' | 'unknown';
};
function address(text: string): TrafficAddressRange {
  const value = parseTrafficAddress(text);
  if (!value) throw new Error(`Invalid traffic fixture address: ${text}`);
  return value;
}
function fixturePolicy(
  id: number,
  source: string,
  destination: string,
  service: string,
  options: Partial<
    Pick<FixturePolicy, 'action' | 'status' | 'application'>
  > = {},
): FixturePolicy {
  return {
    id,
    name: `BATCH-${id}-REVIEW`,
    position: id - 7290,
    sources: [address(source)],
    destinations: [address(destination)],
    services: parseTrafficServices(service).values,
    action: 'allow',
    status: 'enabled',
    application: 'any',
    ...options,
  };
}
/** Explicit, isolated review evidence. These IDs must not link to the older ledger. */
const policies: readonly FixturePolicy[] = [
  fixturePolicy(7301, '10.64.20.10', '10.64.30.10', 'TCP/443'),
  fixturePolicy(7302, '10.64.20.12', '10.64.30.12', 'TCP/443', {
    status: 'disabled',
  }),
  fixturePolicy(7303, '10.64.20.13', '10.64.30.13', 'TCP/22', {
    action: 'deny',
  }),
  fixturePolicy(7304, '10.64.20.200', '10.64.30.200', 'TCP/443', {
    application: 'unknown',
  }),
  fixturePolicy(7305, '10.64.20.64/27', '10.64.30.64/27', 'TCP/8000-8004'),
  fixturePolicy(7306, '10.64.20.64/27', '10.64.30.64/27', 'TCP/8005-8010'),
  fixturePolicy(7307, '10.64.20.96/27', '10.64.30.96/27', 'TCP/443'),
  fixturePolicy(7310, '10.80.10.0/28', '10.90.20.0/28', 'TCP/22,TCP/443'),
];
const paths = [
  {
    source: address('10.64.20.0/24'),
    destination: address('10.64.30.0/24'),
    sourceZone: 'APP',
    destinationZone: 'DATABASE',
  },
  {
    source: address('10.80.10.0/24'),
    destination: address('10.90.20.0/24'),
    sourceZone: 'OPS',
    destinationZone: 'PROD',
  },
] as const;

export const TRAFFIC_FIXTURE_EXAMPLES: Array<{
  title: string;
  expected: TrafficRowAnalysis['status'];
  row: TrafficDraftRow;
}> = [
  {
    title: '已覆盖的 HTTPS 配置',
    expected: 'existing',
    row: {
      id: 'sample-existing',
      source: '10.64.20.10',
      destination: '10.64.30.10',
      protocol: 'tcp',
      ports: '443',
      remark: '核对已有配置，不表示端到端已放行',
    },
  },
  {
    title: '新增独立访问',
    expected: 'add',
    row: {
      id: 'sample-add',
      source: '10.64.20.30',
      destination: '10.64.30.30',
      protocol: 'tcp',
      ports: '8443',
      remark: '精确增加一条访问需求',
    },
  },
  {
    title: '同一源目扩展服务',
    expected: 'modify',
    row: {
      id: 'sample-modify',
      source: '10.64.20.10',
      destination: '10.64.30.10',
      protocol: 'tcp',
      ports: '443,8443',
      remark: '保留原 HTTPS，仅新增 8443，修改需单独接受',
    },
  },
  {
    title: '全部 IP 协议需核实',
    expected: 'review',
    row: {
      id: 'sample-review',
      source: '10.64.20.10',
      destination: '10.64.30.10',
      protocol: 'ip',
      ports: '',
      remark: 'IP 不代表 TCP 全端口，不自动生成 ANY 放行',
    },
  },
];

function scopeSupported(scope: TrafficScope): boolean {
  return (
    scope.instanceId === 101 &&
    scope.snapshotId === 7001 &&
    (scope.context === undefined || scope.context === 'vsys1')
  );
}
function conditionsFor(box: Box): TrafficProposal['conditions'] | undefined {
  const path = paths.find(
    (entry) =>
      entry.source.start <= box.s0 &&
      entry.source.end >= box.s1 &&
      entry.destination.start <= box.d0 &&
      entry.destination.end >= box.d1,
  );
  return path
    ? {
        evidenceSource: TRAFFIC_EVIDENCE_SET_ID,
        sourceZone: path.sourceZone,
        destinationZone: path.destinationZone,
        application: 'any',
        nat: 'no-translation-in-fixture',
        routing: 'declared-fixture-path',
      }
    : undefined;
}
function intersect(a: Box, b: Box): Box | undefined {
  if (a.protocol !== b.protocol) return undefined;
  const result = {
    protocol: a.protocol,
    s0: Math.max(a.s0, b.s0),
    s1: Math.min(a.s1, b.s1),
    d0: Math.max(a.d0, b.d0),
    d1: Math.min(a.d1, b.d1),
    p0: Math.max(a.p0, b.p0),
    p1: Math.min(a.p1, b.p1),
  };
  return result.s0 <= result.s1 &&
    result.d0 <= result.d1 &&
    result.p0 <= result.p1
    ? result
    : undefined;
}
/** Six disjoint slabs, preserving the full source × destination × service relation. */
function subtract(box: Box, cut: Box): Box[] {
  const overlap = intersect(box, cut);
  if (!overlap) return [box];
  const remaining: Box[] = [];
  if (box.s0 < overlap.s0) remaining.push({ ...box, s1: overlap.s0 - 1 });
  if (overlap.s1 < box.s1) remaining.push({ ...box, s0: overlap.s1 + 1 });
  const source = { ...box, s0: overlap.s0, s1: overlap.s1 };
  if (box.d0 < overlap.d0) remaining.push({ ...source, d1: overlap.d0 - 1 });
  if (overlap.d1 < box.d1) remaining.push({ ...source, d0: overlap.d1 + 1 });
  const pair = { ...source, d0: overlap.d0, d1: overlap.d1 };
  if (box.p0 < overlap.p0) remaining.push({ ...pair, p1: overlap.p0 - 1 });
  if (overlap.p1 < box.p1) remaining.push({ ...pair, p0: overlap.p1 + 1 });
  return remaining;
}
function boxesFor(policy: FixturePolicy): Box[] {
  return policy.sources.flatMap((source) =>
    policy.destinations.flatMap((destination) =>
      policy.services.flatMap((service): Box[] =>
        service.protocol === 'ip'
          ? []
          : [
              {
                s0: source.start,
                s1: source.end,
                d0: destination.start,
                d1: destination.end,
                p0: service.portStart,
                p1: service.portEnd,
                protocol: service.protocol,
              },
            ],
      ),
    ),
  );
}
function slices(
  box: Box,
  ruleIds: number[],
  reason: string,
): TrafficCoverageSlice[] {
  return rangesToAddresses([{ start: box.s0, end: box.s1 }]).flatMap((source) =>
    rangesToAddresses([{ start: box.d0, end: box.d1 }]).map((destination) => ({
      source: source.text,
      destination: destination.text,
      service: serviceText(box.protocol, box.p0, box.p1),
      ruleIds: [...ruleIds],
      reason,
    })),
  );
}
function policyMatch(
  policy: FixturePolicy,
  kind: TrafficPolicyMatch['kind'],
): TrafficPolicyMatch {
  return {
    evidenceSetId: TRAFFIC_EVIDENCE_SET_ID,
    ruleId: policy.id,
    ruleName: policy.name,
    position: policy.position,
    action: policy.action,
    status: policy.status,
    kind,
    sources: policy.sources.map((value) => value.text),
    destinations: policy.destinations.map((value) => value.text),
    services: policy.services.map((value) => value.text),
    notes: [
      '设计评审样例；在当前批量详情内核对，不链接旧策略台账。',
      policy.application === 'any'
        ? '样例明确 application any；仅作设备内静态配置覆盖比较。'
        : '应用条件未提供，不能判定配置覆盖。',
    ],
  };
}
function diff(
  field: TrafficFieldDiff['field'],
  before: string[],
  after: string[],
  added: string[] = after,
): TrafficFieldDiff {
  return { field, before, after, retained: [...before], added, removed: [] };
}
function makeProposal(
  rowId: string,
  kind: 'add' | 'modify',
  boxes: Box[],
  policy?: FixturePolicy,
): TrafficProposal {
  const first = boxes[0];
  const conditions = conditionsFor(first);
  if (!conditions)
    throw new TrafficBatchError(
      'evidence_missing',
      '缺少明确的区域、应用、NAT 或路由样例证据。',
    );
  const sources = policy
    ? policy.sources.map((value) => value.text)
    : rangesToAddresses([{ start: first.s0, end: first.s1 }]).map(
        (value) => value.text,
      );
  const destinations = policy
    ? policy.destinations.map((value) => value.text)
    : rangesToAddresses([{ start: first.d0, end: first.d1 }]).map(
        (value) => value.text,
      );
  const addedServices = normalizeTrafficServices(
    boxes.map((box) => ({
      text: serviceText(box.protocol, box.p0, box.p1),
      protocol: box.protocol,
      portStart: box.p0,
      portEnd: box.p1,
    })),
  );
  const services = normalizeTrafficServices([
    ...(policy?.services ?? []),
    ...addedServices,
  ]).map((value) => value.text);
  const beforeSources = policy?.sources.map((value) => value.text) ?? [];
  const beforeDestinations =
    policy?.destinations.map((value) => value.text) ?? [];
  const beforeServices = policy?.services.map((value) => value.text) ?? [];
  const identifier = trafficDigest({ rowId, kind, boxes, ruleId: policy?.id });
  return {
    evidenceSetId: TRAFFIC_EVIDENCE_SET_ID,
    id: `traffic-proposal-${identifier}`,
    rowId,
    kind,
    ruleId: policy?.id,
    ruleName:
      policy?.name ?? `BATCH-REQ-${identifier.slice(0, 10).toUpperCase()}`,
    sources,
    destinations,
    services,
    uncoveredCombinations: boxes.flatMap((box) =>
      slices(box, [], '精确未覆盖组合；只增加该范围'),
    ),
    conditions,
    diff: [
      diff('source', beforeSources, sources, policy ? [] : sources),
      diff(
        'destination',
        beforeDestinations,
        destinations,
        policy ? [] : destinations,
      ),
      diff(
        'service',
        beforeServices,
        services,
        addedServices.map((value) => value.text),
      ),
    ],
    reason:
      kind === 'modify'
        ? '源、目的集合与原规则完全相同，仅补足未覆盖服务；不删除原服务，需明确接受修改。'
        : '为精确未覆盖组合新建独立规则，不把不同源目关系合并成更大的笛卡尔积。',
    requiresAcceptance: kind === 'modify',
    insertBeforeRuleId: kind === 'add' ? 7399 : undefined,
    insertBeforeRuleName: kind === 'add' ? 'BATCH-DEFAULT-DENY' : undefined,
    configurationOnly: true,
  };
}

function analyzeRow(
  row: TrafficDraftRow,
  scope: TrafficScope,
): TrafficRowAnalysis {
  const validation = validateTrafficRow(row);
  const result: TrafficRowAnalysis = {
    rowId: row.id,
    input: { ...row },
    status: 'review',
    validation,
    normalized: validation.normalized,
    matches: [],
    proposals: [],
    combinations: [],
    coverage: {
      total: validation.normalized?.combinationCount ?? 0,
      covered: 0,
      partial: 0,
      uncovered: 0,
      review: 0,
    },
    reasons: [],
    reachability: 'not-evaluated',
    fingerprint: trafficDigest({
      row,
      scope,
      evidence: TRAFFIC_EVIDENCE_SET_ID,
    }),
  };
  if (!validation.valid || !validation.normalized) {
    result.reasons = validation.errors.map((issue) => issue.message);
    return result;
  }
  if (!scopeSupported(scope)) {
    result.reasons = [
      '当前实例、快照或上下文未被此评审证据集支持；未执行匹配，不回落到其他设备。',
    ];
    result.coverage.review = result.coverage.total;
    return result;
  }
  const normalized = validation.normalized;
  const unmatched: Box[] = [];
  const matches = new Map<number, TrafficPolicyMatch>();
  let evidenceCount = 0;
  for (const source of normalized.sourceRanges)
    for (const destination of normalized.destinationRanges)
      for (const service of normalized.serviceRanges) {
        const entry: TrafficCombinationEvidence = {
          id: `${row.id}:c${result.combinations.length + 1}`,
          source: source.text,
          destination: destination.text,
          service: service.text,
          status: 'review',
          covered: [],
          uncovered: [],
          review: [],
        };
        result.combinations.push(entry);
        if (service.protocol === 'ip') {
          entry.review.push({
            source: source.text,
            destination: destination.text,
            service: 'IP',
            ruleIds: [],
            reason:
              '全部 IP 协议需单独审核；不自动扩展为 ANY 放行或只检查 TCP/UDP。',
          });
          continue;
        }
        const original: Box = {
          s0: source.start,
          s1: source.end,
          d0: destination.start,
          d1: destination.end,
          p0: service.portStart,
          p1: service.portEnd,
          protocol: service.protocol,
        };
        if (!conditionsFor(original)) {
          entry.review.push(
            ...slices(
              original,
              [],
              '范围超出已声明的静态路径，或 NAT/区域/应用证据不完整；不能自动建议配置。',
            ),
          );
          continue;
        }
        let pending: Box[] = [original];
        const ordered = [
          ...policies.filter((policy) => policy.status === 'enabled'),
          ...policies.filter((policy) => policy.status === 'disabled'),
        ];
        for (const policy of ordered) {
          for (const target of boxesFor(policy)) {
            const next: Box[] = [];
            for (const box of pending) {
              const overlap = intersect(box, target);
              if (!overlap) {
                next.push(box);
                continue;
              }
              const kind =
                policy.status === 'disabled'
                  ? 'disabled'
                  : policy.application === 'unknown'
                    ? 'uncertain'
                    : policy.action === 'deny'
                      ? 'deny'
                      : 'covered';
              matches.set(policy.id, policyMatch(policy, kind));
              const reason =
                kind === 'covered'
                  ? '已被启用规则的明确静态条件覆盖；不等于端到端已放行。'
                  : kind === 'disabled'
                    ? '命中停用配置；需核实业务意图，不自动启用或绕过。'
                    : kind === 'deny'
                      ? '命中显式拒绝规则；需核实意图，不自动新增允许规则绕过。'
                      : '应用条件缺失；不能由源、目的、服务三字段推断放行。';
              (kind === 'covered' ? entry.covered : entry.review).push(
                ...slices(overlap, [policy.id], reason),
              );
              next.push(...subtract(box, overlap));
            }
            pending = next;
            if (
              pending.length + entry.covered.length + entry.review.length >
              TRAFFIC_LIMITS.evidenceSlicesPerRow
            )
              throw new TrafficBatchError(
                'evidence_limit',
                '组合证据过多，请拆分需求后重新分析。',
              );
          }
        }
        unmatched.push(...pending);
        entry.uncovered = pending.flatMap((box) =>
          slices(
            box,
            [7399],
            '已声明样例路径内未被允许规则覆盖；默认拒绝 7399 是新增候选的插入参照。',
          ),
        );
        entry.status = entry.review.length
          ? 'review'
          : entry.covered.length && entry.uncovered.length
            ? 'partial'
            : entry.uncovered.length
              ? 'uncovered'
              : 'covered';
        evidenceCount +=
          entry.covered.length + entry.uncovered.length + entry.review.length;
        if (evidenceCount > TRAFFIC_LIMITS.evidenceSlicesPerRow)
          throw new TrafficBatchError(
            'evidence_limit',
            '组合证据超过上限，请拆分需求；未生成截断方案。',
          );
      }
  result.matches = [...matches.values()];
  for (const combination of result.combinations)
    result.coverage[combination.status] += 1;
  if (result.coverage.review) {
    result.status = 'review';
    result.reasons = [
      ...new Set(
        result.combinations.flatMap((entry) =>
          entry.review.map((slice) => slice.reason),
        ),
      ),
    ];
    return result;
  }
  if (!unmatched.length) {
    result.status = 'existing';
    result.reasons = [
      '全部请求组合已在明确的设备内配置条件中找到覆盖证据；未验证端到端连通。',
    ];
    return result;
  }
  const modification = policies.find((policy) => {
    if (
      policy.action !== 'allow' ||
      policy.status !== 'enabled' ||
      policy.application !== 'any' ||
      policy.sources.length !== 1 ||
      policy.destinations.length !== 1
    )
      return false;
    if (
      JSON.stringify(normalized.sources) !==
        JSON.stringify(policy.sources.map((value) => value.text)) ||
      JSON.stringify(normalized.destinations) !==
        JSON.stringify(policy.destinations.map((value) => value.text))
    )
      return false;
    return unmatched.every(
      (box) =>
        box.s0 === policy.sources[0].start &&
        box.s1 === policy.sources[0].end &&
        box.d0 === policy.destinations[0].start &&
        box.d1 === policy.destinations[0].end,
    );
  });
  if (modification) {
    result.status = 'modify';
    result.proposals = [
      makeProposal(row.id, 'modify', unmatched, modification),
    ];
    if (!matches.has(modification.id))
      result.matches.push(policyMatch(modification, 'covered'));
  } else {
    result.status = 'add';
    result.proposals = unmatched.map((box) =>
      makeProposal(row.id, 'add', [box]),
    );
  }
  result.reasons = [
    result.proposals[0].reason,
    '确认候选后仍需独立工单审批；查询不会执行或修改设备。',
  ];
  return result;
}

export function analyzeTrafficBatch(
  rows: readonly TrafficDraftRow[],
  scope: TrafficScope,
): TrafficBatchAnalysis {
  if (rows.length > TRAFFIC_LIMITS.rows)
    throw new TrafficBatchError(
      'row_limit',
      `每批最多 ${TRAFFIC_LIMITS.rows} 行。`,
    );
  if (new Set(rows.map((row) => row.id)).size !== rows.length)
    throw new TrafficBatchError(
      'duplicate_row_id',
      '需求行标识重复；请保留每行独立稳定标识。',
    );
  const validationCount = rows.reduce(
    (sum, row) =>
      sum + (validateTrafficRow(row).normalized?.combinationCount ?? 0),
    0,
  );
  if (validationCount > TRAFFIC_LIMITS.combinationsPerBatch)
    throw new TrafficBatchError(
      'batch_combination_limit',
      `批次组合数 ${validationCount} 超过 ${TRAFFIC_LIMITS.combinationsPerBatch}，请拆分分析。`,
    );
  const analyzed = rows.map((row) => analyzeRow(row, scope));
  const summary: TrafficBatchAnalysis['summary'] = {
    total: rows.length,
    valid: 0,
    invalid: 0,
    existing: 0,
    add: 0,
    modify: 0,
    review: 0,
    combinations: 0,
    proposalCount: 0,
  };
  for (const row of analyzed) {
    summary[row.status] += 1;
    summary[row.validation.valid ? 'valid' : 'invalid'] += 1;
    summary.combinations += row.coverage.total;
    summary.proposalCount += row.proposals.length;
  }
  return {
    evidenceSetId: TRAFFIC_EVIDENCE_SET_ID,
    scope: { ...scope },
    supported: scopeSupported(scope),
    analysisKind: 'device-configuration-coverage',
    rows: analyzed,
    limitations: [...TRAFFIC_ANALYSIS_LIMITATIONS],
    summary,
    fingerprint: trafficDigest({
      scope,
      rows,
      evidenceSet: TRAFFIC_EVIDENCE_SET_ID,
      policies,
      paths,
    }),
  };
}

export function createTrafficDesignSelection(
  rows: readonly TrafficDraftRow[],
  scope: TrafficScope,
  selectedRowIds: readonly string[],
  acceptedModificationIds: readonly string[] = [],
): TrafficDesignSelection {
  const analysis = analyzeTrafficBatch(rows, scope);
  if (!analysis.supported)
    throw new TrafficBatchError(
      'unsupported_scope',
      '当前范围没有可提交的设计评审证据。',
    );
  if (
    !selectedRowIds.length ||
    new Set(selectedRowIds).size !== selectedRowIds.length
  )
    throw new TrafficBatchError(
      'invalid_selection',
      '请明确选择互不重复的需求行。',
    );
  const selected = selectedRowIds.map((id) => {
    const row = analysis.rows.find((value) => value.rowId === id);
    if (
      !row ||
      !['add', 'modify'].includes(row.status) ||
      !row.proposals.length
    )
      throw new TrafficBatchError(
        'unselectable_row',
        '只能提交有明确候选的新增或修改需求，已覆盖和待核实行不可提交。',
      );
    return row;
  });
  const candidates = selected.flatMap((row) => row.proposals);
  const modifications = candidates
    .filter((candidate) => candidate.requiresAcceptance)
    .map((candidate) => candidate.id);
  if (
    new Set(acceptedModificationIds).size !== acceptedModificationIds.length ||
    modifications.some((id) => !acceptedModificationIds.includes(id)) ||
    acceptedModificationIds.some((id) => !modifications.includes(id))
  )
    throw new TrafficBatchError(
      'modification_acceptance',
      '每项修改必须单独明确接受，且接受记录须属于当前选择。',
    );
  return {
    version: 1,
    scope: { ...scope },
    sourceDraft: rows.map((row) => ({ ...row })),
    selectedRowIds: [...selectedRowIds],
    selectedCandidates: structuredClone(candidates),
    acceptedModificationIds: [...acceptedModificationIds],
    analysisFingerprint: analysis.fingerprint,
  };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

/** Recompute all evidence synchronously; never trust serialized candidates or a digest alone. */
export function validateTrafficDesignSelection(
  selection: TrafficDesignSelection,
): TrafficDesignSelection {
  if (
    selection?.version !== 1 ||
    !Array.isArray(selection.sourceDraft) ||
    !Array.isArray(selection.selectedRowIds) ||
    !Array.isArray(selection.acceptedModificationIds) ||
    !Array.isArray(selection.selectedCandidates)
  )
    throw new TrafficBatchError(
      'invalid_selection',
      '设计交接数据格式不正确。',
    );
  const trusted = createTrafficDesignSelection(
    selection.sourceDraft,
    selection.scope,
    selection.selectedRowIds,
    selection.acceptedModificationIds,
  );
  if (
    selection.analysisFingerprint !== trusted.analysisFingerprint ||
    canonical(selection.selectedCandidates) !==
      canonical(trusted.selectedCandidates)
  )
    throw new TrafficBatchError(
      'stale_analysis',
      '草稿、证据或候选已变化，请重新分析并确认差异。',
    );
  return trusted;
}
