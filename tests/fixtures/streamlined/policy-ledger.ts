/** Product-prototype ledger: preserves native object identities and resolved values. */
import { objects as coreObjects, rules as coreRules } from './demo';
import type { FirewallObject, PolicyRule } from '../../../src/services/motor/firemon/types';

export type PolicyField = 'source' | 'destination' | 'service';
export type ValueResolution =
  | 'exact'
  | 'fqdn'
  | 'dynamic'
  | 'any'
  | 'unresolved';
export type ValueOrigin = {
  objectId?: number;
  objectName: string;
  path: string[];
  pathIds: number[];
};
export type PolicyValue = {
  key: string;
  value: string;
  kind: 'address' | 'service';
  resolution: ValueResolution;
  protocol?: 'TCP' | 'UDP' | 'ICMP';
  portStart?: number;
  portEnd?: number;
  origins: ValueOrigin[];
};
export type LedgerRule = PolicyRule & {
  fields: Record<PolicyField, PolicyValue[]>;
  definitions: Record<PolicyField, string[]>;
  owner: string;
};
type CatalogSpec = Omit<FirewallObject, 'references'> & {
  resolution?: ValueResolution;
};
const specs: CatalogSpec[] = [];
function object(
  id: number,
  name: string,
  kind: FirewallObject['kind'],
  values: string[],
  description: string,
  members?: string[],
  resolution?: ValueResolution,
) {
  specs.push({
    id,
    name,
    kind,
    values,
    description,
    members,
    resolution,
    snapshotId: 7001,
    scope: 'vsys1 / local',
  });
}

const opsNodes = Array.from(
  { length: 8 },
  (_, i) => `OPS_NODE_${String(i + 1).padStart(2, '0')}`,
);
opsNodes.forEach((name, i) => {
  object(
    2011 + i,
    name,
    'address',
    [`10.80.10.${11 + i}/32`],
    '生产运维工作站',
  );
});
object(
  2004,
  'OPS_SITE_A',
  'address-group',
  opsNodes.slice(0, 4),
  '一号运维站点',
  opsNodes.slice(0, 4),
);
object(
  2005,
  'OPS_SITE_B',
  'address-group',
  opsNodes.slice(4),
  '二号运维站点',
  opsNodes.slice(4),
);
object(
  2001,
  'OPS_CLIENTS',
  'address-group',
  ['OPS_SITE_A', 'OPS_SITE_B'],
  '生产运维工作站集合',
  ['OPS_SITE_A', 'OPS_SITE_B'],
);
object(
  2029,
  'OPS_BREAKGLASS',
  'address',
  ['10.80.10.11/32'],
  '紧急维护身份，与节点01同值',
);
const prodServers = Array.from(
  { length: 5 },
  (_, i) => `PROD_SERVER_${String(i + 1).padStart(2, '0')}`,
);
prodServers.forEach((name, i) => {
  object(2021 + i, name, 'address', [`10.90.20.${11 + i}/32`], '生产应用节点');
});
object(
  2002,
  'PROD_SERVER_POOL',
  'address-group',
  prodServers,
  '生产服务器池',
  prodServers,
);
const opsServices = [
  ['OPS_SSH', 'TCP/22'],
  ['OPS_RDP', 'TCP/3389'],
  ['OPS_HTTPS', 'TCP/443'],
  ['OPS_HTTPS_ALT', 'TCP/8443'],
  ['OPS_VNC', 'TCP/5900'],
  ['OPS_SNMP', 'UDP/161'],
  ['OPS_AGENT_PORTS', 'TCP/8000-8010'],
];
opsServices.forEach(([name, value], i) => {
  object(2031 + i, name, 'service', [value], '运维访问服务');
});
object(
  2003,
  'OPS_SERVICE_SET',
  'service-group',
  opsServices.map(([name]) => name),
  '运维服务组合',
  opsServices.map(([name]) => name),
);
object(2039, 'OPS_TLS_ALIAS', 'service', ['TCP/443'], '独立命名的HTTPS服务');

