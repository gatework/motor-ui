import { describe, expect, it } from 'vitest';
import {
  listDemoObjects,
  objects,
} from './fixtures/streamlined/object-catalog';
import {
  buildObjectCatalogExport,
  csvCell,
  encodeCsv,
  getObjectExportSelection,
  type ObjectExportQuery,
} from './fixtures/streamlined/object-export';
import type { FirewallObject } from '../src/services/motor/firemon/types';

const query: ObjectExportQuery = {
  instanceId: 101,
  snapshotId: 7001,
  context: 'vsys1',
  kind: 'address',
};
const options = { canRead: true, exportedAt: new Date('2026-12-07T03:04:05Z') };
const output = (patch: Partial<ObjectExportQuery> = {}) =>
  buildObjectCatalogExport({ ...query, ...patch }, options);

describe('object CSV scope and full-result contracts', () => {
  it('exports all 35 address matches while the table is on either of two pages', async () => {
    const first = await listDemoObjects({ ...query, current: 1, pageSize: 20 });
    const second = await listDemoObjects({
      ...query,
      current: 2,
      pageSize: 20,
    });
    const result = output();
    expect(first.data).toHaveLength(20);
    expect(second.data).toHaveLength(15);
    expect(first.total).toBe(35);
    expect(second.total).toBe(35);
    expect(result.count).toBe(35);
    expect(result.records.map((record) => record.对象名称)).toEqual(
      [...first.data, ...second.data].map((object) => object.name),
    );
    expect(
      result.records.every(
        (record) =>
          record.防火墙 === '北京 · 生产边界 HA' && record['快照 ID'] === 7001,
      ),
    ).toBe(true);
    expect(result.headers).toHaveLength(11);
    expect(result.headers.slice(0, 3)).toEqual([
      '对象名称',
      '配置位置',
      '地址定义（完整）',
    ]);
    expect(result.headers).not.toContain('对象 ID');
    expect(result.headers).not.toContain('配置证据说明');
  });

  it('uses the same case-insensitive committed keyword and location predicate as the table', async () => {
    const filtered = {
      ...query,
      keyword: '  ops_node_  ',
      scope: 'vsys1 / local',
    };
    const table = await listDemoObjects({ ...filtered, pageSize: 3 });
    const result = buildObjectCatalogExport(filtered, options);
    expect(table.total).toBe(8);
    expect(result.count).toBe(8);
    expect(
      result.records.every((record) =>
        String(record.对象名称).startsWith('OPS_NODE_'),
      ),
    ).toBe(true);
    expect(
      output({ scope: 'shared' }).records.map((record) => record.对象名称),
    ).toEqual(['MONITOR_NET']);
    const route = output({
      kind: 'route',
      keyword: '203.0.113.1',
      scope: 'old-inapplicable-filter',
    });
    expect(route.records.map((record) => record.对象名称)).toEqual([
      'DEFAULT-INTERNET',
    ]);
  });

  it.each([
    { instanceId: 0 },
    { instanceId: Number.NaN },
    { instanceId: 999 },
    { snapshotId: null },
    { snapshotId: 7002 },
    { snapshotId: 7001.1 },
    { context: 'vsys2' },
    { kind: 'firewall' as FirewallObject['kind'] },
  ])('rejects invalid scope without falling back: %j', (patch) => {
    expect(getObjectExportSelection({ ...query, ...patch }).status).toBe(
      'invalid-scope',
    );
    expect(() => output(patch)).toThrow();
  });

  it('separates evidence unavailable and zero matches, and cannot bypass current read permission', () => {
    expect(
      getObjectExportSelection({
        ...query,
        instanceId: 102,
        snapshotId: 7002,
        context: 'root',
      }).status,
    ).toBe('unavailable');
    expect(
      getObjectExportSelection({ ...query, instanceId: 104, snapshotId: null })
        .status,
    ).toBe('invalid-scope');
    expect(
      getObjectExportSelection({ ...query, keyword: 'no-such-object-96271' })
        .status,
    ).toBe('empty');
    expect(() => output({ keyword: 'no-such-object-96271' })).toThrow(
      '当前筛选没有匹配对象',
    );
    expect(() => buildObjectCatalogExport(query, { canRead: false })).toThrow(
      '读取权限',
    );
  });
});

