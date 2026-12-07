import { describe, expect, it } from 'vitest';
import {
  additionalCatalogObjects,
  deduplicateValues,
  findAddressPolicies,
  findServicePolicies,
  getAdditionalRuleReferences,
  getLedgerField,
  ledgerLookupParams,
  ledgerRules,
  parseIPv4Range,
  parsePortRange,
  readLedgerLookupState,
  summarizeValues,
} from './fixtures/streamlined/policy-ledger';

describe('policy ledger query navigation contract', () => {
  it('restores submitted address and service queries independently while keeping scope and return context', () => {
    const params = new URLSearchParams({
      instanceId: '101',
      snapshotId: '7001',
      ruleId: '4201',
      field: 'service',
      keyword: 'OPS',
      returnTo: '/firemon/governance?instanceId=101&snapshotId=7001&tab=risks',
    });
    for (const kind of ['address', 'service'] as const) {
      const state = {
        ...readLedgerLookupState(params, kind),
        value: kind === 'address' ? '10.80.10.0/24' : '8000-8010',
        protocol: 'UDP' as const,
        field: 'source' as const,
        mode: 'overlaps' as const,
        includeAny: true,
        submitted: true,
      };
      for (const [key, value] of Object.entries(
        ledgerLookupParams(kind, state),
      )) {
        if (value === undefined) params.delete(key);
        else params.set(key, value);
      }
    }
    expect(readLedgerLookupState(params, 'address')).toMatchObject({
      value: '10.80.10.0/24',
      field: 'source',
      mode: 'overlaps',
      includeAny: true,
      submitted: true,
    });
    expect(readLedgerLookupState(params, 'service')).toMatchObject({
      value: '8000-8010',
      protocol: 'UDP',
      mode: 'overlaps',
      includeAny: true,
      submitted: true,
    });
    expect(params.get('ruleId')).toBe('4201');
    expect(params.get('field')).toBe('service');
    expect(params.get('keyword')).toBe('OPS');
    expect(params.get('snapshotId')).toBe('7001');
    expect(params.get('returnTo')).toContain('tab=risks');
  });

  it('rejects invalid restored lookup input and never turns it into a submitted empty success', () => {
    expect(
      readLedgerLookupState(
        new URLSearchParams({
          addressQuery: '999.1.1.1',
          addressSearched: '1',
          addressMatch: 'invented',
          addressField: 'invented',
          addressAny: 'true',
        }),
        'address',
      ),
    ).toMatchObject({
      mode: 'contains',
      field: 'both',
      includeAny: false,
      submitted: false,
    });
    expect(
      readLedgerLookupState(
        new URLSearchParams({
          serviceQuery: '65536',
          serviceSearched: '1',
          serviceProtocol: 'SCTP',
        }),
        'service',
      ),
    ).toMatchObject({ protocol: 'TCP', submitted: false });
  });
});

describe('policy ledger value and provenance contract', () => {
  it('limits each default field to three values while preserving the exact remainder', () => {
    expect(summarizeValues(getLedgerField(4201, 'source'))).toMatchObject({
      total: 8,
      hidden: 5,
    });
    expect(
      summarizeValues(getLedgerField(4201, 'source')).visible,
    ).toHaveLength(3);
    expect(summarizeValues(getLedgerField(4201, 'destination'))).toMatchObject({
      total: 5,
      hidden: 2,
    });
    expect(summarizeValues(getLedgerField(4201, 'service'))).toMatchObject({
      total: 7,
      hidden: 4,
    });
  });

  it('deduplicates equal definitions but preserves both object identities and nested paths', () => {
    const source = getLedgerField(4201, 'source').find(
      (value) => value.value === '10.80.10.11/32',
    );
    expect(source?.origins.map((origin) => origin.objectName)).toEqual([
      'OPS_NODE_01',
      'OPS_BREAKGLASS',
    ]);
    expect(source?.origins[0].path).toEqual([
      'OPS_CLIENTS',
      'OPS_SITE_A',
      'OPS_NODE_01',
    ]);
    const tls = getLedgerField(4201, 'service').find(
      (value) => value.value === 'TCP/443',
    );
    expect(tls?.origins.map((origin) => origin.objectName)).toEqual([
      'OPS_HTTPS',
      'OPS_TLS_ALIAS',
    ]);
  });

  it('normalizes a host and its /32 identity without mutating source evidence', () => {
    const input = getLedgerField(4201, 'source').slice(0, 1);
    const before = JSON.stringify(input);
    const copied = deduplicateValues([
      ...input,
      { ...input[0], value: '10.80.10.11' },
    ]);
    expect(copied).toHaveLength(1);
    copied[0].origins[0].path.push('changed view');
    expect(JSON.stringify(input)).toBe(before);
  });

  it('keeps FQDN, dynamic and application-default semantics instead of inventing fixed values', () => {
    expect(
      getLedgerField(4203, 'destination').every(
        (value) => value.resolution === 'fqdn',
      ),
    ).toBe(true);
    expect(
      getLedgerField(4203, 'source').some(
        (value) => value.resolution === 'dynamic',
      ),
    ).toBe(true);
    expect(
      getLedgerField(4203, 'service').find(
        (value) => value.value === 'application-default',
      ),
    ).toMatchObject({ resolution: 'unresolved' });
    expect(getLedgerField(4199, 'source')).toMatchObject([
      { value: 'ANY', resolution: 'any', origins: [] },
    ]);
  });

  it('maintains native policy order and keeps the default deny after the added samples', () => {
    expect(ledgerRules.map((rule) => rule.position)).toEqual([
      12, 18, 24, 29, 36, 42, 52, 58, 66, 99,
    ]);
    expect(ledgerRules.find((rule) => rule.id === 4101)).toMatchObject({
      source: 'PAY_APP_NET',
      destination: 'PAY_DB',
      service: 'TCP/3306',
    });
    expect(ledgerRules.at(-1)?.id).toBe(4199);
  });

  it('derives new object counters and full paths from the same reference facts', () => {
    for (const object of additionalCatalogObjects) {
      const refs = getAdditionalRuleReferences(object.id);
      expect(object.references.securityPolicies).toBe(refs.length);
      expect(refs.every((rule) => rule.paths?.length)).toBe(true);
    }
    expect(getAdditionalRuleReferences(2011)[0]).toMatchObject({
      id: 4201,
      reference: 'group',
      paths: ['源地址 → OPS_CLIENTS → OPS_SITE_A → OPS_NODE_01'],
    });
    expect(getAdditionalRuleReferences(2029)[0]).toMatchObject({
      id: 4201,
      reference: 'direct',
    });
    expect(getAdditionalRuleReferences(1001)).toEqual([]);
    expect(
      new Set(additionalCatalogObjects.map((object) => object.id)).size,
    ).toBe(additionalCatalogObjects.length);
  });
});