const appNetworks = Array.from(
  { length: 4 },
  (_, i) => `APP_SEGMENT_${20 + i}`,
);
appNetworks.forEach((name, i) => {
  object(2041 + i, name, 'address', [`10.80.${20 + i}.0/24`], '应用集群网段');
});
object(
  2040,
  'APP_SUBNETS',
  'address-group',
  appNetworks,
  '应用网段集合',
  appNetworks,
);
const dbNodes = Array.from(
  { length: 5 },
  (_, i) => `DATABASE_NODE_${String(i + 1).padStart(2, '0')}`,
);
dbNodes.forEach((name, i) => {
  object(2051 + i, name, 'address', [`10.90.30.${11 + i}/32`], '数据平台节点');
});
object(
  2050,
  'DATABASE_POOL',
  'address-group',
  dbNodes,
  '数据库节点集合',
  dbNodes,
);
const dbServices = [
  ['DB_MYSQL', 'TCP/3306'],
  ['DB_POSTGRES', 'TCP/5432'],
  ['DB_MSSQL', 'TCP/1433'],
  ['DB_REDIS', 'TCP/6379'],
];
dbServices.forEach(([name, value], i) => {
  object(2061 + i, name, 'service', [value], '数据库服务');
});
object(
  2060,
  'DATABASE_SERVICES',
  'service-group',
  dbServices.map(([name]) => name),
  '数据服务集合',
  dbServices.map(([name]) => name),
);
object(2071, 'DMZ_UPDATER_A', 'address', ['10.80.40.10/32'], '更新代理主节点');
object(
  2072,
  'DMZ_UPDATER_B',
  'address',
  ['10.80.40.11/32'],
  '更新代理备用节点',
);
object(
  2073,
  'DMZ_AUTO',
  'address-group',
  ['tag = update-client'],
  '按设备标签匹配的动态地址组',
  undefined,
  'dynamic',
);
object(
  2081,
  'VENDOR_UPDATES',
  'address',
  ['updates.example.net'],
  '厂商更新域名',
  undefined,
  'fqdn',
);
object(
  2082,
  'PACKAGE_REGISTRY',
  'address',
  ['registry.example.net'],
  '软件仓库域名',
  undefined,
  'fqdn',
);
object(
  2083,
  'VENDOR_STATUS',
  'address',
  ['status.example.net'],
  '厂商状态域名',
  undefined,
  'fqdn',
);
object(2091, 'UPDATE_HTTP', 'service', ['TCP/80'], '更新代理HTTP');
object(2092, 'UPDATE_HTTPS', 'service', ['TCP/443'], '更新代理HTTPS');
object(
  2093,
  'APPLICATION_DEFAULT',
  'service',
  ['application-default'],
  '端口由应用识别决定',
  undefined,
  'unresolved',
);

const catalog = new Map<string, CatalogSpec>(
  [...coreObjects, ...specs].map((entry) => [entry.name, entry]),
);

export function parseIPv4Range(
  raw: string,
): { start: number; end: number; prefix: number } | undefined {
  const text = raw.trim();
  const match =
    /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/u.exec(text);
  if (!match) return undefined;
  const octets = match.slice(1, 5).map(Number);
  if (octets.some((n) => n > 255)) return undefined;
  const prefix = match[5] === undefined ? 32 : Number(match[5]);
  if (prefix > 32) return undefined;
  const numeric = octets.reduce((n, octet) => n * 256 + octet, 0);
  const width = 2 ** (32 - prefix);
  const start = Math.floor(numeric / width) * width;
  return { start, end: start + width - 1, prefix };
}

export function parsePortRange(
  raw: string,
): { start: number; end: number } | undefined {
  const match = /^(\d{1,5})(?:\s*-\s*(\d{1,5}))?$/u.exec(raw.trim());
  if (!match) return undefined;
  const start = Number(match[1]);
  const end = Number(match[2] ?? match[1]);
  return start <= end && end <= 65535 ? { start, end } : undefined;
}

function valueKey(value: PolicyValue) {
  const range =
    value.kind === 'address' && value.resolution === 'exact'
      ? parseIPv4Range(value.value)
      : undefined;
  return range
    ? `address:exact:${range.start}/${range.prefix}`
    : `${value.kind}:${value.resolution}:${value.value.toLowerCase()}`;
}

