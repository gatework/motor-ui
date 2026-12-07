import { describe, expect, it, vi } from 'vitest';
import {
  captureConsistency,
  type DeviceConfigActor,
  nextDeviceCollectionRun,
  retryDeviceCollection,
  saveDeviceCollectionSchedule,
} from '../src/services/motor/firemon/device-config';
import {
  CONFIG_FILE_MAX_BYTES,
  compareDeviceConfigs,
  parseDeviceConfig,
  redactDeviceConfig,
} from '../src/services/motor/firemon/device-config-parser';
import { api } from '../src/services/motor/firemon/live/api';

vi.mock('../src/services/motor/firemon/live/api', () => ({
  api: vi.fn(),
  all: vi.fn(),
}));
const admin: DeviceConfigActor = { id: 9, name: '测试', permissions: ['*'] };
const address = 'set vsys vsys1 address IMPORTED_NET ip-netmask 10.120.0.0/24';
describe('HA evidence from one capture', () => {
  const a = {
    instanceId: 10,
    complete: true,
    origin: 'capture',
    sourceDigest: 'config-a',
  };
  const b = { ...a, instanceId: 20 };
  it('compares the original configuration of every declared member', () => {
    expect(captureConsistency([10, 20], 2, [a, b])).toBe('一致');
    expect(
      captureConsistency([10, 20], 2, [a, { ...b, sourceDigest: 'config-b' }]),
    ).toBe('有差异');
  });
  it('keeps missing, imported and incomplete member evidence unknown', () => {
    expect(captureConsistency([10], 2, [a])).toBe('未知');
    expect(captureConsistency([10, 20], 2, [a])).toBe('未知');
    expect(
      captureConsistency([10, 20], 2, [a, { ...b, complete: false }]),
    ).toBe('未知');
    expect(
      captureConsistency([10, 20], 2, [a, { ...b, origin: 'import' }]),
    ).toBe('未知');
  });
});
describe('bounded PAN-OS parser and safe text', () => {
  it('recognizes quoted names, static lists, protocols and rules without inventing defaults', () => {
    const report = parseDeviceConfig(
      [
        '# export',
        address,
        'set vsys vsys1 address "APP NAME" description "quoted \\"value\\""',
        'set vsys vsys1 address-group SERVERS static [ IMPORTED_NET "APP NAME" ]',
        'set vsys vsys1 service TCP_TEST protocol tcp port 443,8000-8010',
        'set shared service-group WEB members [ TCP_TEST ]',
        'set vsys vsys1 zone APP network layer3 ae1.20',
        'set vsys vsys1 rulebase security rules APP-WEB source SERVERS',
        'set vsys vsys1 rulebase security rules APP-WEB action allow',
      ].join('\n'),
      'vsys1',
    );
    expect(report.status).toBe('ready');
    expect(report.recognized).toBe(8);
    expect(report.entities).toHaveLength(7);
    expect(
      report.entities.find((entity) => entity.name === 'SERVERS')?.fields
        .static,
    ).toEqual(['IMPORTED_NET', 'APP NAME']);
    expect(
      report.entities.find((entity) => entity.name === 'APP-WEB')?.fields,
    ).toEqual({ source: ['SERVERS'], action: ['allow'] });
    expect(
      report.entities.find((entity) => entity.name === 'APP-WEB')?.fields,
    ).not.toHaveProperty('application');
  });

  it('preserves unsupported lines and differentiates a partial parse from no valid evidence', () => {
    const line =
      'set network interface ethernet ethernet1/1 layer3 ip 203.0.113.2/24';
    const report = parseDeviceConfig(`${address}\n${line}`, 'vsys1');
    expect(report.status).toBe('partial');
    expect(report.unsupported).toBe(1);
    expect(report.displayText).toContain(line);
    expect(report.lines[1]).toMatchObject({ number: 2, status: 'unsupported' });
    expect(parseDeviceConfig(line, 'vsys1').status).toBe('failed');
    expect(parseDeviceConfig(' \n# only a comment', 'vsys1').status).toBe(
      'failed',
    );
  });

  it.each([
    'set vsys vsys2 address WRONG ip-netmask 10.1.0.0/24',
    'set vsys vsys1 address BROKEN ip-netmask 256.1.1.1/24',
    'set vsys vsys1 address BROKEN ip-netmask 10.1.1.1/33',
    'set vsys vsys1 address BROKEN ip-range 10.0.0.8-10.0.0.1',
    'set vsys vsys1 service BAD protocol udp port 65536',
    'set vsys vsys1 service BAD protocol tcp port 443-80',
    'set vsys vsys1 address-group BAD static [ A B',
    'set vsys vsys1 address BAD description "unterminated',
  ])(
    'rejects syntax/context errors before baseline replacement: %s',
    (line) => {
      const report = parseDeviceConfig(`${address}\n${line}`, 'vsys1');
      expect(report.status).toBe('failed');
      expect(report.invalid).toBe(1);
      expect(report.errors.length).toBeGreaterThan(0);
    },
  );

  it('redacts credentials and complete private-key blocks even in unknown commands', () => {
    const text = `${address}\nset mgt-config users admin phash NEVER-EXPOSE-THIS\nunknown password="ALSO-SECRET"\n-----BEGIN PRIVATE KEY-----\nPRIVATE-BASE64\n-----END PRIVATE KEY-----`;
    const report = parseDeviceConfig(text, 'vsys1');
    expect(report.status).toBe('partial');
    expect(report.redacted).toBe(5);
    expect(JSON.stringify(report)).not.toMatch(
      /NEVER-EXPOSE|ALSO-SECRET|PRIVATE-BASE64/u,
    );
    expect(redactDeviceConfig(text)).toContain(address);
    expect(report.displayText.split('\n')).toHaveLength(6);
  });

  it('bounds binary, large and excessive-line inputs before building a parsed model', () => {
    expect(parseDeviceConfig(`${address}\u0000`, 'vsys1').status).toBe(
      'failed',
    );
    expect(
      parseDeviceConfig('x'.repeat(CONFIG_FILE_MAX_BYTES + 1), 'vsys1').errors,
    ).toContain('文件超过 2 MiB 限制');
    expect(parseDeviceConfig('\n'.repeat(10_001), 'vsys1').errors).toContain(
      '配置超过 10,000 行限制',
    );
  });
});

