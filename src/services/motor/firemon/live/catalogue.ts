import type {
  NatDetails,
  NetworkDetails,
  NetworkValue,
} from '../network-catalog';
import type {
  LedgerRule,
  PolicyField,
  PolicyValue,
  ValueOrigin,
} from '../policy-ledger';
import { deduplicateValues, parsePortRange } from '../policy-ledger';
import type { FirewallDevice, FirewallObject, PolicyRule } from '../types';
import { addressBounds, inlineServices, record, strings } from './operands';
import type {
  Appliance,
  Cluster,
  Instance,
  NativeObject,
  Snapshot,
} from './wire';

export { record, strings } from './operands';

export type Edge = {
  snapshotId: number;
  fromId: number;
  toId: number;
  role: string;
};
export type LiveDevice = FirewallDevice & {
  instance: Instance;
  cluster?: Cluster;
  appliances: Appliance[];
};
export let devices: LiveDevice[] = [];
export let objects: FirewallObject[] = [];
export let ledgerRules: LedgerRule[] = [];
export let records = new Map<number, NativeObject>();
export let outgoing = new Map<number, Edge[]>();
export let activeScope: {
  instanceId: number;
  snapshotId: number | null;
  device?: LiveDevice;
  snapshot?: Snapshot;
} = { instanceId: 0, snapshotId: null };
let referenceRules = new Map<number, PolicyRule[]>();
let incoming = new Map<number, Edge[]>();
let pathCache = new Map<number, PolicyRule[]>();
let networkDetails = new Map<number, NetworkDetails>();
let networksUsing = new Map<number, FirewallObject[]>();
const roleLabel: Record<string, string> = {
  active: '主用',
  standby: '备用',
  standalone: '单机',
};
export function memberRows(device?: LiveDevice) {
  if (!device) return [];
  const members = device.cluster?.members;
  if (!members?.length)
    return device
      ? [
          {
            id: String(device.instanceId),
            name: device.member,
            declared: '单机',
            observed: '不适用',
            source: !!device.snapshotId,
            result: device.collection,
            time: device.capturedAt,
          },
        ]
      : [];
  return members.map((m) => ({
    id: String(m.applianceId),
    name: m.name,
    declared: roleLabel[m.role] ?? m.role,
    observed: m.observedRole || 'unknown',
    source: m.instanceIds.includes(device.instanceId),
    result: m.instanceIds.includes(device.instanceId)
      ? device.collection
      : '未载入',
    time: m.observedAt || '—',
  }));
}
export function projectDevices(
  instances: Instance[],
  appliances: Appliance[],
  clusters: Cluster[],
): LiveDevice[] {
  return instances
    .filter((i) => !i.archivedAt)
    .map((i) => {
      const cluster = clusters.find((c) => c.id === i.clusterId),
        hardware = appliances.filter(
          (a) =>
            a.deviceId === i.deviceId ||
            (!!cluster && a.clusterId === cluster.id),
        ),
        local = hardware.find((a) => a.deviceId === i.deviceId);
      return {
        id: i.id,
        instanceId: i.id,
        name: i.name,
        vendor: i.vendor,
        model: local?.model || '—',
        location: i.deviceIp || '—',
        mode:
          cluster?.mode === 'ha' || (cluster?.members.length ?? 0) > 1
            ? '主备'
            : '单机',
        memberCount: cluster?.members.length || 1,
        member: i.deviceName || i.name,
        context: i.context || '默认',
        collection: i.basisUsable
          ? '已采集'
          : i.latestSnapshot
            ? '部分采集'
            : '待采集',
        consistency:
          cluster?.members.length && cluster.members.length > 1
            ? cluster.consistent === null
              ? '未知'
              : cluster.consistent
                ? '一致'
                : '有差异'
            : '不适用',
        snapshotId: i.currentSnapshotId ?? i.latestSnapshot?.id ?? null,
        capturedAt: i.snapshotAt || i.lastObservedAt || '—',
        instance: i,
        cluster,
        appliances: hardware,
      };
    });
}
export function getNetworkObject(id: number) {
  return objectIndex.get(id);
}
export function getNetworkDetails(id: number) {
  return networkDetails.get(id);
}
export function getNetworkRelations(id: number) {
  return networksUsing.get(id) ?? [];
}
export function getParentGroups(id: number) {
  return [...new Set((incoming.get(id) ?? []).map((e) => e.fromId))].flatMap(
    (key) => {
      const group = objectIndex.get(key);
      return group?.kind.endsWith('-group') ? [group] : [];
    },
  );
}
export function getGroupMember(id: number, name: string) {
  const group = objectIndex.get(id);
  return (outgoing.get(id) ?? [])
    .map((e) => objectIndex.get(e.toId))
    .find(
      (member) =>
        member?.name === name &&
        member.kind.replace('-group', '') === group?.kind.replace('-group', ''),
    );
}
export function getRuleReferences(id: number) {
  const cached = pathCache.get(id);
  if (cached) return cached;
  const references = referenceRules.get(id);
  if (!references?.length) return [];
  const paths = new Map<number, Set<string>>();
  const queue = [[id]];
  let incomplete = false,
    writes = 0;
  const roles: Record<string, string> = {
    source: '源地址',
    destination: '目的地址',
    service: '服务',
    from_zone: '源区域',
    to_zone: '目的区域',
    schedule: '时间表',
  };
  for (let i = 0; i < queue.length; i++) {
    const chain = queue[i];
    for (const edge of incoming.get(chain[chain.length - 1]) ?? []) {
      const parent = records.get(edge.fromId);
      if (!parent) continue;
      if (parent.kind.endsWith('_group')) {
        if (
          chain.includes(parent.id) ||
          chain.length >= 64 ||
          queue.length >= 1024
        ) {
          incomplete = true;
          continue;
        }
        queue.push([...chain, parent.id]);
      } else if (parent.kind === 'rule') {
        if (writes >= 256) {
          incomplete = true;
          continue;
        }
        const text = [
          parent.name,
          roles[edge.role] ?? edge.role,
          ...chain.toReversed().map((node) => records.get(node)?.name),
        ].join(' → ');
        const entries = paths.get(parent.id) ?? new Set();
        if (!entries.has(text)) {
          entries.add(text);
          writes++;
        }
        paths.set(parent.id, entries);
      }
    }
  }
  const result = references.map((rule) => ({
    ...rule,
    paths: [...(paths.get(rule.id) ?? [])],
    pathsIncomplete: incomplete,
  }));
  pathCache.set(id, result);
  return result;
}
export function getNetworkRuleReferences(id: number) {
  return getRuleReferences(id);
}
export function getNetworkNatReferences(id: number) {
  return getNetworkRelations(id).filter(
    (o) => o.kind === 'static-nat' || o.kind === 'dynamic-nat',
  );
}
let objectIndex = new Map<number, FirewallObject>();
const split = (s: string | undefined) =>
  (s || '').split(/,\s*/u).filter(Boolean);
