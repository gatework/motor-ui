/**
 * Read-only PAN-OS syntax views of the isolated fixture's known fields.
 * These are not captured device source or a complete deployment script.
 * Unknown attributes are never replaced with permissive defaults.
 */
import { getNetworkDetails, type NatDetails } from './network-catalog';
import { objects } from './object-catalog';
import { type LedgerRule, ledgerRules } from './policy-ledger';
import type { FirewallObject } from '../../../src/services/motor/firemon/types';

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
  vendor: 'Palo Alto Networks';
  platform: 'PAN-OS';
  syntax: 'set';
  scopeLabel: string;
  source: 'fixture-rendered';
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

function validScope(scope: NativeConfigScope) {
  return (
    scope.instanceId === 101 &&
    scope.snapshotId === 7001 &&
    (scope.context === undefined || scope.context === 'vsys1')
  );
}

function scopedObject(id: number, scope: NativeConfigScope) {
  if (!validScope(scope) || !Number.isSafeInteger(id) || id <= 0)
    return undefined;
  return objects.find(
    (object) => object.id === id && object.snapshotId === scope.snapshotId,
  );
}

function namedObject(name: string) {
  return (
    objects.find(
      (object) => object.name === name && object.scope === 'vsys1 / local',
    ) ??
    objects.find((object) => object.name === name && object.scope === 'shared')
  );
}

/** This encoder formats data as PAN-OS tokens, never as shell code. */
function token(value: string) {
  return /^[A-Za-z0-9_./:-]+$/u.test(value) ? value : JSON.stringify(value);
}

function tokens(values: string[], bracket = false) {
  const encoded = values.map(token);
  return encoded.length === 1 && !bracket
    ? encoded[0]
    : `[ ${encoded.join(' ')} ]`;
}

function prefix(object: FirewallObject) {
  return object.scope === 'shared' ? 'set shared' : 'set vsys vsys1';
}

function scopeLabel(object: FirewallObject) {
  if (object.kind === 'interface' || object.kind === 'route')
    return '设备全局 / network · vsys1 视角';
  return object.scope === 'shared' ? 'shared · 共享对象' : 'vsys1 · 本地对象';
}

function dependency(name: string, relation?: string): NativeConfigDependency {
  if (name.toLowerCase() === 'any' || name === 'application-default')
    return { name: name.toLowerCase(), status: 'builtin', relation };
  const object = namedObject(name);
  if (object?.id === 2093)
    return {
      objectId: object.id,
      name: 'application-default',
      kind: object.kind,
      status: 'builtin',
      relation,
    };
  return object
    ? {
        objectId: object.id,
        name: object.name,
        kind: object.kind,
        scopeLabel: scopeLabel(object),
        status: 'available',
        relation,
      }
    : { name, status: 'missing', relation };
}

function idDependency(id: number, relation?: string): NativeConfigDependency {
  const object = objects.find((entry) => entry.id === id);
  return object
    ? dependency(object.name, relation)
    : { name: `对象 #${id}`, status: 'missing', relation };
}

