import { describe, expect, it } from 'vitest';
import {
  analyzeTrafficBatch,
  createTrafficDesignSelection,
  createTrafficDraftRow,
  mergeTrafficDraftRows,
  TRAFFIC_FIXTURE_EXAMPLES,
  type TrafficDraftRow,
  trafficRowToTsv,
  validateTrafficDesignSelection,
  validateTrafficRow,
} from './fixtures/streamlined/traffic-batch';

const scope = { instanceId: 101, snapshotId: 7001, context: 'vsys1' };
const base: TrafficDraftRow = {
  id: 'row-one',
  source: '10.64.20.10',
  destination: '10.64.30.10',
  protocol: 'tcp',
  ports: '443',
};
const analyze = (changes: Partial<TrafficDraftRow> = {}) =>
  analyzeTrafficBatch([{ ...base, ...changes }], scope).rows[0];

describe('traffic input: explicit sets and stable row identity', () => {
  it('deduplicates exact sets and merges adjacent ranges without inventing addresses', () => {
    const result = validateTrafficRow({
      ...base,
      source: '10.64.20.0/25,10.64.20.128/25\n10.64.20.10',
      ports: '443 TCP/443，UDP/53;UDP/54',
    });
    expect(result.valid).toBe(true);
    expect(result.normalized?.sources).toEqual(['10.64.20.0/24']);
    expect(result.normalized?.services).toEqual(['TCP/443', 'UDP/53-54']);
    expect(result.normalized?.combinationCount).toBe(2);
  });
  it.each([
    [{ source: '' }, 'required'],
    [{ source: 'ANY' }, 'implicit_any'],
    [{ source: '10.64.20.9/24' }, 'cidr_host_bits'],
    [{ source: '010.64.20.10' }, 'invalid_ipv4'],
    [{ destination: '2001:db8::1' }, 'ipv6_unsupported'],
    [{ ports: '' }, 'required'],
    [{ ports: '0' }, 'invalid_service'],
    [{ ports: '65536' }, 'invalid_service'],
    [{ ports: '500-10' }, 'invalid_service'],
    [{ ports: 'ANY' }, 'invalid_service'],
    [{ protocol: 'ip', ports: '443' }, 'ip_with_ports'],
    [{ ports: 'IP TCP/443' }, 'ip_with_ports'],
    [{ ports: 'IP/443' }, 'ip_with_ports'],
  ] as const)('rejects ambiguous or unsupported input %j', (changes, code) => {
    const result = validateTrafficRow({ ...base, ...changes });
    expect(result.valid).toBe(false);
    expect(result.errors.map((issue) => issue.code)).toContain(code);
  });
  it('uses TCP only as a default and preserves explicit UDP', () => {
    expect(
      validateTrafficRow({ ...base, ports: '443 UDP/53' }).normalized?.services,
    ).toEqual(['TCP/443', 'UDP/53']);
    expect(
      validateTrafficRow({ ...base, protocol: 'udp', ports: '53' }).normalized
        ?.services,
    ).toEqual(['UDP/53']);
    const ip = validateTrafficRow({ ...base, protocol: 'ip', ports: '' });
    expect(ip.valid).toBe(true);
    expect(ip.normalized?.services).toEqual(['IP']);
    expect(ip.warnings.join('')).toContain('全部 IP 协议');
  });
  it('counts a Cartesian product, never pairs values by index', () => {
    const result = analyze({
      source: '10.64.20.10,10.64.20.30',
      destination: '10.64.30.10,10.64.30.30',
      ports: '443,8443',
    });
    expect(result.coverage.total).toBe(8);
    expect(result.combinations).toHaveLength(8);
    expect(result.coverage.covered).toBe(1);
    expect(result.coverage.uncovered).toBe(7);
  });
  it('limits combinations and batches before allocating result matrices', () => {
    const eightSources = Array.from(
      { length: 8 },
      (_, index) => `10.64.20.${index * 2 + 1}`,
    ).join(',');
    const eightDestinations = Array.from(
      { length: 8 },
      (_, index) => `10.64.30.${index * 2 + 1}`,
    ).join(',');
    const row = {
      ...base,
      source: eightSources,
      destination: eightDestinations,
      ports: Array.from({ length: 9 }, (_, index) =>
        String(100 + index * 2),
      ).join(','),
    };
    expect(validateTrafficRow(row).errors.map((issue) => issue.code)).toContain(
      'combination_limit',
    );
    const allowed = {
      ...row,
      ports: Array.from({ length: 8 }, (_, index) =>
        String(100 + index * 2),
      ).join(','),
    };
    expect(() =>
      analyzeTrafficBatch(
        Array.from({ length: 11 }, (_, index) => ({
          ...allowed,
          id: `limit-${index}`,
        })),
        scope,
      ),
    ).toThrow(/5000/u);
  });
  it('preserves IDs and input while analysis is recalculated', () => {
    const row = createTrafficDraftRow({ ...base, id: 'stable-id' });
    const before = structuredClone(row);
    expect(analyzeTrafficBatch([row], scope).rows[0].rowId).toBe('stable-id');
    expect(analyzeTrafficBatch([row], scope).rows[0].rowId).toBe('stable-id');
    expect(row).toEqual(before);
    expect(() => analyzeTrafficBatch([row, row], scope)).toThrow(/标识重复/u);
  });
  it('copies one full multiline row as Excel TSV with formula protection', () => {
    const text = trafficRowToTsv({
      ...base,
      source: '10.64.20.10\n10.64.20.30',
      ports: '443 UDP/53',
      remark: '=HYPERLINK("x")',
    });
    expect(text).toBe(
      '"10.64.20.10\n10.64.20.30"\t10.64.30.10\t"TCP/443\nUDP/53"\t"\'=HYPERLINK(""x"")"',
    );
  });
  it('returns new append/replace arrays and does not destroy existing drafts on failure', () => {
    const current = [base];
    const imported = [{ ...base, id: 'imported' }];
    expect(
      mergeTrafficDraftRows(current, imported, 'append').map((row) => row.id),
    ).toEqual(['row-one', 'imported']);
    expect(
      mergeTrafficDraftRows(current, imported, 'replace').map((row) => row.id),
    ).toEqual(['imported']);
    expect(() => mergeTrafficDraftRows(current, [base], 'append')).toThrow(
      /标识重复/u,
    );
    expect(current).toEqual([base]);
  });
});

