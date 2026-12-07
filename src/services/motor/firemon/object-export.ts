/** CSV view of one authorized, committed object query. No browser APIs or writes. */

import { activeScope, devices, records } from './live/catalogue';
import {
  getNetworkDetails,
  getNetworkObject,
  type NatDetails,
  type NetworkValue,
} from './network-catalog';
import { getObjectCatalogMatches, objectTypes } from './object-catalog';
import {
  ledgerRules,
  type PolicyField,
  type PolicyValue,
  policyAction,
} from './policy-ledger';
import type { FirewallDevice, FirewallObject, ReferenceSummary } from './types';

export type ObjectExportQuery = {
  instanceId: number;
  snapshotId: number | null;
  context?: string;
  kind: FirewallObject['kind'];
  keyword?: string;
  scope?: string;
};
export type CsvCell = string | number | boolean | null | undefined;
type CsvRecord = Record<string, CsvCell>;
export type ObjectExportSelection =
  | { status: 'ready'; device: FirewallDevice; objects: FirewallObject[] }
  | { status: 'invalid-scope' | 'unavailable' | 'empty'; reason: string };

const identityColumns = ['对象名称', '配置位置'];
const contextColumns = ['说明', '防火墙', '策略上下文', '快照 ID'];
const basicKinds = ['address', 'address-group', 'service', 'service-group'];
function referenceColumns(kind: FirewallObject['kind']): string[] {
  if (basicKinds.includes(kind))
    return [
      '安全策略引用数（唯一）',
      'NAT 引用数',
      '直接上级组数',
      '已知配置关联数',
      '引用覆盖度',
    ];
  if (kind === 'zone')
    return [
      '安全策略引用数（唯一）',
      'NAT 引用数',
      '已知配置关联数',
      '引用覆盖度',
    ];
  if (kind === 'interface')
    return ['NAT 引用数', '已知配置关联数', '引用覆盖度'];
  if (kind === 'route') return ['已知配置关联数', '引用覆盖度'];
  // Policies carry their resolution evidence; NAT carries its full relation list.
  return kind === 'rule' ? [] : ['引用覆盖度'];
}
const natColumns = [
  '原生顺序',
  '原生 NAT 类型',
  '转换方向',
  '转换模式',
  '源区域',
  '目的区域',
  '出接口',
  '匹配源地址（完整）',
  '匹配目的地址（完整）',
  '匹配服务（完整）',
  '转换后源地址（完整）',
  '转换后目的地址（完整）',
  '转换后服务（完整）',
  '转换后区域',
  '双向转换',
  '反向转换',
  '附加条件',
  '配置状态',
  '关联对象（完整）',
];
const kindColumns: Record<FirewallObject['kind'], string[]> = {
  address: ['地址定义（完整）'],
  'address-group': ['组定义 / 匹配条件（完整）', '直接成员（完整）'],
  service: ['协议 / 端口定义（完整）'],
  'service-group': ['服务组定义（完整）', '直接成员（完整）'],
  zone: [
    '区域类型',
    '成员接口（完整）',
    '区域配置网段（完整）',
    '区域保护配置',
  ],
  interface: [
    '接口类型',
    '接口地址（完整）',
    '安全区域',
    '虚拟路由器',
    'VLAN',
    'MTU',
    '配置状态',
  ],
  route: [
    '路由类型',
    '目的前缀',
    '下一跳',
    '出接口',
    '虚拟路由器',
    'Metric',
    '配置状态',
  ],
  rule: [
    '原生顺序',
    '源区域',
    '目的区域',
    '源对象 / 定义（完整）',
    '源地址（完整）',
    '目的对象 / 定义（完整）',
    '目的地址（完整）',
    '服务对象 / 定义（完整）',
    '服务 / 端口（完整）',
    '解析证据说明',
    '动作',
    '规则状态',
    '日志',
    '负责人',
  ],
  'static-nat': natColumns,
  'dynamic-nat': natColumns,
};
const coverageLabels: Record<ReferenceSummary['coverage'], string> = {
  complete: '完整',
  partial: '部分',
  unknown: '未知',
  restricted: '受限',
};
const resolutionLabels: Record<PolicyValue['resolution'], string> = {
  exact: '精确解析',
  any: 'ANY 语义',
  fqdn: 'FQDN，运行解析值未采集',
  dynamic: '动态匹配，运行成员未采集',
  unresolved: '未解析',
};

export function getObjectExportSelection(
  query: ObjectExportQuery,
): ObjectExportSelection {
  const device = devices.find((entry) => entry.instanceId === query.instanceId);
  if (
    !Number.isSafeInteger(query.instanceId) ||
    !device ||
    !Number.isSafeInteger(query.snapshotId) ||
    query.snapshotId === null ||
    query.snapshotId !== activeScope.snapshotId ||
    (query.context !== undefined && query.context !== device.context) ||
    !objectTypes.some((type) => type.value === query.kind)
  )
    return { status: 'invalid-scope', reason: '当前设备或快照无效，无法导出' };
  if (query.instanceId !== activeScope.instanceId)
    return { status: 'unavailable', reason: '当前快照没有可导出的对象证据' };
  const objects = getObjectCatalogMatches(query);
  if (objects.length === 0)
    return { status: 'empty', reason: '当前筛选没有匹配对象' };
  return { status: 'ready', device, objects };
}

