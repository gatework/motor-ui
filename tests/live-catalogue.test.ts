import { afterEach, expect, it } from 'vitest';
import {
  activeScope,
  type Edge,
  getGroupMember,
  getNetworkDetails,
  getNetworkObject,
  getParentGroups,
  getRuleReferences,
  installCatalogue,
  ledgerRules,
  projectDevices,
} from '../src/services/motor/firemon/live/catalogue';
import type {
  Instance,
  NativeObject,
  Snapshot,
} from '../src/services/motor/firemon/live/wire';
import {
  getObjectCopyValues,
  getObjectNativeConfig,
} from '../src/services/motor/firemon/native-config';
import { getNetworkSearchText } from '../src/services/motor/firemon/network-catalog';
import { buildObjectCatalogExport } from '../src/services/motor/firemon/object-export';
import {
  addressBounds,
  findAddressPolicies,
  findServicePolicies,
} from '../src/services/motor/firemon/policy-ledger';
import type { FirewallObject } from '../src/services/motor/firemon/types';

const scope = { instanceId: 7, snapshotId: 82 };
const instance: Instance = {
  id: scope.instanceId,
  deviceId: null,
  deviceName: '',
  deviceIp: '',
  domainId: 1,
  name: 'offline',
  vendor: 'hillstone',
  context: 'root',
  policyContextId: 1,
  clusterId: null,
  clusterName: '',
  role: '',
  version: 1,
  archivedAt: null,
  currentSnapshotId: scope.snapshotId,
  latestSnapshot: null,
  snapshotAt: null,
  lastObservedAt: null,
  lastOrigin: '',
  basisObservedAt: null,
  basisUsable: true,
  basisReason: '',
  scopeNeedsReview: false,
  protectedZones: [],
  protectedNetworks: [],
};
const snapshot: Snapshot = {
  id: scope.snapshotId,
  instanceId: scope.instanceId,
  current: true,
  origin: 'import',
  revision: '',
  software: '',
  parserVersion: '',
  complete: true,
  semanticDigest: '',
  sourceDigest: '',
  sourceBytes: 0,
  capturedAt: null,
  createdAt: '',
  diagnosticCount: 0,
};
function obj(
  id: number,
  kind: string,
  name: string,
  detail: Record<string, unknown>,
  options: Partial<NativeObject> = {},
): NativeObject {
  return {
    id,
    kind,
    name,
    nativeId: name,
    scope: '',
    position: 0,
    disabled: false,
    summary: '',
    snapshotId: scope.snapshotId,
    detail,
    ...options,
  };
}
function install(
  rows: NativeObject[],
  edges: Edge[] = [],
  snap: Snapshot = snapshot,
) {
  installCatalogue(projectDevices([instance], [], []), scope.instanceId, {
    snapshot: snap,
    rows,
    edges,
  });
}
function edge(fromId: number, toId: number, role: string): Edge {
  return { snapshotId: scope.snapshotId, fromId, toId, role };
}
function csv(kind: FirewallObject['kind'], keyword: string) {
  return buildObjectCatalogExport(
    { ...scope, kind, keyword },
    { canRead: true },
  );
}
const named = (name: string) => ({ name });
const prefix = (value: string) => ({ kind: 'prefix', prefix: value });
const inline = (value: string) => ({ entry: prefix(value) });
const addressQuery = {
  field: 'source',
  mode: 'contains',
  includeAny: false,
} as const;
afterEach(() => installCatalogue([], 0));

