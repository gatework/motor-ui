/** Configuration objects share identity and navigation, not a universal table shape. */
import { objects as coreObjects } from './demo';
import { additionalCatalogObjects, ledgerRules } from './policy-ledger';
import type { FirewallObject, PolicyRule, ReferenceSummary } from '../../../src/services/motor/firemon/types';

export const networkKinds = [
  'route',
  'interface',
  'zone',
  'rule',
  'static-nat',
  'dynamic-nat',
] as const;
export type NetworkKind = (typeof networkKinds)[number];
export const networkKindLabels: Record<NetworkKind, string> = {
  route: '路由',
  interface: '接口',
  zone: '安全区域',
  rule: '策略',
  'static-nat': '静态 NAT',
  'dynamic-nat': '动态 NAT',
};
export type NetworkValue = { value: string; objectId?: number };
type DetailBase = {
  objectId: number;
  nativeType: string;
  relatedIds: number[];
};
export type RouteDetails = DetailBase & {
  kind: 'route';
  stateSource: 'configuration';
  prefix: string;
  nextHop: string;
  interfaceId: number;
  virtualRouter: string;
  metric: number;
  enabled: boolean;
};
export type InterfaceDetails = DetailBase & {
  kind: 'interface';
  stateSource: 'configuration';
  addresses: string[];
  zoneId: number;
  virtualRouter: string;
  vlan?: number;
  enabled: boolean;
  mtu: number;
};
export type ZoneDetails = DetailBase & {
  kind: 'zone';
  interfaceIds: number[];
  networks: string[];
  protectionProfile: string;
};
export type NatDetails = DetailBase & {
  kind: 'static-nat' | 'dynamic-nat';
  position: number;
  fromZoneId: number;
  toZoneId: number;
  interfaceId: number;
  source: NetworkValue[];
  destination: NetworkValue[];
  service: NetworkValue[];
  translatedSource: NetworkValue[];
  translatedDestination: NetworkValue[];
  translatedService: NetworkValue[];
  translationDirection: 'source' | 'destination' | 'both';
  translationLabel: string;
  translatedZoneId?: number;
  bidirectional: boolean;
  enabled: boolean;
};
export type NetworkDetails =
  | RouteDetails
  | InterfaceDetails
  | ZoneDetails
  | NatDetails;

