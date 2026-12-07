/**
 * 独立 fixture 契约范例：分析一个固定快照中的已知引用图。
 * 生产应由后端聚合，页面不能以逐对象请求/N+1补全全图。
 * id 须是 Motor 的稳定对象标识或包含 catalog 全部命名空间维度的规范键；
 * 名字相同不能表示身份相同。snapshotId 与 id 一起确定证据身份。
 */
export interface GraphNode {
  id: string;
  kind: string;
  snapshotId: number;
}

export interface GraphEdge {
  from: string;
  to: string;
  role: string;
  resolved: boolean;
  snapshotId: number;
}

export type ReferenceReason =
  | 'incomplete-scope'
  | 'unknown-scope'
  | 'cross-snapshot-node'
  | 'cross-snapshot-edge'
  | 'duplicate-identity'
  | 'unresolved-reference'
  | 'dangling-reference'
  | 'unexpected-group-role'
  | 'cycle'
  | 'visit-limit'
  | 'path-limit';

export interface PolicyReferencePath {
  policyId: string;
  /** 策略字段，例如 source/destination。 */
  role: string;
  /** 从策略到目标对象途中经过的组，外层组在前。 */
  via: string[];
}

export interface ReferenceInput {
  snapshotId: number;
  objectId: string;
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  scopeCoverage: 'complete' | 'partial' | 'unknown';
  /** 最多展开的遍历状态；同一组经不同路径到达会分别计入。 */
  maxVisited?: number;
  /** 最多保留的策略引用路径；超出后保守标记 partial。 */
  maxPaths?: number;
}

export type ReferenceAnalysis =
  | {
      status: 'not-found';
      snapshotId: number;
      objectId: string;
      reasons: ReferenceReason[];
    }
  | {
      status: 'ready';
      snapshotId: number;
      objectId: string;
      completeness: 'complete' | 'partial';
      reasons: ReferenceReason[];
      policyCount: number;
      policyIds: string[];
      directPolicyIds: string[];
      indirectPolicyIds: string[];
      parentGroupIds: string[];
      otherUses: { id: string; kind: string }[];
      paths: PolicyReferencePath[];
      visitedCount: number;
    };

const groupKinds = new Set(['address-group', 'service-group']);
const sorted = (values: Iterable<string>) => [...values].sort();

function positiveBudget(value: number | undefined, fallback: number): number {
  const budget = value ?? fallback;
  if (!Number.isSafeInteger(budget) || budget <= 0) {
    throw new RangeError(
      'Reference traversal budget must be a positive safe integer',
    );
  }
  return budget;
}

/**
 * 唯一安全策略计数是 direct ∪ indirect，二者允许交叠。
 * group单列parentGroupIds；NAT/接口/路由等非策略用途不进入policyCount。
 * complete只表示调用方声明的、已解析且支持的固定快照图完整；
 * 不能据此证明所有厂商语法已支持，或对象可安全删除。
 */