it('preserves named and inline group entries, dual-stack ranges, scoped service ports and definition paths', () => {
  const group = obj(2, 'address_group', 'Mixed', {
    members: ['Leaf'],
    entries: [
      prefix('2001:db8::/32'),
      { kind: 'range', from: '192.0.2.1', to: '192.0.2.9' },
    ],
  });
  const leaf = obj(
    1,
    'address',
    'Leaf',
    { entries: [prefix('198.51.100.1/32')] },
    { summary: '198.51.100.1' },
  );
  const rule = obj(
    3,
    'rule',
    'Allow',
    {
      action: 'permit',
      source: [named('Mixed')],
      service_entries: [
        {
          protocol: 'tcp',
          src: { low: 1024, high: 2048 },
          dst: { low: 22, high: 22 },
        },
      ],
    },
    { evidence: { resolution: 'exact' } },
  );
  install([leaf, group, rule], [edge(2, 1, 'uses'), edge(3, 2, 'source')]);
  expect(
    ledgerRules[0].fields.source.map((v) => [
      v.value,
      v.resolution,
      v.origins[0].pathIds,
    ]),
  ).toEqual([
    ['198.51.100.1/32', 'exact', [2, 1]],
    ['2001:db8::/32', 'exact', [2]],
    ['192.0.2.1-192.0.2.9', 'exact', [2]],
  ]);
  expect(findAddressPolicies('2001:db8:abcd::a', addressQuery)).toHaveLength(1);
  expect(findAddressPolicies('192.0.2.10', addressQuery)).toEqual([]);
  expect(findAddressPolicies('192.0.2.8', addressQuery)).toHaveLength(1);
  expect(addressBounds('::1-::3')).toEqual({ family: 128, start: 1n, end: 3n });
  expect(addressBounds('192.0.2.1-::3')).toBeUndefined();
  expect(
    findServicePolicies('TCP', '22', { mode: 'exact', includeAny: false })[0]
      .value.value,
  ).toBe('TCP/22<-1024-2048');
  const text = 'Leaf\n2001:db8::/32\n192.0.2.1-192.0.2.9';
  expect(
    csv('address-group', 'Mixed').records[0]['组定义 / 匹配条件（完整）'],
  ).toBe(text);
  expect(getObjectCopyValues(2, scope)?.text).toBe(text);
});

it('keeps native NOT operands, certified complements, conditional matches and missing proof distinct', () => {
  const excluded = obj(
    1,
    'address',
    'Excluded',
    { entries: [prefix('192.0.2.0/25')] },
    { summary: '192.0.2.0/25' },
  );
  const base = {
    action: 'permit',
    group: 'Operators',
    source: [named('Excluded')],
    negate_source: true,
    conditions: [{ kind: 'application', values: ['ssl'] }],
    schedule: 'night',
  };
  const excludedMember = obj(4, 'address_group', 'Subtract', {
    entries: [
      prefix('203.0.113.0/24'),
      { ...prefix('203.0.113.0/25'), exclude: true },
    ],
  });
  const mixed = obj(5, 'address_group', 'Dynamic', {
    filter: 'tag-red',
    invalid: ['bad/group-entry'],
  });
  install([
    excluded,
    obj(2, 'rule', 'Conditional', base, {
      evidence: { resolution: 'conditional', sources: ['192.0.2.128/25'] },
    }),
    obj(3, 'rule', 'No-proof', base, {
      evidence: { resolution: 'unresolved' },
    }),
    excludedMember,
    mixed,
    obj(
      6,
      'rule',
      'Exclusions',
      { action: 'permit', source: [named('Subtract')] },
      { evidence: { resolution: 'exact', sources: ['203.0.113.128/25'] } },
    ),
    obj(7, 'rule', 'Dynamic-rule', {
      action: 'unset',
      source: [named('Dynamic')],
    }),
  ]);
  const [confirmed, unproven, subtract, dynamic] = ledgerRules;
  expect(confirmed.definitions.source).toEqual(['NOT (Excluded)']);
  expect(confirmed.fields.source.map((v) => v.value)).toEqual([
    '192.0.2.128/25',
  ]);
  expect(unproven.fields.source).toMatchObject([{ resolution: 'unresolved' }]);
  expect(subtract.fields.source.map((v) => v.value)).toEqual([
    '203.0.113.128/25',
  ]);
  expect(findAddressPolicies('192.0.2.1', addressQuery)).toHaveLength(0);
  expect(dynamic.fields.source.map((v) => [v.value, v.resolution])).toEqual([
    ['tag-red', 'dynamic'],
    ['bad/group-entry', 'unresolved'],
  ]);
  expect(dynamic.actionKnown).toBe(false);
  expect(getObjectNativeConfig(2, scope)).toMatchObject({
    copyable: false,
    availability: 'unavailable',
    text: '',
  });
  const row = csv('rule', 'Conditional').records[0];
  expect(row.负责人).toBe('未提供');
  expect(row.解析证据说明).toContain('application ssl');
  expect(row.解析证据说明).toContain('night');
  expect(row.解析证据说明).not.toContain('全部精确');
  expect(
    csv('address-group', 'Dynamic').records[0]['组定义 / 匹配条件（完整）'],
  ).toBe('tag-red\nbad/group-entry');
});

