import { describe, expect, it } from 'vitest';
import {
  getObjectCopyValues,
  getObjectNativeConfig,
  getRuleNativeConfig,
  type NativeConfigDocument,
  type NativeConfigScope,
} from './fixtures/streamlined/native-config';
import {
  objects,
  objectTypes,
} from './fixtures/streamlined/object-catalog';
import { ledgerRules } from './fixtures/streamlined/policy-ledger';

const scope: NativeConfigScope = {
  instanceId: 101,
  snapshotId: 7001,
  context: 'vsys1',
};

function config(id: number): NativeConfigDocument {
  const result = getObjectNativeConfig(id, scope);
  if (!result) throw new Error(`Expected sample object ${id}`);
  return result;
}

describe('native configuration identity and provenance', () => {
  it('provides a scoped document for every catalog category without claiming captured source', () => {
    expect(new Set(objects.map((object) => object.kind))).toEqual(
      new Set(objectTypes.map((kind) => kind.value)),
    );
    for (const object of objects) {
      const result = config(object.id);
      expect(result).toMatchObject({
        objectId: object.id,
        name: object.name,
        kind: object.kind,
        instanceId: 101,
        snapshotId: 7001,
        context: 'vsys1',
        source: 'fixture-rendered',
        sourceLabel: '样例字段转换',
      });
      expect(result.availability).not.toBe('complete');
      expect(result.copyable).toBe(Boolean(result.text));
    }
  });

  it('does not fall back across instance, snapshot, context or invalid identity', () => {
    for (const invalid of [
      { ...scope, instanceId: 102 },
      { ...scope, snapshotId: 7002 },
      { ...scope, context: 'vsys2' },
      { ...scope, context: '' },
    ]) {
      expect(getObjectNativeConfig(1001, invalid)).toBeUndefined();
      expect(getRuleNativeConfig(4101, invalid)).toBeUndefined();
      expect(getObjectCopyValues(1001, invalid)).toBeUndefined();
      expect(getObjectNativeConfig(1003, invalid)).toBeUndefined();
    }
    for (const id of [
      0,
      -1,
      1.5,
      Number.NaN,
      Number.MAX_SAFE_INTEGER + 1,
      999999,
    ]) {
      expect(getObjectNativeConfig(id, scope)).toBeUndefined();
      expect(getObjectCopyValues(id, scope)).toBeUndefined();
    }
    expect(getRuleNativeConfig(1001, scope)).toBeUndefined();
  });

  it('qualifies local and shared objects while preserving device-global network paths', () => {
    expect(config(1001).text).toContain(
      'set vsys vsys1 address PAY_APP_NET ip-netmask 10.64.20.0/24',
    );
    expect(config(1003).text).toContain(
      'set shared address MONITOR_NET ip-netmask 10.64.90.0/24',
    );
    expect(config(1022).text).toContain(
      'set shared service HTTPS protocol tcp port 443',
    );
    expect(config(5201).text).toContain(
      'set network virtual-router vr-production',
    );
    expect(config(5201).text).not.toContain('set vsys vsys1 network');
    expect(config(5201).scopeLabel).toContain('设备全局');
  });

  it('copies only known set statements without execution, cleanup or ordering commands', () => {
    for (const object of objects) {
      const result = config(object.id);
      if (!result.copyable) continue;
      const lines = result.text.split('\n');
      expect(lines.every((line) => line.startsWith('set '))).toBe(true);
      expect(result.text).not.toMatch(
        /^(?:commit|delete|move|configure|exit)\b/mu,
      );
      expect(result.text).not.toMatch(/FM_SRC_|FM_DST_|FM_ALLOW_/u);
      expect(result.text).not.toContain('未提供');
    }
  });
});