/** Deduplicate only equal values, never erase the native object/path provenance. */
export function deduplicateValues(
  values: readonly PolicyValue[],
): PolicyValue[] {
  const byKey = new Map<string, PolicyValue>();
  for (const value of values) {
    const key = valueKey(value);
    const entry = byKey.get(key) ?? { ...value, key, origins: [] };
    for (const origin of value.origins) {
      if (
        !entry.origins.some(
          (existing) =>
            existing.path.join('→') === origin.path.join('→') &&
            existing.objectId === origin.objectId,
        )
      ) {
        entry.origins.push({
          ...origin,
          path: [...origin.path],
          pathIds: [...origin.pathIds],
        });
      }
    }
    byKey.set(key, entry);
  }
  return [...byKey.values()];
}

export function summarizeValues(values: readonly PolicyValue[], limit = 3) {
  const unique = deduplicateValues(values);
  const maximum = Math.max(0, Math.floor(limit));
  return {
    visible: unique.slice(0, maximum),
    hidden: Math.max(0, unique.length - maximum),
    total: unique.length,
  };
}

function resolveDefinition(
  name: string,
  field: PolicyField,
  parents: CatalogSpec[] = [],
): PolicyValue[] {
  const kind = field === 'service' ? 'service' : 'address';
  if (name.toLowerCase() === 'any')
    return [
      {
        key: `${kind}:any`,
        kind,
        value: 'ANY',
        resolution: 'any',
        origins: [],
      },
    ];
  const found = catalog.get(name);
  if (found?.members && !parents.some((item) => item.id === found.id)) {
    return found.members.flatMap((member) =>
      resolveDefinition(member, field, [...parents, found]),
    );
  }
  const path = [...parents, ...(found ? [found] : [])];
  const origin: ValueOrigin = {
    objectId: found?.id,
    objectName: name,
    path: path.length ? path.map((item) => item.name) : [name],
    pathIds: path.map((item) => item.id),
  };
  return (found?.values ?? [name]).map((raw) => {
    const service = /^(TCP|UDP)\/(\d+(?:-\d+)?)$/u.exec(raw);
    const ports = service ? parsePortRange(service[2]) : undefined;
    const resolution =
      found?.resolution ??
      (kind === 'address'
        ? parseIPv4Range(raw)
          ? 'exact'
          : 'unresolved'
        : service
          ? 'exact'
          : 'unresolved');
    return {
      key: `${kind}:${raw}`,
      kind,
      value: raw,
      resolution,
      ...(service && ports
        ? {
            protocol: service[1] as 'TCP' | 'UDP',
            portStart: ports.start,
            portEnd: ports.end,
          }
        : {}),
      origins: [origin],
    };
  });
}

const newRuleDefinitions: Array<
  PolicyRule & { definitions: Record<PolicyField, string[]>; owner: string }
> = [
  {
    id: 4201,
    position: 52,
    name: 'OPS-TO-PROD-SERVICES',
    from: 'OPS',
    to: 'PROD',
    source: 'OPS_CLIENTS, OPS_BREAKGLASS',
    destination: 'PROD_SERVER_POOL',
    service: 'OPS_SERVICE_SET, OPS_TLS_ALIAS',
    action: 'allow',
    status: 'enabled',
    log: true,
    owner: '基础设施运维组',
    definitions: {
      source: ['OPS_CLIENTS', 'OPS_BREAKGLASS'],
      destination: ['PROD_SERVER_POOL'],
      service: ['OPS_SERVICE_SET', 'OPS_TLS_ALIAS'],
    },
  },
  {
    id: 4202,
    position: 58,
    name: 'APP-TO-DATABASE-POOL',
    from: 'APP',
    to: 'DATABASE',
    source: 'APP_SUBNETS',
    destination: 'DATABASE_POOL',
    service: 'DATABASE_SERVICES',
    action: 'allow',
    status: 'enabled',
    log: true,
    owner: '数据平台组',
    definitions: {
      source: ['APP_SUBNETS'],
      destination: ['DATABASE_POOL'],
      service: ['DATABASE_SERVICES'],
    },
  },
  {
    id: 4203,
    position: 66,
    name: 'DMZ-TO-EXTERNAL-UPDATES',
    from: 'DMZ',
    to: 'UNTRUST',
    source: 'DMZ_UPDATER_A, DMZ_UPDATER_B, DMZ_AUTO',
    destination: 'VENDOR_UPDATES, PACKAGE_REGISTRY, VENDOR_STATUS',
    service: 'UPDATE_HTTP, UPDATE_HTTPS, APPLICATION_DEFAULT',
    action: 'allow',
    status: 'enabled',
    log: true,
    owner: '平台服务组',
    definitions: {
      source: ['DMZ_UPDATER_A', 'DMZ_UPDATER_B', 'DMZ_AUTO'],
      destination: ['VENDOR_UPDATES', 'PACKAGE_REGISTRY', 'VENDOR_STATUS'],
      service: ['UPDATE_HTTP', 'UPDATE_HTTPS', 'APPLICATION_DEFAULT'],
    },
  },
];
const serviceObjectByRule: Record<number, string> = {
  4101: 'MYSQL',
  4104: 'HTTPS',
  4108: 'PAY_SYNC',
};
export const ledgerRules: LedgerRule[] = [
  ...coreRules.map((rule) => ({
    ...rule,
    owner: '网络运维组',
    definitions: {
      source: [rule.source],
      destination: [rule.destination],
      service: [serviceObjectByRule[rule.id] ?? rule.service],
    },
  })),
  ...newRuleDefinitions,
]
  .sort((left, right) => left.position - right.position)
  .map((rule) => ({
    ...rule,
    fields: {
      source: deduplicateValues(
        rule.definitions.source.flatMap((name) =>
          resolveDefinition(name, 'source'),
        ),
      ),
      destination: deduplicateValues(
        rule.definitions.destination.flatMap((name) =>
          resolveDefinition(name, 'destination'),
        ),
      ),
      service: deduplicateValues(
        rule.definitions.service.flatMap((name) =>
          resolveDefinition(name, 'service'),
        ),
      ),
    },
  }));