describe('ten catalog types preserve their own operational semantics', () => {
  it.each([
    ['address', 35, '地址定义（完整）'],
    ['address-group', 9, '直接成员（完整）'],
    ['service', 18, '协议 / 端口定义（完整）'],
    ['service-group', 2, '直接成员（完整）'],
    ['zone', 7, '接口关联网段（完整）'],
    ['interface', 7, '接口地址（完整）'],
    ['route', 4, '目的前缀'],
    ['rule', 10, '服务 / 端口（完整）'],
    ['static-nat', 1, '转换后目的地址（完整）'],
    ['dynamic-nat', 2, '转换后源地址（完整）'],
  ] as const)(
    '%s has complete records, its own columns and scoped evidence',
    (kind, count, header) => {
      const result = output({ kind });
      expect(result.count).toBe(count);
      expect(result.headers).toContain(header);
      expect(new Set(result.headers).size).toBe(result.headers.length);
      for (const record of result.records) {
        expect(
          result.headers.every((column) => record[column] !== undefined),
        ).toBe(true);
        expect(record.策略上下文).toBe('vsys1');
      }
    },
  );

  it('retains seven service members, five interface addresses, and all policy values after the three-line preview', () => {
    const group = output({ kind: 'service-group', keyword: 'OPS_SERVICE_SET' })
      .records[0];
    expect(String(group['直接成员（完整）']).split('\n')).toEqual([
      'OPS_SSH',
      'OPS_RDP',
      'OPS_HTTPS',
      'OPS_HTTPS_ALT',
      'OPS_VNC',
      'OPS_SNMP',
      'OPS_AGENT_PORTS',
    ]);
    const iface = output({ kind: 'interface', keyword: 'ae1.20' }).records.find(
      (record) => record.对象名称 === 'ae1.20',
    );
    expect(iface?.['接口地址（完整）']).toBe(
      '10.64.20.1/24\n10.80.20.1/24\n10.80.21.1/24\n10.80.22.1/24\n10.80.23.1/24',
    );
    expect(iface).toMatchObject({
      安全区域: 'APP',
      VLAN: 20,
      MTU: 1500,
      配置状态: '配置启用',
    });
    const policy = output({ kind: 'rule', keyword: 'OPS-TO-PROD-SERVICES' })
      .records[0];
    expect(String(policy['源地址（完整）']).split('\n')).toHaveLength(8);
    expect(String(policy['源地址（完整）'])).toContain('10.80.10.18/32');
    expect(String(policy['服务 / 端口（完整）'])).toContain('TCP/8000-8010');
    expect(policy['源对象 / 定义（完整）']).toContain('OPS_CLIENTS');
  });

  it('keeps DNAT matching and translated destination separate, and SNAT pool distinct from interface address', () => {
    const dnat = output({ kind: 'static-nat' }).records[0];
    expect(dnat).toMatchObject({
      转换方向: '目的转换',
      源区域: 'UNTRUST',
      目的区域: 'UNTRUST',
      转换后区域: 'DMZ',
      '匹配目的地址（完整）': '203.0.113.20/32',
      '转换后目的地址（完整）': '10.64.40.10/32',
      '转换后源地址（完整）': '保持原源地址',
      双向转换: '否',
    });
    const [pool, iface] = output({ kind: 'dynamic-nat' }).records;
    expect(pool['原生 NAT 类型']).toContain('translated-address');
    expect(pool['转换后源地址（完整）']).toBe('203.0.113.100–203.0.113.110');
    expect(pool['转换后服务（完整）']).toBe(
      '目的端口保持 TCP/80、TCP/443\n动态分配源端口（PAT）',
    );
    expect(String(pool['匹配源地址（完整）']).split('\n')).toHaveLength(8);
    expect(iface['原生 NAT 类型']).toContain('interface-address');
    expect(iface['转换后源地址（完整）']).toBe('203.0.113.2（ethernet1/1）');
    expect(iface.转换后区域).toBe('未提供');
  });

  it('records route configuration and zone interface networks without implying runtime liveness', () => {
    const route = output({ kind: 'route', keyword: '203.0.113.1' }).records[0];
    expect(route).toMatchObject({
      目的前缀: '0.0.0.0/0',
      下一跳: '203.0.113.1',
      出接口: 'ethernet1/1',
      虚拟路由器: 'vr-production',
      Metric: 10,
      配置状态: '配置启用',
    });
    expect(output({ kind: 'route' }).headers).not.toContain(
      '安全策略引用数（唯一）',
    );
    expect(route.引用覆盖度).toContain('不推断安全策略引用');
    expect(
      output({ kind: 'route' }).records.some(
        (record) => record.配置状态 === '配置停用',
      ),
    ).toBe(true);
    const app = output({ kind: 'zone', keyword: '10.80.23.0/24' }).records[0];
    expect(app.对象名称).toBe('APP');
    expect(String(app['接口关联网段（完整）']).split('\n')).toHaveLength(5);
    expect(app['成员接口（完整）']).toBe('ae1.20');
  });

  it('keeps known zero, unknown, partial and restricted reference evidence distinguishable', () => {
    const object = objects.find((entry) => entry.name === 'PAY_APP_NET');
    if (!object) throw new Error('Expected address fixture');
    const original = object.references;
    try {
      object.references = {
        ...original,
        coverage: 'unknown',
        securityPolicies: null,
        reason: '引用尚未采集',
      };
      let record = output({ keyword: 'PAY_APP_NET' }).records[0];
      expect(record['安全策略引用数（唯一）']).toBe('未知');
      expect(record.引用覆盖度).toContain('引用尚未采集');
      object.references = {
        ...original,
        coverage: 'partial',
        securityPolicies: 2,
      };
      record = output({ keyword: 'PAY_APP_NET' }).records[0];
      expect(record['安全策略引用数（唯一）']).toBe('≥ 2');
      object.references = {
        ...original,
        coverage: 'restricted',
        securityPolicies: 2,
      };
      expect(
        output({ keyword: 'PAY_APP_NET' }).records[0]['安全策略引用数（唯一）'],
      ).toBe('受限');
    } finally {
      object.references = original;
    }
    expect(
      output({ keyword: 'LEGACY_CRM_NET' }).records[0][
        '安全策略引用数（唯一）'
      ],
    ).toBe(0);
    expect(output({ keyword: 'PAY_PUBLIC_VIP' }).records[0]).toMatchObject({
      '安全策略引用数（唯一）': 0,
      'NAT 引用数': 1,
    });
    const count = output({ keyword: 'PAY_APP_NET' }).records[0];
    expect(count['安全策略引用数（唯一）']).toBe(4);
  });

  it('does not invent static members or addresses for dynamic, FQDN or application-default definitions', () => {
    const dynamic = output({ kind: 'address-group', keyword: 'DMZ_AUTO' })
      .records[0];
    expect(dynamic['直接成员（完整）']).toContain('运行成员未采集');
    expect(dynamic['组定义 / 匹配条件（完整）']).toContain('update-client');
    const services = output({ kind: 'service' }).records;
    expect(
      services.find(
        (record) => record['协议 / 端口定义（完整）'] === 'application-default',
      ),
    ).toBeDefined();
    expect(
      output({ kind: 'service', keyword: 'application-default' }).count,
    ).toBe(1);
    const updateRule = output({ kind: 'rule', keyword: 'DMZ_AUTO' }).records[0];
    expect(updateRule.解析证据说明).toContain('运行成员未采集');
  });
});