describe('object definition semantics', () => {
  it('preserves direct nested-group members and dependency identity instead of flattening addresses', () => {
    const group = config(2001);
    expect(group.text).toContain(
      'address-group OPS_CLIENTS static [ OPS_SITE_A OPS_SITE_B ]',
    );
    expect(group.text).not.toContain('10.80.10.11');
    expect(group.dependencies.map((item) => item.objectId)).toEqual([
      2004, 2005,
    ]);
    expect(config(2004).text).toContain(
      '[ OPS_NODE_01 OPS_NODE_02 OPS_NODE_03 OPS_NODE_04 ]',
    );
  });

  it('keeps TCP and UDP port semantics and preserves a configured port range', () => {
    expect(config(2031).text).toContain('service OPS_SSH protocol tcp port 22');
    expect(config(2036).text).toContain(
      'service OPS_SNMP protocol udp port 161',
    );
    expect(config(2037).text).toContain(
      'service OPS_AGENT_PORTS protocol tcp port 8000-8010',
    );
    expect(config(2036).text).not.toContain('protocol tcp');
    expect(config(2031).text).not.toContain('source-port');
  });

  it('keeps FQDN and dynamic matching as definitions without fabricating runtime membership', () => {
    expect(config(2081).text).toContain(
      'address VENDOR_UPDATES fqdn updates.example.net',
    );
    expect(config(2081).text).not.toContain('ip-netmask');
    const dynamic = config(2073);
    expect(dynamic.text).toContain(
      'address-group DMZ_AUTO dynamic filter "\'update-client\'"',
    );
    expect(dynamic.text).not.toContain(' static ');
    expect(dynamic.text).not.toMatch(/10\.\d+\.\d+\.\d+/u);
    expect(getObjectCopyValues(2073, scope)).toMatchObject({
      label: '动态匹配条件',
      text: 'tag = update-client',
    });
  });

  it('does not turn application-default into a custom service or a fixed port', () => {
    expect(config(2093)).toMatchObject({
      text: '',
      availability: 'unavailable',
      copyable: false,
    });
    expect(config(2093).dependencies).toEqual([
      { name: 'application-default', status: 'builtin', relation: undefined },
    ]);
    expect(getObjectCopyValues(2093, scope)).toMatchObject({
      label: '内置服务语义',
      text: 'application-default',
    });
  });

  it('copies all definition members with an accurate label rather than a three-item display summary', () => {
    const members = getObjectCopyValues(2003, scope);
    expect(members?.label).toBe('成员名称');
    expect(members?.text.split('\n')).toEqual([
      'OPS_SSH',
      'OPS_RDP',
      'OPS_HTTPS',
      'OPS_HTTPS_ALT',
      'OPS_VNC',
      'OPS_SNMP',
      'OPS_AGENT_PORTS',
    ]);
    expect(getObjectCopyValues(1001, scope)).toMatchObject({
      label: '地址定义值',
      text: '10.64.20.0/24',
    });
    expect(getObjectCopyValues(2001, scope)?.text).toBe(
      'OPS_SITE_A\nOPS_SITE_B',
    );
  });
});

describe('security policy configuration fidelity', () => {
  it('preserves native object references, action, status and rule position', () => {
    const rule = getRuleNativeConfig(4201, scope);
    expect(rule?.text).toContain('source [ OPS_CLIENTS OPS_BREAKGLASS ]');
    expect(rule?.text).toContain('destination PROD_SERVER_POOL');
    expect(rule?.text).toContain('service [ OPS_SERVICE_SET OPS_TLS_ALIAS ]');
    expect(rule?.text).toContain('action allow');
    expect(rule?.text).toContain('disabled no');
    expect(rule?.text).not.toContain('10.80.10.11');
    expect(rule?.rulePosition).toBe(52);
    expect(rule?.dependencies).toContainEqual(
      expect.objectContaining({ objectId: 2001, relation: '源地址' }),
    );
    expect(config(4120).text).toContain('disabled yes');
    expect(config(4199).text).toContain('action deny');
  });

  it('does not invent application, source user, inspection or log timing from missing fields', () => {
    for (const rule of ledgerRules) {
      const result = config(rule.id);
      expect(result.application).toBeUndefined();
      expect(result.text).not.toMatch(
        / application | source-user | profile-setting | log-start | log-end /u,
      );
      expect(result.missingFields).toEqual(
        expect.arrayContaining(['应用', '用户', '日志开始 / 结束设置']),
      );
    }
  });

  it('omits service commands when only a rendered protocol and port are known', () => {
    for (const id of [4109, 4115]) {
      const result = config(id);
      expect(result.text).not.toContain(' service ');
      expect(result.missingFields).toContain('服务对象标识');
      expect(
        result.dependencies.some(
          (item) => item.status === 'missing' && item.relation === '服务',
        ),
      ).toBe(true);
    }
    expect(config(4101).text).toContain('service MYSQL');
  });

  it('does not serialize a contradictory mixed application-default service selection', () => {
    const result = config(4203);
    expect(result.text).not.toContain(' service ');
    expect(result.text).not.toContain('application any');
    expect(result.missingFields).toContain('原生服务选择');
    expect(result.dependencies).toContainEqual(
      expect.objectContaining({
        name: 'application-default',
        status: 'builtin',
      }),
    );
    expect(result.text).toContain(
      'destination [ VENDOR_UPDATES PACKAGE_REGISTRY VENDOR_STATUS ]',
    );
  });

  it('keeps source, destination and service roles in copied policy summaries without truncation', () => {
    const summary = getObjectCopyValues(4201, scope);
    expect(summary?.text).toContain('源地址：10.80.10.11/32');
    expect(summary?.text).toContain('10.80.10.18/32');
    expect(summary?.text).toContain('目的地址：10.90.20.11/32');
    expect(summary?.text).toContain('10.90.20.15/32');
    expect(summary?.text).toContain('UDP/161');
    expect(summary?.text).toContain('TCP/8000-8010');
    expect(summary?.text).not.toContain('展开');
  });
});