it('counts distinct policy and NAT users separately and includes relations to non-table catalogue kinds', () => {
  const rows = [
    obj(1, 'address', 'Leaf', { entries: [prefix('192.0.2.1/32')] }),
    obj(2, 'address_group', 'Group', { members: ['Leaf'] }),
    obj(3, 'rule', 'Allow', {
      action: 'permit',
      source: [named('Group')],
      destination: [named('Leaf')],
      schedule: 'Night',
    }),
    obj(4, 'policy_route', 'Policy route', {}),
    obj(5, 'dynamic_nat', 'Map', { source: [named('Group')] }),
    obj(6, 'schedule', 'Night', {}),
  ];
  const edges = [
    edge(2, 1, 'uses'),
    edge(3, 1, 'destination'),
    edge(3, 2, 'source'),
    edge(4, 1, 'uses'),
    edge(5, 2, 'uses'),
    edge(3, 6, 'schedule'),
  ];
  install(rows, edges);
  expect(getNetworkObject(1)?.references).toMatchObject({
    coverage: 'complete',
    securityPolicies: 1,
    directPolicies: 1,
    indirectPolicies: 1,
    natPolicies: 1,
    parentGroups: 1,
    otherReferences: 4,
  });
  expect(getRuleReferences(1)).toMatchObject([{ id: 3, reference: 'both' }]);
  expect(getRuleReferences(1)[0].paths).toEqual([
    'Allow → 目的地址 → Leaf',
    'Allow → 源地址 → Group → Leaf',
  ]);
  expect(getParentGroups(1).map((g) => g.id)).toEqual([2]);
  expect(getObjectNativeConfig(3, scope)?.dependencies).toContainEqual({
    name: 'Night',
    status: 'available',
    relation: 'schedule',
  });
  install(rows, [...edges, edge(3, 255, 'service')]);
  expect(getNetworkObject(1)?.references.coverage).toBe('partial');
  expect(csv('address', 'Leaf').records[0]['NAT 引用数']).toBe('≥ 1');
  expect(getObjectNativeConfig(3, scope)?.dependencies).toContainEqual({
    name: '对象 #255',
    status: 'missing',
    relation: 'service',
  });
});

it('preserves FQDN evidence, unknown names, family-specific equality, and snapshot ownership', () => {
  const raw = obj(4, 'rule', 'Names', {
    action: 'permit',
    source: [
      { entry: { kind: 'fqdn', fqdn: 'native.example' } },
      named('missing.example'),
      inline('::/128'),
      inline('0.0.0.0/32'),
    ],
    conditions: [{ kind: 'application', values: ['dns'] }],
    logging: { start: true, end: true },
  });
  install([raw]);
  expect(
    ledgerRules[0].fields.source.map((v) => [v.value, v.resolution]),
  ).toEqual([
    ['native.example', 'fqdn'],
    ['missing.example', 'unresolved'],
    ['::/128', 'exact'],
    ['0.0.0.0/32', 'exact'],
  ]);
  expect(ledgerRules[0].logEvidence).toBe('会话开始 · 会话结束');
  expect(getObjectNativeConfig(4, scope)?.application).toEqual(['dns']);
  expect(
    getObjectNativeConfig(4, { ...scope, snapshotId: 999 }),
  ).toBeUndefined();
  install([raw], [], { ...snapshot, instanceId: 12345 });
  expect(activeScope.snapshotId).toBeNull();
  expect(ledgerRules).toEqual([]);
});