/** Quote every cell. Formula prefixes remain text, including whitespace/control bypasses. */
export function csvCell(value: CsvCell): string {
  const text = value === null || value === undefined ? '' : String(value);
  let start = 0;
  while (start < text.length) {
    const code = text.charCodeAt(start);
    if (/\s/u.test(text[start]) || code <= 31 || code === 127) start += 1;
    else break;
  }
  const unsafe =
    ['=', '+', '-', '@'].includes(text[start] ?? '') ||
    ['\t', '\r', '\n'].includes(text[0] ?? '');
  const safe = unsafe ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function encodeCsv(
  headers: readonly string[],
  rows: readonly (readonly CsvCell[])[],
): string {
  if (rows.some((row) => row.length !== headers.length))
    throw new Error('CSV 列数量不一致');
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

function exportTimestamp(date: Date) {
  if (!Number.isFinite(date.getTime())) throw new Error('导出时间无效');
  // Asia/Shanghai uses UTC+08:00 for the supported contemporary snapshot dates.
  return new Date(date.getTime() + 8 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
}

function filenamePart(value: string, limit = 32) {
  return (
    value
      .normalize('NFKC')
      .replace(/[^\p{L}\p{N}._-]+/gu, '-')
      .replace(/^[.-]+|[.-]+$/gu, '')
      .slice(0, limit) || '未命名'
  );
}

function objectName(id: number | undefined): string {
  if (!id) return '未提供';
  const object = getNetworkObject(id);
  return object?.name ?? records.get(id)?.name ?? `未解析对象 #${id}`;
}
const lines = (values: readonly string[]) => values.join('\n');
const networkValues = (values: readonly NetworkValue[]) =>
  lines(values.map((value) => value.value));

function referenceRecord(object: FirewallObject): CsvRecord {
  const refs = object.references;
  const applicable = basicKinds.includes(object.kind) || object.kind === 'zone';
  const unknown = refs.coverage === 'unknown' || refs.securityPolicies === null;
  const restricted = refs.coverage === 'restricted';
  const count = (value: number | null) =>
    restricted
      ? '受限'
      : unknown || value === null
        ? '未知'
        : refs.coverage === 'partial'
          ? `≥ ${value}`
          : value;
  return {
    '安全策略引用数（唯一）': applicable
      ? count(refs.securityPolicies)
      : '不适用',
    'NAT 引用数': count(refs.natPolicies),
    直接上级组数:
      applicable && object.kind !== 'zone'
        ? count(refs.parentGroups)
        : '不适用',
    已知配置关联数: count(refs.otherReferences),
    引用覆盖度: applicable
      ? [
          coverageLabels[refs.coverage],
          refs.coverage !== 'complete' ? refs.reason : undefined,
        ]
          .filter(Boolean)
          .join('；')
      : '仅静态配置关联；不推断安全策略引用',
  };
}

function natRecord(detail: NatDetails): CsvRecord {
  return {
    原生顺序: detail.position,
    '原生 NAT 类型': detail.nativeType,
    转换方向: {
      source: '源转换',
      destination: '目的转换',
      both: '源与目的转换',
      none: '无转换',
      unknown: '未确定',
    }[detail.translationDirection],
    转换模式: detail.translationLabel,
    源区域: detail.fromZones
      ? networkValues(detail.fromZones) || '任意区域'
      : objectName(detail.fromZoneId),
    目的区域: detail.toZones
      ? networkValues(detail.toZones) || '任意区域'
      : objectName(detail.toZoneId),
    出接口: objectName(detail.interfaceId),
    '匹配源地址（完整）': networkValues(detail.source),
    '匹配目的地址（完整）': networkValues(detail.destination),
    '匹配服务（完整）': networkValues(detail.service),
    '转换后源地址（完整）': networkValues(detail.translatedSource),
    '转换后目的地址（完整）': networkValues(detail.translatedDestination),
    '转换后服务（完整）': networkValues(detail.translatedService),
    转换后区域: objectName(detail.translatedZoneId),
    双向转换: detail.bidirectional ? '是' : '否',
    反向转换: detail.reverseMapping,
    配置状态:
      detail.enabled === undefined
        ? '未提供'
        : detail.enabled
          ? '配置启用'
          : '配置停用',
    '关联对象（完整）': lines(detail.relatedIds.map(objectName)),
    附加条件: lines(detail.conditions ?? []),
  };
}

function dedicatedRecord(object: FirewallObject): CsvRecord {
  if (object.kind === 'address')
    return { '地址定义（完整）': lines(object.values) };
  if (object.kind === 'service')
    return { '协议 / 端口定义（完整）': lines(object.values) };
  if (object.kind === 'address-group')
    return {
      '组定义 / 匹配条件（完整）': lines(object.values),
      '直接成员（完整）': object.members
        ? lines(object.members)
        : '动态 / 非静态定义；运行成员未采集',
    };
  if (object.kind === 'service-group')
    return {
      '服务组定义（完整）': lines(object.values),
      '直接成员（完整）': object.members
        ? lines(object.members)
        : '未提供直接成员',
    };
  if (object.kind === 'rule') {
    const rule = ledgerRules.find((entry) => entry.id === object.id);
    if (!rule) throw new Error(`策略 ${object.name} 的配置明细尚未载入`);
    const labels: Record<PolicyField, string> = {
      source: '源地址',
      destination: '目的地址',
      service: '服务',
    };
    const notes = (['source', 'destination', 'service'] as const).flatMap(
      (field) =>
        rule.fields[field].length === 0
          ? [`${labels[field]}：未提供`]
          : rule.fields[field]
              .filter((value) => value.resolution !== 'exact')
              .map(
                (value) =>
                  `${labels[field]} ${value.value}：${resolutionLabels[value.resolution]}`,
              ),
    );
    return {
      原生顺序: rule.position,
      源区域: rule.from,
      目的区域: rule.to,
      '源对象 / 定义（完整）': lines(rule.definitions.source),
      '源地址（完整）': lines(rule.fields.source.map((value) => value.value)),
      '目的对象 / 定义（完整）': lines(rule.definitions.destination),
      '目的地址（完整）': lines(
        rule.fields.destination.map((value) => value.value),
      ),
      '服务对象 / 定义（完整）': lines(rule.definitions.service),
      '服务 / 端口（完整）': lines(
        rule.fields.service.map((value) => value.value),
      ),
      解析证据说明:
        [...(rule.evidenceNotes ?? []), ...notes].join('\n') ||
        (rule.evidenceStatus === 'exact'
          ? '当前字段全部精确解析'
          : '匹配依据未提供'),
      动作: policyAction(rule).label,
      规则状态: rule.status === 'enabled' ? '启用' : '停用',
      日志: rule.logEvidence ?? (rule.log ? '已开启' : '未启用'),
      负责人: rule.owner || '未提供',
    };
  }
  const detail = getNetworkDetails(object.id);
  if (!detail || detail.kind !== object.kind)
    throw new Error(`对象 ${object.name} 的类型明细尚未载入`);
  if (detail.kind === 'zone')
    return {
      区域类型: detail.nativeType,
      '成员接口（完整）': lines(detail.interfaceIds.map(objectName)),
      '区域配置网段（完整）': lines(detail.networks),
      区域保护配置: detail.protectionProfile,
    };
  if (detail.kind === 'interface')
    return {
      接口类型: detail.nativeType,
      '接口地址（完整）': lines(detail.addresses),
      安全区域: objectName(detail.zoneId),
      虚拟路由器: detail.virtualRouter,
      VLAN: detail.vlan ?? '未提供',
      MTU: detail.mtu,
      配置状态:
        detail.enabled === undefined
          ? '未提供'
          : detail.enabled
            ? '配置启用'
            : '配置停用',
    };
  if (detail.kind === 'route')
    return {
      路由类型: detail.nativeType,
      目的前缀: detail.prefix,
      下一跳: detail.nextHop,
      出接口: objectName(detail.interfaceId),
      虚拟路由器: detail.virtualRouter,
      Metric: detail.metric,
      配置状态:
        detail.enabled === undefined
          ? '未提供'
          : detail.enabled
            ? '配置启用'
            : '配置停用',
    };
  return natRecord(detail);
}

export function buildObjectCatalogExport(
  query: ObjectExportQuery,
  options: { canRead: boolean; exportedAt?: Date },
) {
  if (!options.canRead) throw new Error('没有当前对象清单的读取权限');
  const selection = getObjectExportSelection(query);
  if (selection.status !== 'ready') throw new Error(selection.reason);
  const { device, objects } = selection;
  const exportedAt = exportTimestamp(options.exportedAt ?? new Date());
  const label =
    objectTypes.find((type) => type.value === query.kind)?.label ?? query.kind;
  const headers = [
    ...identityColumns,
    ...kindColumns[query.kind],
    ...referenceColumns(query.kind),
    ...contextColumns,
  ];
  const records = objects.map((object): CsvRecord => {
    return {
      对象名称: object.name,
      配置位置: object.scope,
      ...dedicatedRecord(object),
      ...referenceRecord(object),
      说明: object.description,
      防火墙: device.name,
      策略上下文: device.context,
      '快照 ID': object.snapshotId,
    };
  });
  return {
    count: records.length,
    headers,
    records,
    text: encodeCsv(
      headers,
      records.map((record) => headers.map((header) => record[header])),
    ),
    filename: `Motor_${filenamePart(device.name)}_${filenamePart(label, 16)}_I${device.instanceId}_S${query.snapshotId}_${exportedAt.replace(/[-: ]/gu, '')}-UTC8.csv`,
  };
}