const uiKinds = new Set([
  'address',
  'address-group',
  'service',
  'service-group',
  'zone',
  'interface',
  'route',
  'rule',
  'static-nat',
  'dynamic-nat',
]);
function objectView(o: NativeObject, snap: Snapshot): FirewallObject {
  const d = o.detail ?? {},
    kind = o.kind.replaceAll('_', '-') as FirewallObject['kind'];
  return {
    id: o.id,
    snapshotId: o.snapshotId,
    name: o.name,
    kind,
    scope: o.scope || activeScope.device?.context || '默认',
    values: kind.endsWith('-group')
      ? [
          ...strings(d.members),
          ...strings(d.entries),
          ...strings(d.filter),
          ...strings(d.invalid),
        ]
      : kind === 'interface'
        ? strings(d.addresses)
        : [...split(o.summary), ...strings(d.invalid)],
    description: String(d.description || ''),
    members:
      kind.endsWith('-group') && !d.filter ? strings(d.members) : undefined,
    references: {
      coverage: snap.complete ? 'complete' : 'partial',
      securityPolicies: 0,
      directPolicies: 0,
      indirectPolicies: 0,
      natPolicies: 0,
      parentGroups: 0,
      otherReferences: 0,
    },
  };
}
function fieldValues(
  names: string[],
  field: PolicyField,
  byName: Map<string, FirewallObject>,
  witness?: string[],
  negated = false,
  operands?: unknown,
): PolicyValue[] {
  const kind = field === 'service' ? 'service' : 'address';
  const inline = new Map<string, Record<string, unknown>>();
  for (const operand of Array.isArray(operands) ? operands : []) {
    const entry = record(record(operand).entry);
    for (const value of strings(entry)) inline.set(value, entry);
  }
  let remaining = 16384,
    hasExclusions = negated;
  const values: PolicyValue[] = [];
  const add = (
    v: string,
    origin: ValueOrigin,
    known?: PolicyValue['resolution'],
  ) => {
    const port =
      /^(tcp|udp)(?:\/(any|\d+(?:-\d+)?)(?:<-(?:any|\d+(?:-\d+)?))?)?$/iu.exec(
        v,
      );
    const ports =
      port &&
      (port[2] && port[2].toLowerCase() !== 'any'
        ? parsePortRange(port[2])
        : { start: 0, end: 65535 });
    const service =
      kind === 'service' &&
      (ports ||
        /^(?:icmp(?:v6)?(?:\/\d+(?:-\d+)?(?:\/\d+(?:-\d+)?)?)?|ip\/\d+(?:-\d+)?|gre|esp|ah|sctp)$/iu.test(
          v,
        ));
    const nativeProtocol = /^(?:\d{1,3})$/u.test(v) && Number(v) <= 255;
    const resolution =
      known ??
      (/^(?:any|all|ip)$/iu.test(v)
        ? 'any'
        : service ||
            (kind === 'service' && nativeProtocol) ||
            (kind === 'address' && addressBounds(v))
          ? 'exact'
          : 'unresolved');
    values.push({
      value: service ? v.toUpperCase() : v,
      key: `${kind}:${v}`,
      kind,
      resolution,
      origins: [origin],
      ...(ports && port
        ? {
            protocol: port[1].toUpperCase() as 'TCP' | 'UDP',
            portStart: ports.start,
            portEnd: ports.end,
          }
        : {}),
    });
  };
  const root: ValueOrigin = {
    objectName: '快照解析结果',
    path: [],
    pathIds: [],
  };
  function visit(name: string, path: FirewallObject[]) {
    const entry = path.length === 0 ? inline.get(name) : undefined;
    const obj = entry ? undefined : byName.get(`${kind}/${name}`);
    const next = obj ? [...path, obj] : path;
    const origin = {
      objectId: obj?.id,
      objectName: name,
      path: next.length ? next.map((p) => p.name) : [name],
      pathIds: next.map((p) => p.id),
    };
    if (--remaining < 0) {
      if (remaining === -1) add('组路径超过解析上限', origin, 'unresolved');
      return;
    }
    if (!obj) {
      if (entry?.exclude) hasExclusions = true;
      add(name, origin, entry?.kind === 'fqdn' ? 'fqdn' : undefined);
      return;
    }
    if (path.some((x) => x.id === obj.id) || path.length >= 64) {
      add(name, origin, 'unresolved');
      return;
    }
    const d = records.get(obj.id)?.detail ?? {};
    const invalid = strings(d.invalid);
    const entries = Array.isArray(d.entries) ? d.entries : [];
    const group = obj.kind.endsWith('-group');
    if (group)
      for (const child of obj.members ?? []) {
        visit(child, next);
        if (remaining < 0) break;
      }
    if (kind === 'address') {
      for (const entry of entries) {
        const recordEntry = record(entry);
        if (recordEntry.exclude) hasExclusions = true;
        for (const raw of strings(entry))
          add(raw, origin, recordEntry.kind === 'fqdn' ? 'fqdn' : undefined);
      }
      if (d.filter) add(String(d.filter), origin, 'dynamic');
    } else if (!group) {
      for (const v of split(records.get(obj.id)?.summary)) add(v, origin);
    }
    for (const bad of invalid) add(bad, origin, 'unresolved');
    if (kind === 'address' && !group && !entries.length)
      for (const v of split(records.get(obj.id)?.summary)) add(v, origin);
    if (
      group &&
      !obj.members?.length &&
      !entries.length &&
      !d.filter &&
      !invalid.length
    )
      add(obj.name, origin, 'unresolved');
  }
  if (!negated)
    for (const name of names) {
      visit(name, []);
      if (remaining < 0) break;
    }
  if (hasExclusions) {
    values.splice(0);
    if (!witness?.length)
      add((negated ? 'NOT ' : '') + names.join(', '), root, 'unresolved');
  }
  if (
    !values.length ||
    (witness?.length && values.some((v) => v.resolution === 'unresolved'))
  ) {
    for (const v of witness ?? [])
      add(v, root, v === 'none' ? 'unresolved' : undefined);
  }
  return deduplicateValues(values);
}