const virtualRouter = 'vr-production';
const interfaceSpecs: Array<{
  id: number;
  name: string;
  description: string;
  detail: Omit<
    InterfaceDetails,
    | 'objectId'
    | 'relatedIds'
    | 'kind'
    | 'virtualRouter'
    | 'enabled'
    | 'mtu'
    | 'stateSource'
  >;
}> = [
  {
    id: 5101,
    name: 'ethernet1/1',
    description: '公网出口接口',
    detail: {
      nativeType: 'Layer3 · Ethernet',
      addresses: ['203.0.113.2/24'],
      zoneId: 5007,
    },
  },
  {
    id: 5102,
    name: 'ae1.20',
    description: '应用业务子接口',
    detail: {
      nativeType: 'Layer3 · Aggregate subinterface',
      addresses: [
        '10.64.20.1/24',
        '10.80.20.1/24',
        '10.80.21.1/24',
        '10.80.22.1/24',
        '10.80.23.1/24',
      ],
      zoneId: 5001,
      vlan: 20,
    },
  },
  {
    id: 5103,
    name: 'ae1.30',
    description: '数据库业务子接口',
    detail: {
      nativeType: 'Layer3 · Aggregate subinterface',
      addresses: ['10.64.30.1/24', '10.90.30.1/24'],
      zoneId: 5002,
      vlan: 30,
    },
  },
  {
    id: 5104,
    name: 'ae1.40',
    description: 'DMZ 服务与更新代理',
    detail: {
      nativeType: 'Layer3 · Aggregate subinterface',
      addresses: ['10.64.40.1/24', '10.80.40.1/24'],
      zoneId: 5003,
      vlan: 40,
    },
  },
  {
    id: 5105,
    name: 'ae1.90',
    description: '管理与监控网络',
    detail: {
      nativeType: 'Layer3 · Aggregate subinterface',
      addresses: ['10.64.90.1/24'],
      zoneId: 5004,
      vlan: 90,
    },
  },
  {
    id: 5106,
    name: 'ae2.10',
    description: '生产运维工作站',
    detail: {
      nativeType: 'Layer3 · Aggregate subinterface',
      addresses: ['10.80.10.1/24'],
      zoneId: 5005,
      vlan: 10,
    },
  },
  {
    id: 5107,
    name: 'ae2.20',
    description: '生产服务器网络',
    detail: {
      nativeType: 'Layer3 · Aggregate subinterface',
      addresses: ['10.90.20.1/24'],
      zoneId: 5006,
      vlan: 20,
    },
  },
];
const zoneSpecs = [
  {
    id: 5001,
    name: 'APP',
    description: '支付与应用集群',
    interfaces: [5102],
    networks: [
      '10.64.20.0/24',
      '10.80.20.0/24',
      '10.80.21.0/24',
      '10.80.22.0/24',
      '10.80.23.0/24',
    ],
  },
  {
    id: 5002,
    name: 'DATABASE',
    description: '支付数据库与数据平台',
    interfaces: [5103],
    networks: ['10.64.30.0/24', '10.90.30.0/24'],
  },
  {
    id: 5003,
    name: 'DMZ',
    description: '对外服务与更新代理',
    interfaces: [5104],
    networks: ['10.64.40.0/24', '10.80.40.0/24'],
  },
  {
    id: 5004,
    name: 'MGMT',
    description: '管理、堡垒机与监控',
    interfaces: [5105],
    networks: ['10.64.90.0/24'],
  },
  {
    id: 5005,
    name: 'OPS',
    description: '生产运维终端',
    interfaces: [5106],
    networks: ['10.80.10.0/24'],
  },
  {
    id: 5006,
    name: 'PROD',
    description: '生产应用服务器',
    interfaces: [5107],
    networks: ['10.90.20.0/24'],
  },
  {
    id: 5007,
    name: 'UNTRUST',
    description: '公网边界',
    interfaces: [5101],
    networks: ['203.0.113.0/24'],
  },
];
const routeSpecs: Array<{
  id: number;
  name: string;
  description: string;
  detail: Omit<
    RouteDetails,
    | 'objectId'
    | 'relatedIds'
    | 'kind'
    | 'virtualRouter'
    | 'nativeType'
    | 'stateSource'
  >;
}> = [
  {
    id: 5201,
    name: 'DEFAULT-INTERNET',
    description: '主出口缺省路由',
    detail: {
      prefix: '0.0.0.0/0',
      nextHop: '203.0.113.1',
      interfaceId: 5101,
      metric: 10,
      enabled: true,
    },
  },
  {
    id: 5202,
    name: 'BRANCH-APPLICATIONS',
    description: '分支应用网络',
    detail: {
      prefix: '172.20.0.0/16',
      nextHop: '10.64.20.254',
      interfaceId: 5102,
      metric: 20,
      enabled: true,
    },
  },
  {
    id: 5203,
    name: 'REMOTE-MANAGEMENT',
    description: '远端管理网络',
    detail: {
      prefix: '10.100.0.0/16',
      nextHop: '10.64.90.254',
      interfaceId: 5105,
      metric: 10,
      enabled: true,
    },
  },
  {
    id: 5204,
    name: 'STANDBY-INTERNET',
    description: '备用出口配置，当前停用',
    detail: {
      prefix: '0.0.0.0/0',
      nextHop: '203.0.113.254',
      interfaceId: 5101,
      metric: 30,
      enabled: false,
    },
  },
];
const opsRule = ledgerRules.find((rule) => rule.id === 4201);
const natSpecs: Array<{
  id: number;
  name: string;
  description: string;
  detail: Omit<NatDetails, 'objectId'>;
}> = [
  {
    id: 5301,
    name: 'DNAT-PAY-PUBLIC',
    description: '支付公网入口映射到 API 网关',
    detail: {
      kind: 'static-nat',
      nativeType: 'destination-translation',
      position: 10,
      fromZoneId: 5007,
      toZoneId: 5007,
      interfaceId: 5101,
      source: [{ value: 'ANY' }],
      destination: [{ value: '203.0.113.20/32', objectId: 1005 }],
      service: [{ value: 'TCP/443', objectId: 1022 }],
      translatedSource: [{ value: '保持原源地址' }],
      translatedDestination: [{ value: '10.64.40.10/32', objectId: 1006 }],
      translatedService: [{ value: 'TCP/443' }],
      translationDirection: 'destination',
      translationLabel: '目的地址转换（DNAT）',
      translatedZoneId: 5003,
      bidirectional: false,
      enabled: true,
      relatedIds: [1005, 1006, 1022, 5007, 5003, 5101],
    },
  },
  {
    id: 5401,
    name: 'SNAT-OPS-PUBLIC-POOL',
    description: '运维终端共用公网地址池访问外部服务',
    detail: {
      kind: 'dynamic-nat',
      nativeType:
        'source-translation / dynamic-ip-and-port / translated-address',
      position: 20,
      fromZoneId: 5005,
      toZoneId: 5007,
      interfaceId: 5101,
      source: (opsRule?.fields.source ?? []).map((value) => ({
        value: value.value,
        objectId: 2001,
      })),
      destination: [{ value: 'ANY' }],
      service: [{ value: 'TCP/80' }, { value: 'TCP/443', objectId: 2033 }],
      translatedSource: [{ value: '203.0.113.100–203.0.113.110' }],
      translatedDestination: [{ value: '保持原目的地址' }],
      translatedService: [
        { value: '目的端口保持 TCP/80、TCP/443' },
        { value: '动态分配源端口（PAT）' },
      ],
      translationDirection: 'source',
      translationLabel: '源地址池 + 端口复用',
      bidirectional: false,
      enabled: true,
      relatedIds: [2001, 2033, 5005, 5007, 5101],
    },
  },
  {
    id: 5402,
    name: 'SNAT-DMZ-UPDATE',
    description: '更新代理使用出口接口地址访问外部仓库',
    detail: {
      kind: 'dynamic-nat',
      nativeType:
        'source-translation / dynamic-ip-and-port / interface-address',
      position: 30,
      fromZoneId: 5003,
      toZoneId: 5007,
      interfaceId: 5101,
      source: [
        { value: '10.80.40.10/32', objectId: 2071 },
        { value: '10.80.40.11/32', objectId: 2072 },
      ],
      destination: [{ value: 'ANY' }],
      service: [
        { value: 'TCP/80', objectId: 2091 },
        { value: 'TCP/443', objectId: 2092 },
      ],
      translatedSource: [
        { value: '203.0.113.2（ethernet1/1）', objectId: 5101 },
      ],
      translatedDestination: [{ value: '保持原目的地址' }],
      translatedService: [
        { value: '目的端口保持 TCP/80、TCP/443' },
        { value: '动态分配源端口（PAT）' },
      ],
      translationDirection: 'source',
      translationLabel: '接口地址 + 端口复用',
      bidirectional: false,
      enabled: true,
      relatedIds: [2071, 2072, 2091, 2092, 5003, 5007, 5101],
    },
  },
];

