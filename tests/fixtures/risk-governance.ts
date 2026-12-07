import { ledgerRules } from './streamlined/policy-ledger';
import type {
  PortDefinition,
  RiskControl,
  RiskException,
  RiskPolicy,
} from '../../src/services/motor/firemon/risk-governance';
export const REVIEW_TIME = '2026-12-07T14:00:00+08:00';
export const REVIEW_NEXT_DAY = '2026-12-08T14:00:00+08:00';
/** Uses exactly the same resolved ledger definitions as policy and object pages. */
export const riskPolicies: RiskPolicy[] = ledgerRules
  .filter((rule) => [4201, 4202, 4203].includes(rule.id))
  .map((rule) => {
    const unresolved = Object.entries(rule.fields).flatMap(([field, values]) =>
      values
        .filter((value) => !['exact', 'any'].includes(value.resolution))
        .map((value) => `${field}: ${value.value}（${value.resolution}）`),
    );
    const values = (field: 'source' | 'destination' | 'service') =>
      rule.fields[field]
        .filter((value) => ['exact', 'any'].includes(value.resolution))
        .map((value) => value.value);
    return {
      id: rule.id,
      name: rule.name,
      position: rule.position,
      from: rule.from,
      to: rule.to,
      action: rule.action,
      enabled: rule.status === 'enabled',
      source: values('source'),
      destination: values('destination'),
      services: values('service'),
      owner: rule.owner,
      // A product evidence key; production should provide a stable semantic fingerprint.
      fingerprint: JSON.stringify([
        rule.id,
        rule.from,
        rule.to,
        rule.action,
        rule.status,
        rule.fields,
      ]),
      unresolved,
    };
  });

export const initialPorts: PortDefinition[] = [
  {
    id: 'port-ssh',
    name: 'SSH',
    protocol: 'TCP',
    ports: '22',
    purpose: '远程命令与设备管理',
  },
  {
    id: 'port-rdp',
    name: 'RDP',
    protocol: 'TCP',
    ports: '3389',
    purpose: 'Windows 远程桌面',
  },
  {
    id: 'port-vnc',
    name: 'VNC',
    protocol: 'TCP',
    ports: '5900-5905',
    purpose: '远程图形控制',
  },
  {
    id: 'port-mysql',
    name: 'MySQL',
    protocol: 'TCP',
    ports: '3306',
    purpose: '数据库服务',
  },
  {
    id: 'port-pg',
    name: 'PostgreSQL',
    protocol: 'TCP',
    ports: '5432',
    purpose: '数据库服务',
  },
  {
    id: 'port-mssql',
    name: 'SQL Server',
    protocol: 'TCP',
    ports: '1433',
    purpose: '数据库服务',
  },
  {
    id: 'port-redis',
    name: 'Redis',
    protocol: 'TCP',
    ports: '6379',
    purpose: '缓存与数据服务',
  },
  {
    id: 'port-snmp',
    name: 'SNMP',
    protocol: 'UDP',
    ports: '161',
    purpose: '设备监控与管理',
  },
];
export const initialControls: RiskControl[] = [
  {
    id: 'RC-001',
    name: '生产区远程管理端口暴露',
    version: 3,
    enabled: true,
    kind: 'ports',
    severity: 'high',
    fromZones: ['OPS'],
    toZones: ['PROD'],
    sourceNetworks: ['any'],
    destinationNetworks: ['any'],
    action: 'allow',
    portIds: ['port-ssh', 'port-rdp', 'port-vnc'],
    includeAnyService: true,
    rationale: '远程管理只允许经批准的工作站在维护窗口内访问。',
  },
  {
    id: 'RC-002',
    name: '应用区到数据库的敏感服务',
    version: 2,
    enabled: true,
    kind: 'ports',
    severity: 'high',
    fromZones: ['APP'],
    toZones: ['DATABASE'],
    sourceNetworks: ['any'],
    destinationNetworks: ['any'],
    action: 'allow',
    portIds: ['port-mysql', 'port-pg', 'port-mssql', 'port-redis'],
    includeAnyService: true,
    rationale: '数据库连通性应按应用、目标节点和服务逐项确认。',
  },
  {
    id: 'RC-003',
    name: '生产区 SNMP 管理访问',
    version: 1,
    enabled: true,
    kind: 'ports',
    severity: 'medium',
    fromZones: ['OPS'],
    toZones: ['PROD'],
    sourceNetworks: ['any'],
    destinationNetworks: ['any'],
    action: 'allow',
    portIds: ['port-snmp'],
    includeAnyService: true,
    rationale: 'SNMP 只对指定监控来源开放，不能与普通业务访问共用豁免。',
  },
  {
    id: 'RC-004',
    name: '外联策略的对象解析完整性',
    version: 1,
    enabled: true,
    kind: 'unresolved',
    severity: 'medium',
    fromZones: ['DMZ'],
    toZones: ['UNTRUST'],
    sourceNetworks: ['any'],
    destinationNetworks: ['any'],
    action: 'allow',
    portIds: [],
    includeAnyService: true,
    rationale: 'FQDN、动态组和应用默认服务需要对应时间点的解析证据。',
  },
];

export function createInitialExceptions(): RiskException[] {
  const ops = riskPolicies.find((policy) => policy.id === 4201);
  const db = riskPolicies.find((policy) => policy.id === 4202);
  if (!ops || !db) return [];
  return [
    {
      id: 'EX-2026-012',
      title: '运维维护窗口',
      controlId: 'RC-001',
      controlVersion: 3,
      policyId: ops.id,
      policyFingerprint: ops.fingerprint,
      sourceNetworks: [...ops.source],
      destinationNetworks: [...ops.destination],
      services: ['TCP/22', 'TCP/3389', 'TCP/5900'],
      owner: '基础设施运维组',
      reason: '已确认的生产节点维护窗口；仅冻结本次工作站、目标和服务。',
      startsAt: '2026-12-07T09:00:00+08:00',
      endsAt: '2026-12-08T00:00:00+08:00',
      state: 'approved',
      scopeMode: 'frozen',
      createdAt: '2026-12-06T16:00:00+08:00',
    },
    {
      id: 'EX-2026-013',
      title: '支付应用 MySQL 访问',
      controlId: 'RC-002',
      controlVersion: 2,
      policyId: db.id,
      policyFingerprint: db.fingerprint,
      sourceNetworks: [...db.source],
      destinationNetworks: [...db.destination],
      services: ['TCP/3306'],
      owner: '支付业务负责人',
      reason: '业务已批准 MySQL 连接；其他数据库端口不在本次例外范围。',
      startsAt: '2026-12-01T00:00:00+08:00',
      endsAt: '2026-12-31T18:00:00+08:00',
      state: 'approved',
      scopeMode: 'frozen',
      createdAt: '2026-12-01T09:00:00+08:00',
    },
    {
      id: 'EX-2026-008',
      title: '旧监控联调窗口',
      controlId: 'RC-003',
      controlVersion: 1,
      policyId: ops.id,
      policyFingerprint: ops.fingerprint,
      sourceNetworks: [...ops.source],
      destinationNetworks: [...ops.destination],
      services: ['UDP/161'],
      owner: '网络监控组',
      reason: '监控联调结束后重新检查访问范围。',
      startsAt: '2026-12-01T09:00:00+08:00',
      endsAt: '2026-12-07T12:00:00+08:00',
      state: 'approved',
      scopeMode: 'frozen',
      createdAt: '2026-11-30T09:00:00+08:00',
    },
  ];
}