export function getLedgerField(ruleId: number, field: PolicyField) {
  return ledgerRules.find((rule) => rule.id === ruleId)?.fields[field] ?? [];
}

export function getAdditionalRuleReferences(objectId: number): PolicyRule[] {
  if (!specs.some((entry) => entry.id === objectId)) return [];
  return ledgerRules.flatMap((rule) => {
    const relations = (
      Object.entries(rule.fields) as Array<[PolicyField, PolicyValue[]]>
    ).flatMap(([field, values]) =>
      values.flatMap((value) =>
        value.origins
          .filter((origin) => origin.pathIds.includes(objectId))
          .map((origin) => ({ field, origin })),
      ),
    );
    if (!relations.length) return [];
    const direct = relations.some(
      ({ origin }) => origin.pathIds[0] === objectId,
    );
    const group = relations.some(
      ({ origin }) => origin.pathIds[0] !== objectId,
    );
    return [
      {
        ...rule,
        reference:
          direct && group
            ? ('both' as const)
            : group
              ? ('group' as const)
              : ('direct' as const),
        paths: [
          ...new Set(
            relations.map(
              ({ field, origin }) =>
                `${fieldLabels[field]} → ${origin.path.join(' → ')}`,
            ),
          ),
        ],
      },
    ];
  });
}

export const fieldLabels: Record<PolicyField, string> = {
  source: '源地址',
  destination: '目的地址',
  service: '服务端口',
};
export const additionalCatalogObjects: FirewallObject[] = specs.map(
  ({ resolution: _resolution, ...entry }) => {
    const references = getAdditionalRuleReferences(entry.id);
    return {
      ...entry,
      references: {
        coverage: 'complete',
        securityPolicies: references.length,
        directPolicies: references.filter(
          (rule) => rule.reference === 'direct' || rule.reference === 'both',
        ).length,
        indirectPolicies: references.filter(
          (rule) => rule.reference === 'group' || rule.reference === 'both',
        ).length,
        natPolicies: 0,
        otherReferences: 0,
        parentGroups: specs.filter((parent) =>
          parent.members?.includes(entry.name),
        ).length,
      },
    };
  },
);

export type MatchMode = 'contains' | 'exact' | 'overlaps';
export type LedgerLookupKind = 'address' | 'service';
export type LedgerLookupState = {
  value: string;
  protocol: 'TCP' | 'UDP';
  field: 'both' | 'source' | 'destination';
  mode: MatchMode;
  includeAny: boolean;
  submitted: boolean;
};

export function defaultLedgerLookupState(
  kind: LedgerLookupKind,
): LedgerLookupState {
  return {
    value: kind === 'address' ? '10.80.10.11' : '3389',
    protocol: 'TCP',
    field: 'both',
    mode: 'contains',
    includeAny: false,
    submitted: false,
  };
}