const detailEntries: NetworkDetails[] = [
  ...interfaceSpecs.map(({ id, detail }) => ({
    ...detail,
    objectId: id,
    kind: 'interface' as const,
    stateSource: 'configuration' as const,
    virtualRouter,
    enabled: true,
    mtu: 1500,
    relatedIds: [detail.zoneId],
  })),
  ...zoneSpecs.map((zone) => ({
    objectId: zone.id,
    kind: 'zone' as const,
    nativeType: 'Layer3 zone',
    relatedIds: zone.interfaces,
    interfaceIds: zone.interfaces,
    networks: zone.networks,
    protectionProfile: zone.name === 'UNTRUST' ? 'ZP-INTERNET' : 'ZP-INTERNAL',
  })),
  ...routeSpecs.map(({ id, detail }) => ({
    ...detail,
    objectId: id,
    kind: 'route' as const,
    stateSource: 'configuration' as const,
    nativeType: 'static-route',
    virtualRouter,
    relatedIds: [detail.interfaceId],
  })),
  ...natSpecs.map(({ id, detail }) => ({ ...detail, objectId: id })),
];
const detailMap = new Map(
  detailEntries.map((detail) => [detail.objectId, detail]),
);

/** Explicit zone membership in a rule; ANY is not an explicit reference to every zone. */
export function getNetworkRuleReferences(objectId: number): PolicyRule[] {
  const zone = zoneSpecs.find((entry) => entry.id === objectId);
  if (!zone) return [];
  return ledgerRules
    .filter((rule) => rule.from === zone.name || rule.to === zone.name)
    .map((rule) => ({
      ...rule,
      reference: 'direct',
      paths: [
        rule.from === zone.name ? `源区域 → ${zone.name}` : '',
        rule.to === zone.name ? `目的区域 → ${zone.name}` : '',
      ].filter(Boolean),
    }));
}

function natReferenceIds(detail: Omit<NatDetails, 'objectId'>): number[] {
  return [
    ...new Set([
      detail.fromZoneId,
      detail.toZoneId,
      detail.interfaceId,
      ...[
        ...detail.source,
        ...detail.destination,
        ...detail.service,
        ...detail.translatedSource,
        ...detail.translatedDestination,
        ...detail.translatedService,
      ].flatMap((value) =>
        value.objectId === undefined ? [] : [value.objectId],
      ),
    ]),
  ];
}