function uniqueDependencies(values: NativeConfigDependency[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = `${value.objectId ?? value.name}:${value.relation ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function document(
  object: FirewallObject,
  lines: string[],
  options: {
    notes?: string[];
    missingFields?: string[];
    dependencies?: NativeConfigDependency[];
    rulePosition?: number;
  } = {},
): NativeConfigDocument {
  const text = lines.join('\n');
  return {
    objectId: object.id,
    name: object.name,
    kind: object.kind,
    instanceId: 101,
    snapshotId: 7001,
    context: 'vsys1',
    vendor: 'Palo Alto Networks',
    platform: 'PAN-OS',
    syntax: 'set',
    scopeLabel: scopeLabel(object),
    source: 'fixture-rendered',
    sourceLabel: '样例字段转换',
    availability: text ? 'partial' : 'unavailable',
    text,
    copyable: Boolean(text),
    notes: [
      '按当前样例已知字段转换为配置片段，未提供的字段不补默认值。',
      ...(options.notes ?? []),
    ],
    missingFields: [...(options.missingFields ?? [])],
    dependencies: uniqueDependencies(options.dependencies ?? []),
    ...(options.rulePosition === undefined
      ? {}
      : { rulePosition: options.rulePosition }),
  };
}

function descriptionLines(path: string, object: FirewallObject) {
  return object.description
    ? [`${path} description ${JSON.stringify(object.description)}`]
    : [];
}

function ruleDocument(object: FirewallObject, rule: LedgerRule) {
  const path = `${prefix(object)} rulebase security rules ${token(rule.name)}`;
  const notes = [
    '保留对象名称与原有规则位置；片段不附带引用对象定义或移动规则命令。',
    '应用、用户和安全配置文件未提供；日志仅有开关摘要，未提供会话开始 / 结束明细。',
  ];
  const missingFields = ['应用', '用户', '安全配置文件', '日志开始 / 结束设置'];
  const serviceNames = rule.definitions.service;
  const serviceDependencies = serviceNames.map((name) =>
    dependency(name, '服务'),
  );
  const nativeServices = serviceDependencies.map((item) => item.name);
  const hasMissingService = serviceDependencies.some(
    (item) => item.status === 'missing',
  );
  const mixedApplicationDefault =
    nativeServices.includes('application-default') && nativeServices.length > 1;
  const lines = [
    `${path} from ${token(rule.from.toLowerCase() === 'any' ? 'any' : rule.from)}`,
    `${path} to ${token(rule.to.toLowerCase() === 'any' ? 'any' : rule.to)}`,
    `${path} source ${tokens(rule.definitions.source)}`,
    `${path} destination ${tokens(rule.definitions.destination)}`,
  ];
  if (hasMissingService) {
    notes.push(
      '服务只有协议 / 端口摘要，缺少实际服务对象标识；未生成 service 配置行。',
    );
    missingFields.push('服务对象标识');
  } else if (mixedApplicationDefault) {
    notes.push(
      '样例把 application-default 与命名服务合并展示，无法确定原生选择；未生成 service 配置行。',
    );
    missingFields.push('原生服务选择');
  } else {
    lines.push(`${path} service ${tokens(nativeServices)}`);
  }
  lines.push(
    `${path} action ${rule.action}`,
    `${path} disabled ${rule.status === 'disabled' ? 'yes' : 'no'}`,
  );
  return document(object, lines, {
    notes,
    missingFields,
    rulePosition: rule.position,
    dependencies: [
      dependency(rule.from, '源区域'),
      dependency(rule.to, '目的区域'),
      ...rule.definitions.source.map((name) => dependency(name, '源地址')),
      ...rule.definitions.destination.map((name) =>
        dependency(name, '目的地址'),
      ),
      ...serviceDependencies,
    ],
  });
}

function objectName(id: number) {
  return objects.find((object) => object.id === id)?.name;
}

function natOperand(values: NatDetails['source']) {
  return [
    ...new Set(
      values.map((value) =>
        value.objectId === undefined
          ? value.value.toLowerCase() === 'any'
            ? 'any'
            : value.value
          : (objectName(value.objectId) ?? value.value),
      ),
    ),
  ];
}

function natDocument(object: FirewallObject, detail: NatDetails) {
  const path = `${prefix(object)} rulebase nat rules ${token(object.name)}`;
  const lines = [
    `${path} from ${token(objectName(detail.fromZoneId) ?? '')}`,
    `${path} to ${token(objectName(detail.toZoneId) ?? '')}`,
    `${path} source ${tokens(natOperand(detail.source))}`,
    `${path} destination ${tokens(natOperand(detail.destination))}`,
    `${path} to-interface ${token(objectName(detail.interfaceId) ?? '')}`,
  ];
  const missingFields: string[] = [];
  const notes = [
    'NAT 原始包区域与转换后区域分别保留；配置片段不替代安全策略放行。',
  ];
  const serviceNames = natOperand(detail.service);
  if (
    serviceNames.length === 1 &&
    (serviceNames[0] === 'any' || detail.service[0]?.objectId !== undefined)
  ) {
    lines.push(`${path} service ${token(serviceNames[0])}`);
  } else {
    missingFields.push('NAT 原生服务对象 / 服务组引用');
    notes.push(
      '当前 NAT 服务为多端口摘要，缺少原生服务对象 / 服务组引用；未生成 service 配置行。',
    );
  }
  if (detail.translationDirection === 'destination') {
    lines.push(
      `${path} destination-translation translated-address ${tokens(natOperand(detail.translatedDestination))}`,
    );
    const service =
      detail.translatedService[0]?.value.match(/^(?:TCP|UDP)\/(\d+)$/u);
    if (service)
      lines.push(
        `${path} destination-translation translated-port ${service[1]}`,
      );
  } else if (detail.nativeType.endsWith('/ interface-address')) {
    lines.push(
      `${path} source-translation dynamic-ip-and-port interface-address interface ${token(objectName(detail.interfaceId) ?? '')}`,
    );
  } else if (detail.nativeType.endsWith('/ translated-address')) {
    const values = detail.translatedSource.map((value) =>
      value.value.replace('–', '-'),
    );
    lines.push(
      `${path} source-translation dynamic-ip-and-port translated-address ${tokens(values)}`,
    );
  }
  lines.push(`${path} disabled ${detail.enabled ? 'no' : 'yes'}`);
  return document(object, lines, {
    notes,
    missingFields,
    rulePosition: detail.position,
    dependencies: [
      idDependency(detail.fromZoneId, '源区域'),
      idDependency(detail.toZoneId, '原始包目的区域'),
      idDependency(detail.interfaceId, '目的接口'),
      ...[
        ...detail.source,
        ...detail.destination,
        ...detail.service,
        ...detail.translatedSource,
        ...detail.translatedDestination,
      ].flatMap((value) =>
        value.objectId === undefined
          ? []
          : [idDependency(value.objectId, '引用对象')],
      ),
    ],
  });
}

/** Invalid scope never falls back to the fixture's default device or context. */
export function getObjectNativeConfig(
  objectId: number,
  scope: NativeConfigScope,
): NativeConfigDocument | undefined {
  const object = scopedObject(objectId, scope);
  if (!object) return undefined;
  const path = `${prefix(object)} ${object.kind} ${token(object.name)}`;
  if (object.kind === 'rule') {
    const rule = ledgerRules.find((entry) => entry.id === objectId);
    return rule ? ruleDocument(object, rule) : undefined;
  }
  if (object.kind === 'address') {
    const value = object.values[0];
    if (object.values.length !== 1 || !value)
      return document(object, [], {
        notes: ['缺少单一地址定义，不能生成地址对象配置。'],
      });
    const type = /^\d+\.\d+\.\d+\.\d+(?:\/\d+)?$/u.test(value)
      ? 'ip-netmask'
      : /^\d+\.\d+\.\d+\.\d+-\d+\.\d+\.\d+\.\d+$/u.test(value)
        ? 'ip-range'
        : 'fqdn';
    return document(
      object,
      [`${path} ${type} ${token(value)}`, ...descriptionLines(path, object)],
      {
        notes:
          type === 'fqdn'
            ? ['域名保持 FQDN 定义，未把运行时解析结果转换为静态 IP。']
            : [],
      },
    );
  }
  if (object.kind === 'address-group' || object.kind === 'service-group') {
    if (object.id === 2073)
      return document(
        object,
        [
          `${path} dynamic filter "'update-client'"`,
          ...descriptionLines(path, object),
        ],
        {
          notes: [
            '动态地址组复制标签过滤条件；当前成员随注册标签变化，不能固化为静态成员。',
          ],
        },
      );
    const members = object.members;
    if (!members?.length)
      return document(object, [], { notes: ['未提供组成员定义。'] });
    return document(
      object,
      [
        `${path} ${object.kind === 'address-group' ? 'static' : 'members'} ${tokens(members, true)}`,
        ...descriptionLines(path, object),
      ],
      {
        notes: ['组配置保留直接成员名称，不把嵌套组展开后改写原始成员关系。'],
        dependencies: members.map((name) => dependency(name, '直接成员')),
      },
    );
  }
  if (object.kind === 'service') {
    if (object.values.includes('application-default'))
      return document(object, [], {
        notes: [
          'application-default 是策略服务的内置选择，不是可创建的自定义 service 对象。',
        ],
        dependencies: [dependency('application-default')],
      });
    const service =
      object.values.length === 1
        ? /^(TCP|UDP)\/(\d+(?:-\d+)?)$/u.exec(object.values[0])
        : null;
    if (!service)
      return document(object, [], {
        notes: ['服务定义不完整，未生成推测的协议 / 端口命令。'],
      });
    return document(
      object,
      [
        `${path} protocol ${service[1].toLowerCase()} port ${service[2]}`,
        ...descriptionLines(path, object),
      ],
      { notes: ['只包含已提供的目的端口；源端口与会话超时未补默认值。'] },
    );
  }
  const detail = getNetworkDetails(objectId);
  if (!detail)
    return document(object, [], { notes: ['缺少该对象的原生配置字段。'] });
  if (detail.kind === 'static-nat' || detail.kind === 'dynamic-nat')
    return natDocument(object, detail);
  if (detail.kind === 'zone') {
    const zonePath = `${prefix(object)} zone ${token(object.name)}`;
    return document(
      object,
      [
        `${zonePath} network layer3 ${tokens(
          detail.interfaceIds.flatMap((id) =>
            objectName(id) ? [objectName(id) as string] : [],
          ),
          true,
        )}`,
        `${zonePath} network zone-protection-profile ${token(detail.protectionProfile)}`,
      ],
      {
        notes: ['区域网段来自关联接口的地址，区域配置本身不直接绑定 IP 网段。'],
        dependencies: [
          ...detail.interfaceIds.map((id) => idDependency(id, '区域接口')),
          {
            name: detail.protectionProfile,
            status: 'missing',
            relation: '区域保护配置文件',
          },
        ],
      },
    );
  }
  if (detail.kind === 'interface') {
    const [parent] = object.name.split('.');
    const subinterface = object.name.includes('.');
    const family = object.name.startsWith('ae')
      ? 'aggregate-ethernet'
      : 'ethernet';
    const interfacePath = `set network interface ${family} ${parent} layer3${subinterface ? ` units ${object.name}` : ''}`;
    const lines = detail.addresses.map(
      (address) => `${interfacePath} ip ${token(address)}`,
    );
    if (detail.vlan !== undefined)
      lines.push(`${interfacePath} tag ${detail.vlan}`);
    lines.push(`${interfacePath} mtu ${detail.mtu}`);
    return document(object, lines, {
      notes: [
        '虚拟路由器与安全区域绑定为关联配置，当前片段只包含接口自身字段；配置启用不代表链路实时在线。',
      ],
      dependencies: [
        idDependency(detail.zoneId, '所属安全区域'),
        {
          name: detail.virtualRouter,
          status: 'missing',
          relation: '所属虚拟路由器',
        },
      ],
    });
  }
  if (detail.kind !== 'route')
    return document(object, [], { notes: ['缺少可识别的网络配置类型。'] });
  const routePath = `set network virtual-router ${token(detail.virtualRouter)} routing-table ip static-route ${token(object.name)}`;
  return document(
    object,
    [
      `${routePath} destination ${detail.prefix}`,
      `${routePath} nexthop ip-address ${detail.nextHop}`,
      `${routePath} interface ${token(objectName(detail.interfaceId) ?? '')}`,
      `${routePath} metric ${detail.metric}`,
    ],
    {
      notes: [
        '保留 virtual-router 路由语法，设备软件版本未提供；不推断运行时是否装入转发表。',
        ...(detail.enabled
          ? []
          : ['当前样例标记配置停用，但未提供其原生表示；片段不含停用命令。']),
      ],
      missingFields: detail.enabled ? [] : ['静态路由停用的原生表示'],
      dependencies: [idDependency(detail.interfaceId, '出接口')],
    },
  );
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
        `动作：${rule.action}`,
        `状态：${rule.status}`,
      ].join('\n'),
      notes: ['摘要包含当前已解析值；FQDN、动态组和应用默认端口保留各自语义。'],
    };
  }
  const detail = getNetworkDetails(objectId);
  if (detail?.kind === 'static-nat' || detail?.kind === 'dynamic-nat')
    return {
      label: 'NAT 转换摘要',
      text: [
        `NAT：${object.name}（位置 #${detail.position}）`,
        `原始包源地址：${detail.source.map((value) => value.value).join(', ')}`,
        `原始包目的地址：${detail.destination.map((value) => value.value).join(', ')}`,
        `原始包服务：${detail.service.map((value) => value.value).join(', ')}`,
        `转换后源地址：${detail.translatedSource.map((value) => value.value).join(', ')}`,
        `转换后目的地址：${detail.translatedDestination.map((value) => value.value).join(', ')}`,
        `转换后服务：${detail.translatedService.map((value) => value.value).join(', ')}`,
      ].join('\n'),
      notes: ['原始包与转换后字段分别复制，不把两个地址集合合并。'],
    };
  if (detail?.kind === 'route')
    return {
      label: '路由定义',
      text: `目的网段：${detail.prefix}\n下一跳：${detail.nextHop}\n出接口：${objectName(detail.interfaceId)}\n虚拟路由器：${detail.virtualRouter}\nMetric：${detail.metric}\n配置状态：${detail.enabled ? '启用' : '停用'}`,
      notes: ['配置定义不代表运行时路由状态。'],
    };
  if (detail?.kind === 'zone')
    return {
      label: '区域接口与网段',
      text: `区域：${object.name}\n接口：${detail.interfaceIds.map(objectName).join(', ')}\n接口关联网段：${detail.networks.join(', ')}`,
      notes: ['网段由区域所属接口关联，不等于独立的区域地址匹配条件。'],
    };
  return {
    text: (object.members ?? object.values).join('\n'),
    label: object.members
      ? '成员名称'
      : object.kind === 'address-group'
        ? '动态匹配条件'
        : object.kind === 'interface'
          ? '接口地址'
          : object.kind === 'address'
            ? '地址定义值'
            : object.values.includes('application-default')
              ? '内置服务语义'
              : '服务定义值',
    notes: object.members
      ? ['复制直接成员名称，未展开为 IP / 端口。']
      : object.kind === 'address-group'
        ? ['复制过滤条件，当前动态成员未采集。']
        : [],
  };
}