describe('version comparison', () => {
  it('distinguishes an added service, modified address and deleted object in known fixture versions', () => {
    const previous = parseDeviceConfig(
      'set vsys vsys1 address PAY_DB ip-netmask 10.64.30.9/32\n# before\nset vsys vsys1 address OLD_CRM ip-netmask 10.0.0.1/32\n# after',
      'vsys1',
    );
    const current = parseDeviceConfig(
      'set vsys vsys1 address PAY_DB ip-netmask 10.64.30.10/32\n# before\n# after\nset vsys vsys1 service HTTPS protocol tcp port 443',
      'vsys1',
    );
    const diff = compareDeviceConfigs(previous, current);
    expect(diff).toMatchObject({ added: 1, changed: 1, removed: 1 });
    expect(
      diff.entities.find((entity) => entity.name === 'PAY_DB'),
    ).toMatchObject({ change: 'changed', fields: ['ip-netmask'] });
    expect(
      diff.rows.some(
        (row) =>
          row.left.includes('10.64.30.9/32') &&
          row.right.includes('10.64.30.10/32'),
      ),
    ).toBe(true);
    expect(
      diff.rows.some(
        (row) => row.kind === 'added' && row.right.includes('HTTPS'),
      ),
    ).toBe(true);
    expect(
      diff.rows.some(
        (row) => row.kind === 'removed' && row.left.includes('OLD_CRM'),
      ),
    ).toBe(true);
  });

  it('never restores sensitive text through a diff and handles identical empty lines', () => {
    const old = parseDeviceConfig(
      `${address}\nset password FIRST-SECRET\n\n`,
      'vsys1',
    );
    const next = parseDeviceConfig(
      `${address}\nset password SECOND-SECRET\n\n`,
      'vsys1',
    );
    const diff = compareDeviceConfigs(old, next);
    expect(diff.lineChanges).toBe(0);
    expect(JSON.stringify(diff)).not.toMatch(/FIRST-SECRET|SECOND-SECRET/u);
    expect(diff.rows).toHaveLength(4);
  });
});

describe('Motor collection transport', () => {
  it('saves a conditional schedule and calculates the daily Beijing boundary', async () => {
    const plan = {
      frequency: 'daily' as const,
      time: '02:00',
      intervalHours: 6,
      enabled: true,
    };
    expect(
      nextDeviceCollectionRun(plan, new Date('2026-12-07T18:00:00Z')),
    ).toBe('2026-12-08T18:00:00.000Z');
    await saveDeviceCollectionSchedule(admin, 37, plan, 9);
    expect(api).toHaveBeenLastCalledWith('/instances/37/collection-schedule', {
      method: 'PUT',
      body: { ...plan, version: 9 },
    });
  });
  it('retries the specified job through the server without resubmitting a batch', async () => {
    await retryDeviceCollection(admin, '87', 51);
    expect(api).toHaveBeenLastCalledWith('/collections/87/retry', {
      method: 'POST',
      body: { requestKey: expect.any(String), instanceId: 51 },
    });
  });
});