describe('traffic configuration coverage and exact change evidence', () => {
  it.each(TRAFFIC_FIXTURE_EXAMPLES)(
    '$title has stable $expected evidence',
    ({ row, expected }) => {
      const result = analyzeTrafficBatch([row], scope);
      expect(result.rows[0].status).toBe(expected);
      expect(result.rows[0].reachability).toBe('not-evaluated');
      expect(result.evidenceSetId).toBe('traffic-config-v3.2');
    },
  );
  it('combines exact coverage across multiple configured port intervals', () => {
    const result = analyze({
      source: '10.64.20.64/27',
      destination: '10.64.30.64/27',
      ports: '8000-8010',
    });
    expect(result.status).toBe('existing');
    expect(result.matches.map((rule) => rule.ruleId)).toEqual([7305, 7306]);
    expect(
      result.combinations[0].covered.map((slice) => slice.service),
    ).toEqual(['TCP/8000-8004', 'TCP/8005-8010']);
    expect(result.proposals).toEqual([]);
  });
  it('subtracts partial CIDR coverage before proposing independent new rectangles', () => {
    const result = analyze({
      source: '10.64.20.64/26',
      destination: '10.64.30.96/27',
    });
    expect(result.status).toBe('add');
    expect(result.coverage.partial).toBe(1);
    expect(result.combinations[0].covered[0].source).toBe('10.64.20.96/27');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].sources).toEqual(['10.64.20.64/27']);
    expect(result.proposals[0].uncoveredCombinations).toEqual([
      expect.objectContaining({
        source: '10.64.20.64/27',
        destination: '10.64.30.96/27',
        service: 'TCP/443',
      }),
    ]);
  });
  it('only extends services when source and destination sets are exactly identical', () => {
    const result = analyze({ ports: '443-445' });
    expect(result.status).toBe('modify');
    const proposal = result.proposals[0];
    expect(proposal.requiresAcceptance).toBe(true);
    expect(proposal.diff[0]).toEqual(
      expect.objectContaining({
        retained: ['10.64.20.10'],
        added: [],
        removed: [],
      }),
    );
    expect(proposal.diff[2]).toEqual(
      expect.objectContaining({
        before: ['TCP/443'],
        after: ['TCP/443-445'],
        retained: ['TCP/443'],
        added: ['TCP/444-445'],
        removed: [],
      }),
    );
    const subset = analyze({
      source: '10.80.10.1',
      destination: '10.90.20.1',
      ports: '8443',
    });
    expect(subset.status).toBe('add');
    expect(
      subset.proposals.every((candidate) => candidate.kind === 'add'),
    ).toBe(true);
  });
  it.each([
    ['10.64.20.12', '10.64.30.12', '443', 'disabled'],
    ['10.64.20.13', '10.64.30.13', '22', 'deny'],
    ['10.64.20.200', '10.64.30.200', '443', 'uncertain'],
  ])(
    'does not label %s configuration as released traffic',
    (source, destination, ports, kind) => {
      const result = analyze({ source, destination, ports });
      expect(result.status).toBe('review');
      expect(result.matches[0].kind).toBe(kind);
      expect(result.proposals).toEqual([]);
    },
  );
  it('does not invent missing routes, NAT or a fallback device snapshot', () => {
    expect(analyze({ destination: '203.0.113.20' }).status).toBe('review');
    for (const invalid of [
      { instanceId: 102, snapshotId: 7002 },
      { instanceId: 101, snapshotId: 7002 },
      { ...scope, context: 'vsys2' },
      { instanceId: 101, snapshotId: null },
    ]) {
      const result = analyzeTrafficBatch([base], invalid);
      expect(result.supported).toBe(false);
      expect(result.scope).toEqual(invalid);
      expect(result.rows[0].status).toBe('review');
      expect(result.rows[0].proposals).toEqual([]);
    }
  });
  it('keeps different requested source/destination pairs in separate row proposals', () => {
    const rows = [
      { ...base, id: 'a', source: '10.64.20.30', destination: '10.64.30.30' },
      { ...base, id: 'b', source: '10.64.20.40', destination: '10.64.30.40' },
    ];
    const result = analyzeTrafficBatch(rows, scope);
    expect(
      result.rows
        .flatMap((row) => row.proposals)
        .map((proposal) => [
          proposal.rowId,
          proposal.sources,
          proposal.destinations,
        ]),
    ).toEqual([
      ['a', ['10.64.20.30'], ['10.64.30.30']],
      ['b', ['10.64.20.40'], ['10.64.30.40']],
    ]);
  });
});