export function analyzeObjectReferences(
  input: ReferenceInput,
): ReferenceAnalysis {
  const maxVisited = positiveBudget(input.maxVisited, 1000);
  const maxPaths = positiveBudget(input.maxPaths, 200);
  const reasons = new Set<ReferenceReason>();
  if (input.scopeCoverage === 'partial') reasons.add('incomplete-scope');
  if (input.scopeCoverage === 'unknown') reasons.add('unknown-scope');

  const nodes = new Map<string, GraphNode>();
  for (const node of input.nodes) {
    if (node.snapshotId !== input.snapshotId) {
      reasons.add('cross-snapshot-node');
      continue;
    }
    if (nodes.has(node.id)) {
      reasons.add('duplicate-identity');
      continue;
    }
    nodes.set(node.id, node);
  }

  // 不存在于当前已提供证据的目标不返回policyCount=0。
  if (!nodes.has(input.objectId)) {
    return {
      status: 'not-found',
      snapshotId: input.snapshotId,
      objectId: input.objectId,
      reasons: [...reasons],
    };
  }

  const incoming = new Map<string, GraphEdge[]>();
  const edgeKeys = new Set<string>();
  for (const edge of input.edges) {
    if (edge.snapshotId !== input.snapshotId) {
      reasons.add('cross-snapshot-edge');
      continue;
    }
    if (!edge.resolved) {
      reasons.add('unresolved-reference');
      continue;
    }
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) {
      reasons.add('dangling-reference');
      continue;
    }
    const key = JSON.stringify([edge.from, edge.to, edge.role]);
    if (edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    const list = incoming.get(edge.to) ?? [];
    list.push(edge);
    incoming.set(edge.to, list);
  }
  for (const edges of incoming.values()) {
    edges.sort(
      (a, b) => a.from.localeCompare(b.from) || a.role.localeCompare(b.role),
    );
  }

  const direct = new Set<string>();
  const indirect = new Set<string>();
  const groups = new Set<string>();
  const others = new Map<string, string>();
  const paths: PolicyReferencePath[] = [];
  const pathKeys = new Set<string>();
  const queue: { id: string; reversePath: string[] }[] = [
    { id: input.objectId, reversePath: [input.objectId] },
  ];
  let cursor = 0;
  let stopped = false;
  while (cursor < queue.length && !stopped) {
    if (cursor >= maxVisited) {
      reasons.add('visit-limit');
      break;
    }
    const state = queue[cursor++];
    for (const edge of incoming.get(state.id) ?? []) {
      const source = nodes.get(edge.from);
      if (!source) continue; // 已校验端点，保留类型窄化。
      if (groupKinds.has(source.kind)) {
        if (source.id !== input.objectId) groups.add(source.id);
        if (edge.role !== 'member') {
          reasons.add('unexpected-group-role');
          continue;
        }
        if (state.reversePath.includes(source.id)) {
          reasons.add('cycle');
          continue;
        }
        // 队列本身也受预算约束，避免宽图先积压大量路径状态。
        if (queue.length >= maxVisited) {
          reasons.add('visit-limit');
          continue;
        }
        queue.push({
          id: source.id,
          reversePath: [...state.reversePath, source.id],
        });
        continue;
      }
      if (source.kind !== 'security-rule') {
        others.set(source.id, source.kind);
        continue;
      }
      const path: PolicyReferencePath = {
        policyId: source.id,
        role: edge.role,
        via: state.reversePath.slice(1).reverse(),
      };
      const pathKey = JSON.stringify(path);
      if (pathKeys.has(pathKey)) continue;
      if (paths.length >= maxPaths) {
        reasons.add('path-limit');
        stopped = true;
        break;
      }
      pathKeys.add(pathKey);
      paths.push(path);
      (path.via.length === 0 ? direct : indirect).add(source.id);
    }
  }
  const policyIds = sorted(new Set([...direct, ...indirect]));
  return {
    status: 'ready',
    snapshotId: input.snapshotId,
    objectId: input.objectId,
    completeness: reasons.size === 0 ? 'complete' : 'partial',
    reasons: [...reasons].sort(),
    policyCount: policyIds.length,
    policyIds,
    directPolicyIds: sorted(direct),
    indirectPolicyIds: sorted(indirect),
    parentGroupIds: sorted(groups),
    otherUses: [...others]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, kind]) => ({ id, kind })),
    paths,
    visitedCount: cursor,
  };
}

/** 空IDs在FireMon引擎意味着默认全部safe；UI/适配层必须先拒绝未选择。 */
export function validateCleanupSelection(
  ids: readonly string[],
):
  | { ok: true; ids: string[] }
  | { ok: false; reason: 'empty-selection' | 'invalid-id' } {
  if (ids.length === 0) return { ok: false, reason: 'empty-selection' };
  if (ids.some((id) => id.trim() === '' || id !== id.trim())) {
    return { ok: false, reason: 'invalid-id' };
  }
  return { ok: true, ids: [...new Set(ids)] };
}