describe('download encoding boundaries', () => {
  it('uses UTF-8 BOM, CRLF records and quoted embedded commas, quotes and line breaks', () => {
    const text = encodeCsv(
      ['名称', '说明'],
      [
        ['A,"B"', '第一行\n第二行'],
        ['c', '含\r\n换行'],
      ],
    );
    expect([...new TextEncoder().encode(text).slice(0, 3)]).toEqual([
      239, 187, 191,
    ]);
    expect(text).toBe(
      '\uFEFF"名称","说明"\r\n"A,""B""","第一行\n第二行"\r\n"c","含\r\n换行"\r\n',
    );
    expect(() => encodeCsv(['a'], [['a', 'b']])).toThrow('CSV 列数量不一致');
  });

  it.each([
    '=1+2',
    '+SUM(A1:A2)',
    '-1+2',
    '@SUM(A1)',
    '  =1',
    '\t=1',
    '\r\n=1',
    '\u0000@cmd',
    '\u007f-1',
    '\uFEFF+1',
    '\tplain',
  ])('neutralizes spreadsheet formula/control prefix %j', (value) => {
    expect(csvCell(value)).toBe(`"'${value}"`);
  });

  it('preserves normal IP/port literals and names, and names the exact device, type, snapshot and Beijing time', () => {
    expect(csvCell('10.0.0.0/8')).toBe('"10.0.0.0/8"');
    expect(csvCell('TCP/8000-8010')).toBe('"TCP/8000-8010"');
    expect(csvCell('PAY-APP-TO-DB')).toBe('"PAY-APP-TO-DB"');
    expect(output().filename).toBe(
      'Motor_北京-生产边界-HA_地址_I101_S7001_20261207110405-UTC8.csv',
    );
    expect(() =>
      buildObjectCatalogExport(query, {
        canRead: true,
        exportedAt: new Date(Number.NaN),
      }),
    ).toThrow('导出时间无效');
  });
});