function ledger(
  o: NativeObject,
  byName: Map<string, FirewallObject>,
): LedgerRule {
  const d = o.detail ?? {},
    e = o.evidence;
  const source = strings(d.source),
    destination = strings(d.destination);
  const service = [
    ...strings(d.services),
    ...inlineServices(d.service_entries),
  ];
  if (d.default_ports) service.push('application-default');
  // Empty operands have explicit ANY semantics in the SDK's SecurityRuleSpec.
  if (typeof d.action === 'string' && !d.incomplete) {
    if (!source.length) source.push('any');
    if (!destination.length) destination.push('any');
    if (!service.length) service.push('any');
  }
  const definition = (values: string[], negate: unknown) =>
    negate
      ? [`NOT (${(values.length ? values : ['any']).join(', ')})`]
      : values;
  const definitions = {
    source: definition(source, d.negate_source),
    destination: definition(destination, d.negate_destination),
    service,
  };
  const logging = record(d.logging);
  const logEvidence = [
    logging.start && '会话开始',
    logging.end && '会话结束',
    logging.deny && '拒绝流量',
    logging.forward && `转发 ${logging.forward}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const evidenceStatus =
    e?.resolution === 'exact' ||
    e?.resolution === 'conditional' ||
    e?.resolution === 'unresolved'
      ? e.resolution
      : 'unavailable';
  const evidenceNotes: string[] = [];
  if (e?.resolution === 'native-only')
    evidenceNotes.push(
      '此版本保留了旧解析器的配置原文。重新导入该配置后可核对当前模型的匹配范围。',
    );
  if (evidenceStatus === 'conditional')
    evidenceNotes.push('仅部分范围可确认或需满足附加条件');
  if (evidenceStatus === 'unresolved')
    evidenceNotes.push('当前快照无法确认完整匹配范围');
  if (evidenceStatus === 'unavailable')
    evidenceNotes.push('当前未提供策略匹配范围的解析依据');
  if (d.incomplete) evidenceNotes.push(String(d.incomplete));
  if (d.schedule) evidenceNotes.push(`时间表 ${String(d.schedule)}`);
  if (Object.keys(record(d.window)).length)
    evidenceNotes.push(`生效窗口 ${JSON.stringify(d.window)}`);
  if (d.scope) evidenceNotes.push(`区域关系 ${String(d.scope)}`);
  for (const raw of Array.isArray(d.conditions) ? d.conditions : []) {
    const c = record(raw);
    evidenceNotes.push(
      [c.kind, ...strings(c.values), c.raw].filter(Boolean).join(' '),
    );
  }
  return {
    id: o.id,
    position: o.position + 1,
    name: o.name,
    from: strings(d.from).join(', ') || (d.action ? '任意区域' : '—'),
    to: strings(d.to).join(', ') || (d.action ? '任意区域' : '—'),
    source: definitions.source.join(', '),
    destination: definitions.destination.join(', '),
    service: service.join(', '),
    action: d.action === 'permit' || d.action === 'allow' ? 'allow' : 'deny',
    actionKnown: ['permit', 'allow', 'deny'].includes(String(d.action)),
    status: o.disabled ? 'disabled' : 'enabled',
    log: !!(logging.start || logging.end || logging.deny),
    logEvidence: logEvidence || (o.detail ? '未启用' : '未提供'),
    owner: '',
    definitions,
    evidenceStatus,
    evidenceNotes,
    fields: {
      source: fieldValues(
        source,
        'source',
        byName,
        e?.sources,
        !!d.negate_source,
        d.source,
      ),
      destination: fieldValues(
        destination,
        'destination',
        byName,
        e?.destinations,
        !!d.negate_destination,
        d.destination,
      ),
      service: fieldValues(service, 'service', byName, split(e?.services)),
    },
  };
}
function graph(
  o: FirewallObject,
  byName: Map<string, number>,
  raw: NativeObject,
): NetworkDetails | undefined {
  const d = raw.detail ?? {},
    str = (key: string) => String(d[key] ?? ''),
    named = (kind: string, value: unknown) =>
      byName.get(`${kind}/${strings(value)[0]}`) ?? 0;
  const relatedIds = [
    ...new Set((outgoing.get(o.id) ?? []).map((e) => e.toId)),
  ];
  const base = {
    objectId: o.id,
    nativeType: String(d.mode ?? raw.kind),
    relatedIds,
  };
  const stateSource = 'configuration' as const;
  if (o.kind === 'interface')
    return {
      ...base,
      kind: o.kind,
      stateSource,
      addresses: strings(d.addresses),
      zoneId: named('zone', d.zone),
      virtualRouter: str('virtual_router'),
      enabled: typeof d.disabled === 'boolean' ? !d.disabled : undefined,
      mtu: d.mtu === undefined ? undefined : Number(d.mtu),
    };
  if (o.kind === 'route')
    return {
      ...base,
      kind: o.kind,
      stateSource,
      prefix: str('destination'),
      nextHop: d.discard
        ? '丢弃'
        : d.next_virtual_router
          ? `虚拟路由器 ${d.next_virtual_router}`
          : str('next_hop'),
      interfaceId: named('interface', d.interface),
      virtualRouter: str('virtual_router'),
      metric: d.metric === undefined ? undefined : Number(d.metric),
      enabled: typeof d.disabled === 'boolean' ? !d.disabled : undefined,
    };
  if (o.kind === 'zone') {
    const ports = [...records.values()].filter(
      (n) => n.kind === 'interface' && n.detail?.zone === o.name,
    );
    return {
      ...base,
      kind: o.kind,
      interfaceIds: ports.map((n) => n.id),
      networks: split(raw.summary),
      protectionProfile: str('protection_profile') || '—',
    };
  }
  if (o.kind !== 'dynamic-nat' && o.kind !== 'static-nat') return;
  const operand = (
    v: unknown,
    kind: 'address' | 'service' | 'zone' = 'address',
  ): NetworkValue[] =>
    strings(v).map((value) => ({
      value,
      objectId: byName.get(`${kind}/${value}`),
    }));
  const srcTranslation = record(d.translated_source),
    dstTranslation = record(d.translated_destination);
  const translation = (t: Record<string, unknown>) =>
    t.mode === 'interface'
      ? [
          {
            value: `接口地址${t.interface ? ` · ${t.interface}` : ''}`,
            objectId: named('interface', t.interface) || undefined,
          },
          ...operand(t.interface_address_object),
          ...operand(t.addresses),
        ]
      : operand(t.addresses);
  const modeActive = (m: unknown) => m === 'address' || m === 'interface';
  const isStatic = o.kind === 'static-nat',
    inbound = isStatic && d.inbound_only === true;
  const usesSrc = isStatic ? !inbound : modeActive(srcTranslation.mode);
  const usesDst = isStatic
    ? inbound
    : modeActive(dstTranslation.mode) || Number(dstTranslation.port) > 0;
  const directions: NatDetails['translationDirection'] =
    usesSrc && usesDst
      ? 'both'
      : usesSrc
        ? 'source'
        : usesDst
          ? 'destination'
          : srcTranslation.mode === 'none' || dstTranslation.mode === 'none'
            ? 'none'
            : 'unknown';
  const fromZones = operand(inbound ? d.zones : d.from, 'zone');
  const toZones = operand(inbound ? undefined : (d.to ?? d.zones), 'zone');
  const modes: Record<string, string> = {
    address: '地址转换',
    interface: '接口地址',
    none: '保持原地址',
  };
  const label = isStatic
    ? inbound
      ? '静态入站映射'
      : '静态双向映射'
    : [
        srcTranslation.mode &&
          `源 ${modes[String(srcTranslation.mode)] ?? String(srcTranslation.mode)}`,
        dstTranslation.mode &&
          `目的 ${modes[String(dstTranslation.mode)] ?? String(dstTranslation.mode)}`,
        srcTranslation.port_translation && 'PAT',
        srcTranslation.static_ip && '静态 IP',
      ]
        .filter(Boolean)
        .join(' · ');
  return {
    ...base,
    kind: o.kind,
    position:
      typeof d.precedence === 'number' && d.precedence > 0
        ? d.precedence
        : raw.position + 1,
    fromZones,
    toZones,
    fromZoneId: fromZones[0]?.objectId ?? 0,
    toZoneId: toZones[0]?.objectId ?? 0,
    interfaceId: named('interface', d.egress),
    source: isStatic ? (inbound ? [] : operand(d.real)) : operand(d.source),
    destination: isStatic
      ? inbound
        ? operand(d.mapped)
        : []
      : operand(d.destination),
    service: operand(d.services, 'service'),
    translatedSource: isStatic
      ? inbound
        ? []
        : operand(d.mapped)
      : translation(srcTranslation),
    translatedDestination: isStatic
      ? inbound
        ? operand(d.real)
        : []
      : translation(dstTranslation),
    translatedService:
      Number(dstTranslation.port) > 0
        ? [{ value: String(dstTranslation.port) }]
        : [],
    translationDirection: directions,
    translationLabel: label || '转换方式未提供',
    reverseMapping:
      isStatic && !inbound
        ? `入站目的地址 ${strings(d.mapped).join(', ')} → ${strings(d.real).join(', ')}`
        : undefined,
    bidirectional: isStatic && !inbound,
    enabled: !raw.disabled,
    conditions: (Array.isArray(d.conditions) ? d.conditions : []).map((x) =>
      JSON.stringify(x),
    ),
  };
}
export type CatalogueData = {
  snapshot: Snapshot;
  rows: NativeObject[];
  edges: Edge[];
};
export function installCatalogue(
  nextDevices: LiveDevice[],
  instanceId: number,
  data?: CatalogueData,
) {
  if (data && data.snapshot.instanceId !== instanceId) data = undefined;
  devices = nextDevices;
  activeScope = {
    instanceId,
    snapshotId: data?.snapshot.id ?? null,
    device: devices.find((d) => d.instanceId === instanceId),
    snapshot: data?.snapshot,
  };
  const rows =
    data?.snapshot.instanceId === instanceId
      ? data.rows.filter((o) => o.snapshotId === data.snapshot.id)
      : [];
  records = new Map(rows.map((o) => [o.id, o]));
  const edges = (data?.edges ?? []).filter(
    (e) => e.snapshotId === data?.snapshot.id,
  );
  objects = data
    ? rows
        .filter((o) => uiKinds.has(o.kind.replaceAll('_', '-')))
        .map((o) => objectView(o, data.snapshot))
    : [];
  objectIndex = new Map(objects.map((o) => [o.id, o]));
  const byName = new Map(
    objects.map((o) => [
      `${o.kind.replace('-group', '')}/${records.get(o.id)?.nativeId}`,
      o,
    ]),
  );
  ledgerRules = rows
    .filter((o) => o.kind === 'rule')
    .map((o) => ledger(o, byName));
  const ids = new Map([...byName.entries()].map(([key, o]) => [key, o.id]));
  const relations = new Map(
    edges.map((e) => [`${e.fromId}/${e.toId}/${e.role}`, e]),
  );
  const link = (
    o: NativeObject,
    kind: string,
    names: unknown,
    role: string,
  ) => {
    for (const name of strings(names)) {
      const dest = ids.get(`${kind}/${name}`);
      if (dest !== undefined && dest !== o.id)
        relations.set(`${o.id}/${dest}/${role}`, {
          snapshotId: o.snapshotId,
          fromId: o.id,
          toId: dest,
          role,
        });
    }
  };
  for (const o of rows) {
    const d = o.detail ?? {};
    if (o.kind === 'interface') link(o, 'zone', d.zone, 'zone');
    if (o.kind === 'route' || o.kind === 'policy_route')
      link(o, 'interface', d.interface, 'interface');
    if (o.kind === 'static_nat' || o.kind === 'dynamic_nat') {
      link(o, 'zone', d.inbound_only ? d.zones : d.from, 'from_zone');
      link(
        o,
        'zone',
        d.inbound_only ? undefined : (d.to ?? d.zones),
        'to_zone',
      );
      link(o, 'interface', d.egress, 'egress');
      const translation = record(d.translated_source);
      link(o, 'interface', translation.interface, 'translation_interface');
      link(
        o,
        'address',
        translation.interface_address_object,
        'translation_address',
      );
    }
    if (o.kind === 'rule_binding') {
      link(o, 'zone', d.zone, 'zone');
      link(o, 'interface', d.interface, 'interface');
    }
  }
  const links = [...relations.values()];
  outgoing = Map.groupBy(links, (e) => e.fromId);
  const counts = new Map<string, number>();
  for (const o of rows) counts.set(o.kind, (counts.get(o.kind) ?? 0) + 1);
  const incompleteGraph =
    !data?.snapshot.complete ||
    !!data.snapshot.diagnosticCount ||
    links.some((e) => !records.has(e.fromId) || !records.has(e.toId)) ||
    Object.entries(data?.snapshot.objectCounts ?? {}).some(
      ([kind, n]) => n !== (counts.get(kind) ?? 0),
    ) ||
    rows.some(
      (o) =>
        Boolean(o.detail?.filter) || Boolean(strings(o.detail?.invalid).length),
    );
  networkDetails = new Map(
    objects.flatMap((o) => {
      const raw = records.get(o.id);
      const detail = raw && graph(o, ids, raw);
      return detail ? [[o.id, detail] as const] : [];
    }),
  );
  const parents = Map.groupBy(links, (e) => e.toId),
    ruleIndex = new Map(ledgerRules.map((r) => [r.id, r]));
  incoming = parents;
  pathCache = new Map();
  networksUsing = new Map();
  referenceRules = new Map();
  for (const obj of objects) {
    const visited = new Set<number>([obj.id]),
      queue = [obj.id],
      direct = new Set<number>(),
      indirect = new Set<number>(),
      natUsers = new Set<number>(),
      linked = new Set<number>((outgoing.get(obj.id) ?? []).map((e) => e.toId));
    for (let j = 0; j < queue.length; j++)
      for (const e of parents.get(queue[j]) ?? []) {
        linked.add(e.fromId);
        const p = objectIndex.get(e.fromId);
        if (!p) continue;
        if (p.kind.endsWith('-nat')) natUsers.add(p.id);
        if (p.kind === 'rule') (j ? indirect : direct).add(p.id);
        if (p.kind.endsWith('-group') && !visited.has(p.id)) {
          visited.add(p.id);
          queue.push(p.id);
        }
      }
    linked.delete(obj.id);
    const union = new Set([...direct, ...indirect]);
    referenceRules.set(
      obj.id,
      [...union].flatMap((id) => {
        const r = ruleIndex.get(id);
        return r
          ? [
              {
                ...r,
                reference: direct.has(id)
                  ? indirect.has(id)
                    ? ('both' as const)
                    : ('direct' as const)
                  : ('group' as const),
              },
            ]
          : [];
      }),
    );
    const rel = [...linked].flatMap((id) => {
      const x = objectIndex.get(id);
      return x ? [x] : [];
    });
    networksUsing.set(obj.id, rel);
    Object.assign(obj.references, {
      coverage: incompleteGraph ? 'partial' : 'complete',
      reason: incompleteGraph
        ? '当前快照的静态配置关系存在未解析项，计数为已知下限。'
        : undefined,
      otherReferences: linked.size,
      securityPolicies: union.size,
      directPolicies: direct.size,
      indirectPolicies: indirect.size,
      natPolicies: natUsers.size,
      parentGroups: new Set(
        (parents.get(obj.id) ?? [])
          .filter((e) => objectIndex.get(e.fromId)?.kind.endsWith('-group'))
          .map((e) => e.fromId),
      ).size,
    });
  }
}
