import { describe, expect, it } from 'vitest';
import {
  analyzeObjectReferences,
  type GraphEdge,
  type GraphNode,
  type ReferenceAnalysis,
  validateCleanupSelection,
} from '../src/services/motor/firemon/reference-graph';

const snapshotId = 41;
const node = (
  id: string,
  kind = 'address',
  snapshot = snapshotId,
): GraphNode => ({ id, kind, snapshotId: snapshot });
const edge = (
  from: string,
  to: string,
  role = 'destination',
  overrides: Partial<GraphEdge> = {},
): GraphEdge => ({
  from,
  to,
  role,
  resolved: true,
  snapshotId,
  ...overrides,
});
const ready = (result: ReferenceAnalysis) => {
  expect(result.status).toBe('ready');
  if (result.status !== 'ready') throw new Error('Expected ready result');
  return result;
};
const analyze = (nodes: GraphNode[], edges: GraphEdge[], extra = {}) =>
  analyzeObjectReferences({
    snapshotId,
    objectId: 'target',
    nodes,
    edges,
    scopeCoverage: 'complete',
    ...extra,
  });

describe('fixed-snapshot object reference contract', () => {
  it('counts one unique policy across duplicate edges and different fields', () => {
    const result = ready(
      analyze(
        [node('target'), node('policy-a', 'security-rule')],
        [
          edge('policy-a', 'target', 'source'),
          edge('policy-a', 'target', 'destination'),
          edge('policy-a', 'target', 'source'),
        ],
      ),
    );
    expect(result.policyCount).toBe(1);
    expect(result.directPolicyIds).toEqual(['policy-a']);
    expect(result.paths).toHaveLength(2);
    expect(result.completeness).toBe('complete');
  });

  it('uses union for a policy with both direct and nested references', () => {
    const result = ready(
      analyze(
        [
          node('target'),
          node('inner', 'address-group'),
          node('outer', 'address-group'),
          node('policy-a', 'security-rule'),
        ],
        [
          edge('inner', 'target', 'member'),
          edge('outer', 'inner', 'member'),
          edge('policy-a', 'outer'),
          edge('policy-a', 'target'),
        ],
      ),
    );
    expect(result.policyCount).toBe(1);
    expect(result.directPolicyIds).toEqual(['policy-a']);
    expect(result.indirectPolicyIds).toEqual(['policy-a']);
    expect(result.paths).toContainEqual({
      policyId: 'policy-a',
      role: 'destination',
      via: ['outer', 'inner'],
    });
  });

  it('keeps groups and non-policy uses outside policy counts', () => {
    const result = ready(
      analyze(
        [
          node('target'),
          node('group', 'address-group'),
          node('nat', 'dynamic-nat'),
          node('route', 'route'),
        ],
        [
          edge('group', 'target', 'member'),
          edge('nat', 'group'),
          edge('route', 'target'),
        ],
      ),
    );
    expect(result.policyCount).toBe(0);
    expect(result.parentGroupIds).toEqual(['group']);
    expect(result.otherUses).toEqual([
      { id: 'nat', kind: 'dynamic-nat' },
      { id: 'route', kind: 'route' },
    ]);
  });

  it('returns not-found rather than a fabricated zero for a missing target', () => {
    const result = analyze([node('other')], []);
    expect(result.status).toBe('not-found');
    expect(result).not.toHaveProperty('policyCount');
  });

  it('returns a complete known zero only for an existing object in a complete supplied scope', () => {
    const result = ready(analyze([node('target')], []));
    expect(result.policyCount).toBe(0);
    expect(result.completeness).toBe('complete');
    expect(result.reasons).toEqual([]);
  });

  it('does not turn incomplete or unknown scope into a complete zero', () => {
    for (const scopeCoverage of ['partial', 'unknown'] as const) {
      const result = ready(analyze([node('target')], [], { scopeCoverage }));
      expect(result.completeness).toBe('partial');
      expect(result.reasons).toContain(
        scopeCoverage === 'partial' ? 'incomplete-scope' : 'unknown-scope',
      );
    }
  });

  it('excludes cross-snapshot evidence and identifies the coverage problem', () => {
    const result = ready(
      analyze(
        [
          node('target'),
          node('policy-a', 'security-rule'),
          node('foreign', 'security-rule', 42),
        ],
        [
          edge('policy-a', 'target', 'destination', { snapshotId: 42 }),
          edge('foreign', 'target', 'destination', { snapshotId: 42 }),
        ],
      ),
    );
    expect(result.policyCount).toBe(0);
    expect(result.completeness).toBe('partial');
    expect(result.reasons).toContain('cross-snapshot-node');
    expect(result.reasons).toContain('cross-snapshot-edge');
  });

  it('retains known references while marking unresolved and dangling evidence partial', () => {
    const result = ready(
      analyze(
        [node('target'), node('policy-a', 'security-rule')],
        [
          edge('policy-a', 'target'),
          edge('policy-a', 'missing'),
          edge('policy-a', 'target', 'source', { resolved: false }),
        ],
      ),
    );
    expect(result.policyCount).toBe(1);
    expect(result.completeness).toBe('partial');
    expect(result.reasons).toContain('unresolved-reference');
    expect(result.reasons).toContain('dangling-reference');
  });

  it('stops a group cycle without losing a known policy reference', () => {
    const result = ready(
      analyze(
        [
          node('target'),
          node('group-a', 'address-group'),
          node('group-b', 'address-group'),
          node('policy-a', 'security-rule'),
        ],
        [
          edge('group-a', 'target', 'member'),
          edge('group-b', 'group-a', 'member'),
          edge('group-a', 'group-b', 'member'),
          edge('policy-a', 'group-b'),
        ],
      ),
    );
    expect(result.policyCount).toBe(1);
    expect(result.completeness).toBe('partial');
    expect(result.reasons).toContain('cycle');
    expect(result.visitedCount).toBeLessThan(10);
    const self = ready(
      analyze(
        [node('target', 'address-group')],
        [edge('target', 'target', 'member')],
      ),
    );
    expect(self.reasons).toContain('cycle');
    expect(self.parentGroupIds).toEqual([]);
  });

  it('bounds traversal and retained paths, returning partial lower-bound counts', () => {
    const nodes = [
      node('target'),
      node('group', 'address-group'),
      node('policy-a', 'security-rule'),
      node('policy-b', 'security-rule'),
    ];
    const edges = [
      edge('group', 'target', 'member'),
      edge('policy-a', 'group'),
      edge('policy-b', 'target'),
    ];
    const limited = ready(analyze(nodes, edges, { maxVisited: 1 }));
    expect(limited.reasons).toContain('visit-limit');
    expect(limited.visitedCount).toBe(1);
    const pathsLimited = ready(analyze(nodes, edges, { maxPaths: 1 }));
    expect(pathsLimited.reasons).toContain('path-limit');
    expect(pathsLimited.paths).toHaveLength(1);
    expect(pathsLimited.completeness).toBe('partial');
  });

  it('keeps distinct scoped identities and never mutates input evidence', () => {
    const nodes = [
      node('target'),
      node('fw-a|local|same-name', 'security-rule'),
      node('fw-a|shared|same-name', 'security-rule'),
    ];
    const edges = [
      edge('fw-a|local|same-name', 'target'),
      edge('fw-a|shared|same-name', 'target'),
    ];
    const before = JSON.stringify({ nodes, edges });
    const result = ready(analyze(nodes, edges));
    expect(result.policyCount).toBe(2);
    expect(JSON.stringify({ nodes, edges })).toBe(before);
  });
});

describe('explicit cleanup selection', () => {
  it('rejects empty or malformed selection and returns a copied deduplicated set', () => {
    expect(validateCleanupSelection([])).toEqual({
      ok: false,
      reason: 'empty-selection',
    });
    expect(validateCleanupSelection([''])).toEqual({
      ok: false,
      reason: 'invalid-id',
    });
    expect(validateCleanupSelection([' finding-1'])).toEqual({
      ok: false,
      reason: 'invalid-id',
    });
    const original = ['finding-1', 'finding-2', 'finding-1'];
    const result = validateCleanupSelection(original);
    expect(result).toEqual({ ok: true, ids: ['finding-1', 'finding-2'] });
    expect(original).toEqual(['finding-1', 'finding-2', 'finding-1']);
    if (result.ok) expect(result.ids).not.toBe(original);
  });
});
