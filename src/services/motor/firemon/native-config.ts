import {
  activeScope,
  getNetworkDetails,
  ledgerRules,
  objects,
  outgoing,
  records,
} from './live/catalogue';
import { record, strings } from './live/operands';
import { policyAction } from './policy-ledger';
import type { FirewallObject } from './types';
export type NativeConfigScope = {
  instanceId: number;
  snapshotId: number;
  context?: string;
};

export type NativeConfigDependency = {
  objectId?: number;
  name: string;
  kind?: FirewallObject['kind'];
  scopeLabel?: string;
  status: 'available' | 'missing' | 'builtin';
  relation?: string;
};

export type NativeConfigDocument = {
  objectId: number;
  name: string;
  kind: FirewallObject['kind'];
  instanceId: number;
  snapshotId: number;
  context: string;
  vendor: string;
  platform: string;
  syntax: string;
  scopeLabel: string;
  source: 'snapshot';
  sourceLabel: string;
  availability: 'complete' | 'partial' | 'unavailable';
  text: string;
  copyable: boolean;
  notes: string[];
  missingFields: string[];
  dependencies: NativeConfigDependency[];
  rulePosition?: number;
  application?: string[];
};

export type ObjectCopyValues = {
  text: string;
  label: string;
  notes: string[];
};

function scopedObject(id: number, scope: NativeConfigScope) {
  return scope.instanceId === activeScope.instanceId &&
    scope.snapshotId === activeScope.snapshotId &&
    (!scope.context || scope.context === activeScope.device?.context)
    ? objects.find((o) => o.id === id && o.snapshotId === scope.snapshotId)
    : undefined;
}
function objectName(id: number) {
  return objects.find((o) => o.id === id)?.name ?? '—';
}
export function getObjectNativeConfig(
  id: number,
  scope: NativeConfigScope,
): NativeConfigDocument | undefined {
  const obj = scopedObject(id, scope),
    raw = records.get(id);
  if (!obj || !raw) return undefined;
  const text = raw.evidence?.lines?.join('\n') ?? '';
  return {
    objectId: id,
    name: obj.name,
    kind: obj.kind,
    instanceId: scope.instanceId,
    snapshotId: obj.snapshotId,
    context: activeScope.device?.context || '默认',
    vendor: activeScope.device?.vendor ?? '',
    platform: activeScope.device?.vendor ?? '',
    syntax: '设备原文',
    scopeLabel: obj.scope,
    source: 'snapshot',
    sourceLabel: 'Motor 配置快照',
    availability: text
      ? activeScope.snapshot?.complete
        ? 'complete'
        : 'partial'
      : 'unavailable',
    text,
    copyable: !!text,
    notes: text
      ? activeScope.snapshot?.complete
        ? []
        : ['当前快照不完整，仅显示已留存的原文。']
      : ['快照未提供此对象的可展示原文。'],
    missingFields: [],
    application:
      obj.kind === 'rule' && raw.detail
        ? (Array.isArray(raw.detail.conditions)
            ? raw.detail.conditions
            : []
          ).flatMap((item) => {
            const condition = record(item);
            return condition.kind === 'application'
              ? strings(condition.values)
              : [];
          })
        : undefined,
    dependencies: (outgoing.get(id) ?? []).flatMap((edge) => {
      const o = objects.find((o) => o.id === edge.toId);
      return o
        ? [
            {
              objectId: o.id,
              name: o.name,
              kind: o.kind,
              scopeLabel: o.scope,
              status: 'available' as const,
              relation: edge.role,
            },
          ]
        : [
            {
              name: records.get(edge.toId)?.name ?? `对象 #${edge.toId}`,
              status: records.has(edge.toId)
                ? ('available' as const)
                : ('missing' as const),
              relation: edge.role,
            },
          ];
    }),
    rulePosition: obj.kind === 'rule' ? raw.position + 1 : undefined,
  };
}
export function getRuleNativeConfig(ruleId: number, scope: NativeConfigScope) {
  const object = scopedObject(ruleId, scope);
  return object?.kind === 'rule'
    ? getObjectNativeConfig(ruleId, scope)
    : undefined;
}