it('keeps same-named address and service references separate and indexes actual interface addresses and native NAT order', () => {
  const rows = [
    obj(1, 'address', 'Shared', { entries: [prefix('198.51.100.2/32')] }),
    obj(
      2,
      'service',
      'Shared',
      {
        entries: [
          {
            protocol: 'udp',
            src: { low: 0, high: 65535 },
            dst: { low: 53, high: 53 },
          },
        ],
      },
      { summary: 'udp/53' },
    ),
    obj(3, 'address_group', 'Addr', { members: ['Shared'] }),
    obj(4, 'service_group', 'Svc', { members: ['Shared'] }),
    obj(5, 'zone', 'trust', { mode: 'layer3' }),
    obj(
      6,
      'interface',
      'port1',
      { zone: 'trust', addresses: ['198.51.100.1/24'] },
      { summary: 'trust' },
    ),
    obj(7, 'dynamic_nat', 'Mapped', {
      from: ['trust'],
      source: [named('Shared')],
      translated_destination: {
        mode: 'address',
        addresses: [inline('203.0.113.1/32')],
      },
      precedence: 18,
    }),
    obj(8, 'route', 'next', {
      destination: '203.0.113.0/24',
      next_hop: '198.51.100.254',
      interface: 'port1',
    }),
  ];
  install(rows, [edge(3, 1, 'uses'), edge(4, 2, 'uses')]);
  expect(getGroupMember(4, 'Shared')?.id).toBe(2);
  expect(getParentGroups(1).map((g) => g.id)).toEqual([3]);
  expect(getNetworkObject(6)?.values).toEqual(['198.51.100.1/24']);
  expect(getObjectCopyValues(6, scope)?.text).toBe('198.51.100.1/24');
  expect(getNetworkDetails(6)).toMatchObject({ enabled: undefined });
  expect(csv('interface', 'port1').records[0]).toMatchObject({
    '接口地址（完整）': '198.51.100.1/24',
    安全区域: 'trust',
    配置状态: '未提供',
  });
  expect(csv('route', '198.51.100.254').records[0].下一跳).toBe(
    '198.51.100.254',
  );
  expect(csv('dynamic-nat', '203.0.113.1').records[0].原生顺序).toBe(18);
  const zone = getNetworkObject(5);
  expect(zone && getNetworkSearchText(zone)).toContain('port1');
});

it('projects static, inbound-only, no-NAT, interface PAT and port-only translation with the native zone operands', () => {
  const mapping = {
    real: inline('10.0.0.7/32'),
    mapped: inline('192.0.2.7/32'),
    from: ['trust'],
    zones: ['untrust', 'wan'],
  };
  install([
    ...['trust', 'untrust', 'wan'].map((n, i) => obj(i + 1, 'zone', n, {})),
    obj(4, 'static_nat', 'Reverse', { ...mapping, inbound_only: true }),
    obj(5, 'static_nat', 'Both', mapping),
    obj(6, 'dynamic_nat', 'Exempt', { translated_source: { mode: 'none' } }),
    obj(7, 'dynamic_nat', 'PAT', {
      translated_source: {
        mode: 'interface',
        interface: 'ethernet1/1',
        port_translation: true,
      },
      conditions: [{ kind: 'other', raw: 'ingress Ethernet1' }],
    }),
    obj(8, 'dynamic_nat', 'Port-only', {
      translated_destination: { mode: 'none', port: 8443 },
    }),
    obj(9, 'dynamic_nat', 'Unknown', {}),
  ]);
  expect(getNetworkDetails(4)).toMatchObject({
    translationDirection: 'destination',
    bidirectional: false,
    fromZones: [
      { value: 'untrust', objectId: 2 },
      { value: 'wan', objectId: 3 },
    ],
    toZones: [],
    source: [],
    destination: [{ value: '192.0.2.7/32' }],
    translatedDestination: [{ value: '10.0.0.7/32' }],
  });
  expect(csv('static-nat', 'Reverse').records[0]).toMatchObject({
    转换方向: '目的转换',
    源区域: 'untrust\nwan',
    双向转换: '否',
  });
  expect(getNetworkDetails(5)).toMatchObject({
    translationDirection: 'source',
    bidirectional: true,
    source: [{ value: '10.0.0.7/32' }],
    translatedSource: [{ value: '192.0.2.7/32' }],
  });
  expect(getNetworkDetails(6)).toMatchObject({ translationDirection: 'none' });
  expect(getNetworkDetails(7)).toMatchObject({
    translationDirection: 'source',
    translationLabel: '源 接口地址 · PAT',
  });
  expect(csv('dynamic-nat', 'PAT').records[0].附加条件).toContain(
    'ingress Ethernet1',
  );
  expect(getNetworkDetails(8)).toMatchObject({
    translationDirection: 'destination',
    translatedService: [{ value: '8443' }],
  });
  expect(getNetworkDetails(9)).toMatchObject({
    translationDirection: 'unknown',
  });
});