function referencesFor(id: number, kind: NetworkKind): ReferenceSummary {
  const references = getNetworkRuleReferences(id);
  return {
    coverage: kind === 'zone' ? 'complete' : 'unknown',
    securityPolicies: kind === 'zone' ? references.length : null,
    directPolicies: references.length,
    indirectPolicies: 0,
    natPolicies: natSpecs.filter((entry) =>
      natReferenceIds(entry.detail).includes(id),
    ).length,
    parentGroups: 0,
    otherReferences: detailEntries.filter((entry) =>
      entry.relatedIds.includes(id),
    ).length,
    ...(kind === 'zone'
      ? {}
      : { reason: '通过配置关系判断用途；不适用安全策略直接引用计数。' }),
  };
}
function makeObject(
  id: number,
  name: string,
  kind: NetworkKind,
  values: string[],
  description: string,
): FirewallObject {
  return {
    id,
    name,
    kind,
    values,
    description,
    snapshotId: 7001,
    scope: 'vsys1 / local',
    references: referencesFor(id, kind),
  };
}
export const networkObjects: FirewallObject[] = [
  ...zoneSpecs.map((zone) =>
    makeObject(zone.id, zone.name, 'zone', zone.networks, zone.description),
  ),
  ...interfaceSpecs.map((entry) =>
    makeObject(
      entry.id,
      entry.name,
      'interface',
      entry.detail.addresses,
      entry.description,
    ),
  ),
  ...routeSpecs.map((entry) =>
    makeObject(
      entry.id,
      entry.name,
      'route',
      [entry.detail.prefix, entry.detail.nextHop],
      entry.description,
    ),
  ),
  ...ledgerRules.map((rule) =>
    makeObject(
      rule.id,
      rule.name,
      'rule',
      Object.values(rule.fields).flatMap((values) =>
        values.map((value) => value.value),
      ),
      `${rule.from} → ${rule.to} · 规则顺序 #${rule.position}`,
    ),
  ),
  ...natSpecs.map((entry) =>
    makeObject(
      entry.id,
      entry.name,
      entry.detail.kind,
      [
        ...entry.detail.source,
        ...entry.detail.destination,
        ...entry.detail.service,
        ...entry.detail.translatedSource,
        ...entry.detail.translatedDestination,
      ].map((value) => value.value),
      entry.description,
    ),
  ),
];
const allObjects = [
  ...coreObjects,
  ...additionalCatalogObjects,
  ...networkObjects,
];

/** Can resolve configuration objects and their address/service relationships. */
export function getNetworkObject(id: number) {
  return allObjects.find((entry) => entry.id === id);
}
export function getNetworkDetails(id: number) {
  return detailMap.get(id);
}
export function getNetworkRelations(id: number): FirewallObject[] {
  const detail = detailMap.get(id);
  const ids = new Set([
    ...(detail?.relatedIds ?? []),
    ...detailEntries
      .filter((entry) => entry.relatedIds.includes(id))
      .map((entry) => entry.objectId),
  ]);
  return allObjects.filter((entry) => ids.has(entry.id) && entry.id !== id);
}

function includesMember(
  parentId: number,
  objectId: number,
  visited = new Set<number>(),
): boolean {
  if (parentId === objectId) return true;
  if (visited.has(parentId)) return false;
  visited.add(parentId);
  const parent = getNetworkObject(parentId);
  return (parent?.members ?? []).some((name) => {
    const member = allObjects.find(
      (entry) => entry.name === name && entry.snapshotId === parent?.snapshotId,
    );
    return member ? includesMember(member.id, objectId, visited) : false;
  });
}
/** Dedicated NAT use: direct objects and nested group members count once per NAT rule. */
export function getNetworkNatReferences(objectId: number): FirewallObject[] {
  return natSpecs
    .filter((entry) =>
      natReferenceIds(entry.detail).some((id) => includesMember(id, objectId)),
    )
    .flatMap((entry) => {
      const object = getNetworkObject(entry.id);
      return object ? [object] : [];
    });
}

export function getNetworkSearchText(object: FirewallObject): string {
  const detail = getNetworkDetails(object.id);
  const rule =
    object.kind === 'rule'
      ? ledgerRules.find((entry) => entry.id === object.id)
      : undefined;
  return [
    object.name,
    object.description,
    ...object.values,
    detail?.nativeType,
    ...(detail?.relatedIds.map((id) => getNetworkObject(id)?.name) ?? []),
    detail?.kind === 'route' ? `${detail.virtualRouter} ${detail.metric}` : '',
    detail?.kind === 'interface' ? detail.virtualRouter : '',
    detail && 'translatedService' in detail
      ? detail.translatedService.map((value) => value.value).join(' ')
      : '',
    rule
      ? `${rule.from} ${rule.to} ${Object.values(rule.definitions).flat().join(' ')}`
      : '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}