describe('network and NAT native distinctions', () => {
  it('retains original-packet zones and destination translation separately in DNAT', () => {
    const result = config(5301);
    expect(result.text).toContain('DNAT-PAY-PUBLIC from UNTRUST');
    expect(result.text).toContain('DNAT-PAY-PUBLIC to UNTRUST');
    expect(result.text).not.toContain('DNAT-PAY-PUBLIC to DMZ');
    expect(result.text).toContain('destination PAY_PUBLIC_VIP');
    expect(result.text).toContain('service HTTPS');
    expect(result.text).toContain(
      'destination-translation translated-address API_GATEWAY',
    );
    expect(result.text).not.toContain('source-translation');
    expect(result.rulePosition).toBe(10);
  });

  it('distinguishes DIPP address pool from interface address and does not replace missing services with any', () => {
    const pool = config(5401);
    const iface = config(5402);
    expect(pool.text).toContain(
      'source-translation dynamic-ip-and-port translated-address 203.0.113.100-203.0.113.110',
    );
    expect(pool.text).not.toContain('interface-address');
    expect(iface.text).toContain(
      'source-translation dynamic-ip-and-port interface-address interface ethernet1/1',
    );
    expect(iface.text).not.toContain('translated-address');
    for (const result of [pool, iface]) {
      expect(result.text).not.toContain(' service ');
      expect(result.missingFields).toContain('NAT 原生服务对象 / 服务组引用');
      expect(result.text).not.toContain('destination-translation');
    }
    const summary = getObjectCopyValues(5401, scope);
    expect(summary?.text).toContain('原始包服务：TCP/80, TCP/443');
    expect(summary?.text).toContain(
      '转换后源地址：203.0.113.100–203.0.113.110',
    );
    expect(summary?.text).toContain('转换后目的地址：保持原目的地址');
  });

  it('preserves subnet interface identity, VLAN, MTU and all IPs without claiming operational status', () => {
    const result = config(5102);
    expect(result.text).toContain(
      'aggregate-ethernet ae1 layer3 units ae1.20 ip 10.64.20.1/24',
    );
    expect(result.text).toContain('units ae1.20 tag 20');
    expect(result.text).toContain('units ae1.20 mtu 1500');
    expect(
      result.text.split('\n').filter((line) => line.includes(' ip ')),
    ).toHaveLength(5);
    expect(result.text).not.toMatch(/link-state|online|operational/u);
    expect(getObjectCopyValues(5102, scope)?.text.split('\n')).toHaveLength(5);
  });

  it('keeps zone membership as interfaces rather than inventing IP networks directly under a zone', () => {
    const result = config(5001);
    expect(result.text).toContain('zone APP network layer3 [ ae1.20 ]');
    expect(result.text).toContain(
      'network zone-protection-profile ZP-INTERNAL',
    );
    expect(result.text).not.toContain('10.64.20.0/24');
    expect(result.dependencies).toContainEqual(
      expect.objectContaining({ name: 'ZP-INTERNAL', status: 'missing' }),
    );
    expect(getObjectCopyValues(5001, scope)?.text).toContain(
      '接口关联网段：10.64.20.0/24',
    );
  });

  it('keeps route next-hop and metric while explicitly leaving an unprovided disabled representation unresolved', () => {
    const result = config(5204);
    expect(result.text).toContain('destination 0.0.0.0/0');
    expect(result.text).toContain('nexthop ip-address 203.0.113.254');
    expect(result.text).toContain('metric 30');
    expect(result.text).not.toMatch(/disabled|no-install/u);
    expect(result.missingFields).toContain('静态路由停用的原生表示');
    expect(getObjectCopyValues(5204, scope)?.text).toContain('配置状态：停用');
  });

  it('does not mutate catalog or policy data while constructing copy views', () => {
    const before = JSON.stringify({ objects, ledgerRules });
    for (const object of objects) {
      getObjectNativeConfig(object.id, scope);
      getObjectCopyValues(object.id, scope);
    }
    expect(JSON.stringify({ objects, ledgerRules })).toBe(before);
  });
});