describe('address and service inventory lookups', () => {
  it('distinguishes exact, containment and overlap address matches', () => {
    const contains = findAddressPolicies('10.80.20.25', {
      field: 'source',
      mode: 'contains',
      includeAny: false,
    });
    expect(contains).toHaveLength(1);
    expect(contains[0]).toMatchObject({
      rule: { id: 4202 },
      field: 'source',
      value: { value: '10.80.20.0/24' },
      reason: '对象范围包含查询地址',
    });
    expect(
      findAddressPolicies('10.80.20.25', {
        field: 'source',
        mode: 'exact',
        includeAny: false,
      }),
    ).toEqual([]);
    expect(
      findAddressPolicies('10.80.20.0/23', {
        field: 'source',
        mode: 'overlaps',
        includeAny: false,
      }),
    ).toHaveLength(2);
    expect(
      findAddressPolicies('10.80.20.0/23', {
        field: 'destination',
        mode: 'overlaps',
        includeAny: false,
      }),
    ).toEqual([]);
  });

  it('includes ANY only when requested and preserves deny/disabled statuses', () => {
    const plain = findAddressPolicies('192.0.2.11', {
      field: 'source',
      mode: 'contains',
      includeAny: false,
    });
    expect(plain).toEqual([]);
    const all = findAddressPolicies('192.0.2.11', {
      field: 'source',
      mode: 'contains',
      includeAny: true,
    });
    expect(all.map((match) => match.rule.id)).toEqual([4120, 4199]);
    expect(all[0].rule.status).toBe('disabled');
    expect(all[1].rule.action).toBe('deny');
  });

  it('does not treat dynamic or FQDN values as numeric address coverage', () => {
    expect(
      findAddressPolicies('203.0.113.22', {
        field: 'both',
        mode: 'contains',
        includeAny: false,
      }),
    ).toEqual([]);
    expect(
      findAddressPolicies('updates.example.net', {
        field: 'both',
        mode: 'contains',
        includeAny: false,
      }),
    ).toEqual([]);
  });

  it('matches service ranges only under the requested protocol and relation', () => {
    const result = findServicePolicies('TCP', '8005', {
      mode: 'contains',
      includeAny: false,
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      rule: { id: 4201 },
      value: { value: 'TCP/8000-8010' },
      reason: '协议相同、服务范围包含查询端口',
    });
    expect(
      findServicePolicies('UDP', '8005', {
        mode: 'contains',
        includeAny: false,
      }),
    ).toEqual([]);
    expect(
      findServicePolicies('TCP', '8005', { mode: 'exact', includeAny: false }),
    ).toEqual([]);
    expect(
      findServicePolicies('TCP', '8005-8020', {
        mode: 'overlaps',
        includeAny: false,
      }),
    ).toHaveLength(1);
    expect(
      findServicePolicies('UDP', '161', { mode: 'exact', includeAny: false })[0]
        ?.rule.id,
    ).toBe(4201);
  });

  it('rejects malformed inputs and handles IPv4/port boundaries without signed overflow', () => {
    expect(parseIPv4Range('255.255.255.255')).toEqual({
      start: 4294967295,
      end: 4294967295,
      prefix: 32,
    });
    expect(parseIPv4Range('0.0.0.0/0')).toEqual({
      start: 0,
      end: 4294967295,
      prefix: 0,
    });
    for (const input of [
      '256.0.0.1',
      '10.1.1.1/33',
      '10.1.1',
      '10.1.1.1 extra',
    ])
      expect(parseIPv4Range(input)).toBeUndefined();
    expect(parsePortRange('0-65535')).toEqual({ start: 0, end: 65535 });
    for (const input of ['65536', '20-10', '443x', '1-2-3'])
      expect(parsePortRange(input)).toBeUndefined();
  });
});