describe('traffic draft handoff: explicit selection and recomputation', () => {
  it('requires explicit modification acceptance and preserves the complete source draft', () => {
    const rows = TRAFFIC_FIXTURE_EXAMPLES.map((entry) => ({ ...entry.row }));
    const analysis = analyzeTrafficBatch(rows, scope);
    const modification = analysis.rows.find((row) => row.status === 'modify')
      ?.proposals[0];
    expect(modification).toBeDefined();
    if (!modification)
      throw new Error('Expected explicit modification fixture');
    expect(() =>
      createTrafficDesignSelection(rows, scope, ['sample-modify']),
    ).toThrow(/明确接受/u);
    const selection = createTrafficDesignSelection(
      rows,
      scope,
      ['sample-add', 'sample-modify'],
      [modification.id],
    );
    expect(selection.sourceDraft).toEqual(rows);
    expect(selection.selectedRowIds).toEqual(['sample-add', 'sample-modify']);
    expect(
      validateTrafficDesignSelection(JSON.parse(JSON.stringify(selection))),
    ).toEqual(selection);
  });
  it('rejects an altered candidate, stale raw input, review/existing selection and unknown accepted IDs', () => {
    const row = TRAFFIC_FIXTURE_EXAMPLES[1].row;
    const selection = createTrafficDesignSelection([row], scope, [row.id]);
    const altered = structuredClone(selection);
    altered.selectedCandidates[0].sources = ['0.0.0.0/0'];
    expect(() => validateTrafficDesignSelection(altered)).toThrow(/重新分析/u);
    const stale = structuredClone(selection);
    stale.sourceDraft[0].ports = '443';
    expect(() => validateTrafficDesignSelection(stale)).toThrow();
    expect(() =>
      createTrafficDesignSelection([base], scope, [base.id]),
    ).toThrow(/已覆盖/u);
    expect(() =>
      createTrafficDesignSelection([row], scope, [row.id], ['unknown']),
    ).toThrow(/明确接受/u);
  });
});