/** Copy definition values without confusing group names with resolved IPs. */
export function getObjectCopyValues(
  objectId: number,
  scope: NativeConfigScope,
): ObjectCopyValues | undefined {
  const object = scopedObject(objectId, scope);
  if (!object) return undefined;
  if (object.kind === 'rule') {
    const rule = ledgerRules.find((entry) => entry.id === objectId);
    if (!rule) return undefined;
    return {
      label: '策略访问摘要',
      text: [
        `策略：${rule.name}（位置 #${rule.position}）`,
        `源区域：${rule.from}`,
        `目的区域：${rule.to}`,
        `源地址：${rule.fields.source.map((value) => value.value).join(', ')}`,
        `目的地址：${rule.fields.destination.map((value) => value.value).join(', ')}`,
        `服务：${rule.fields.service.map((value) => value.value).join(', ')}`,
        `动作：${policyAction(rule).label}`,
        `状态：${rule.status}`,
        ...(rule.evidenceNotes ?? []),
      ].join('\n'),
      notes: rule.evidenceNotes ?? [],
    };
  }
  const detail = getNetworkDetails(objectId);
  if (detail?.kind === 'static-nat' || detail?.kind === 'dynamic-nat')
    return {
      label: 'NAT 转换摘要',
      text: [
        `NAT：${object.name}（位置 #${detail.position}）`,
        detail.translationLabel,
        ...(detail.reverseMapping ? [detail.reverseMapping] : []),
        ...(detail.conditions ?? []),
        `原始包源地址：${detail.source.map((value) => value.value).join(', ')}`,
        `原始包目的地址：${detail.destination.map((value) => value.value).join(', ')}`,
        `原始包服务：${detail.service.map((value) => value.value).join(', ')}`,
        `转换后源地址：${detail.translatedSource.map((value) => value.value).join(', ')}`,
        `转换后目的地址：${detail.translatedDestination.map((value) => value.value).join(', ')}`,
        `转换后服务：${detail.translatedService.map((value) => value.value).join(', ')}`,
      ].join('\n'),
      notes: ['原始包与转换后字段分别复制，不把两个地址集合合并。'],
    };
  if (detail?.kind === 'interface')
    return { label: '接口地址', text: detail.addresses.join('\n'), notes: [] };
  if (detail?.kind === 'route')
    return {
      label: '路由定义',
      text: `目的网段：${detail.prefix}\n下一跳：${detail.nextHop}\n出接口：${objectName(detail.interfaceId)}\n虚拟路由器：${detail.virtualRouter}\nMetric：${detail.metric ?? '未提供'}\n配置状态：${detail.enabled === undefined ? '未提供' : detail.enabled ? '启用' : '停用'}`,
      notes: ['配置定义不代表运行时路由状态。'],
    };
  if (detail?.kind === 'zone')
    return {
      label: '区域接口与网段',
      text: `区域：${object.name}\n接口：${detail.interfaceIds.map(objectName).join(', ')}\n区域配置网段：${detail.networks.join(', ')}`,
      notes: ['区域配置网段由接口和已归属的配置路由汇总。'],
    };
  return {
    text: object.values.join('\n'),
    label: object.members
      ? '成员与内联定义'
      : object.kind === 'address-group'
        ? '动态匹配条件'
        : object.kind === 'address'
          ? '地址定义值'
          : object.values.includes('application-default')
            ? '内置服务语义'
            : '服务定义值',
    notes: object.members
      ? ['保留已记录的成员名称与内联定义。']
      : object.kind === 'address-group'
        ? ['复制过滤条件，当前动态成员未采集。']
        : [],
  };
}