/** Each ledger owns its query keys; drawer navigation keeps the full URL. */
export function readLedgerLookupState(
  params: URLSearchParams,
  kind: LedgerLookupKind,
): LedgerLookupState {
  const fallback = defaultLedgerLookupState(kind);
  const value = params.get(`${kind}Query`) ?? fallback.value;
  const mode = params.get(`${kind}Match`);
  const field = params.get(`${kind}Field`);
  return {
    value,
    protocol: params.get(`${kind}Protocol`) === 'UDP' ? 'UDP' : 'TCP',
    field: field === 'source' || field === 'destination' ? field : 'both',
    mode: mode === 'exact' || mode === 'overlaps' ? mode : 'contains',
    includeAny: params.get(`${kind}Any`) === '1',
    submitted:
      params.get(`${kind}Searched`) === '1' &&
      Boolean(
        kind === 'address' ? parseIPv4Range(value) : parsePortRange(value),
      ),
  };
}

export function ledgerLookupParams(
  kind: LedgerLookupKind,
  state: LedgerLookupState,
): Record<string, string | undefined> {
  return {
    [`${kind}Query`]: state.value,
    [`${kind}Protocol`]: kind === 'service' ? state.protocol : undefined,
    [`${kind}Field`]: kind === 'address' ? state.field : undefined,
    [`${kind}Match`]: state.mode,
    [`${kind}Any`]: state.includeAny ? '1' : undefined,
    [`${kind}Searched`]: state.submitted ? '1' : undefined,
  };
}

export type LedgerMatch = {
  rule: LedgerRule;
  field: PolicyField;
  value: PolicyValue;
  reason: string;
};
function rangesMatch(
  value: { start: number; end: number },
  query: { start: number; end: number },
  mode: MatchMode,
) {
  if (mode === 'exact')
    return value.start === query.start && value.end === query.end;
  if (mode === 'overlaps')
    return value.start <= query.end && query.start <= value.end;
  return value.start <= query.start && value.end >= query.end;
}
export function findAddressPolicies(
  query: string,
  options: {
    field: 'both' | 'source' | 'destination';
    mode: MatchMode;
    includeAny: boolean;
  },
): LedgerMatch[] {
  const range = parseIPv4Range(query);
  if (!range) return [];
  return ledgerRules.flatMap((rule) =>
    (['source', 'destination'] as const)
      .filter((field) => options.field === 'both' || options.field === field)
      .flatMap((field) =>
        rule.fields[field].flatMap((value) => {
          if (value.resolution === 'any')
            return options.includeAny
              ? [{ rule, field, value, reason: 'ANY 覆盖查询范围' }]
              : [];
          if (value.resolution !== 'exact') return [];
          const candidate = parseIPv4Range(value.value);
          if (!candidate || !rangesMatch(candidate, range, options.mode))
            return [];
          return [
            {
              rule,
              field,
              value,
              reason:
                candidate.start === range.start && candidate.end === range.end
                  ? '精确匹配'
                  : options.mode === 'overlaps'
                    ? '地址范围相交'
                    : '对象范围包含查询地址',
            },
          ];
        }),
      ),
  );
}
export function findServicePolicies(
  protocol: 'TCP' | 'UDP',
  query: string,
  options: { mode: MatchMode; includeAny: boolean },
): LedgerMatch[] {
  const range = parsePortRange(query);
  if (!range) return [];
  return ledgerRules.flatMap((rule) =>
    rule.fields.service.flatMap((value) => {
      if (value.resolution === 'any')
        return options.includeAny
          ? [
              {
                rule,
                field: 'service' as const,
                value,
                reason: 'ANY 覆盖查询服务',
              },
            ]
          : [];
      if (
        value.resolution !== 'exact' ||
        value.protocol !== protocol ||
        value.portStart === undefined ||
        value.portEnd === undefined
      )
        return [];
      if (
        !rangesMatch(
          { start: value.portStart, end: value.portEnd },
          range,
          options.mode,
        )
      )
        return [];
      return [
        {
          rule,
          field: 'service' as const,
          value,
          reason:
            value.portStart === range.start && value.portEnd === range.end
              ? '协议与端口精确匹配'
              : options.mode === 'overlaps'
                ? '协议相同、端口范围相交'
                : '协议相同、服务范围包含查询端口',
        },
      ];
    }),
  );
}
