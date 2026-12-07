import { describe, expect, it } from 'vitest';
import {
  addressInterval,
  evaluateRisks,
  exceptionState,
  type FlowSlice,
  findingNetworks,
  flowSummary,
  flowVolume,
  intersectFlow,
  intervalCIDRs,
  type PortDefinition,
  type RiskControl,
  type RiskException,
  type RiskPolicy,
  subtractFlow,
} from '../src/services/motor/firemon/risk-governance';
import {
  createInitialExceptions,
  initialControls,
  initialPorts,
  REVIEW_NEXT_DAY,
  REVIEW_TIME,
  riskPolicies,
} from './fixtures/risk-governance';

const policy: RiskPolicy = {
  id: 1,
  name: 'TEST',
  position: 1,
  from: 'APP',
  to: 'DB',
  action: 'allow',
  enabled: true,
  source: ['10.0.0.0/24'],
  destination: ['10.1.0.10/32'],
  services: ['TCP/20-30'],
  owner: 'team',
  fingerprint: 'p1',
  unresolved: [],
};
const control: RiskControl = {
  id: 'R1',
  name: 'test',
  version: 1,
  enabled: true,
  kind: 'ports',
  severity: 'high',
  fromZones: ['APP'],
  toZones: ['DB'],
  sourceNetworks: ['any'],
  destinationNetworks: ['any'],
  action: 'allow',
  portIds: ['ssh'],
  includeAnyService: true,
  rationale: 'test',
};
const ports: PortDefinition[] = [
  {
    id: 'ssh',
    name: 'SSH',
    protocol: 'TCP',
    ports: '22',
    purpose: 'management',
  },
];
const exception: RiskException = {
  id: 'E1',
  title: 'Approved host',
  controlId: 'R1',
  controlVersion: 1,
  policyId: 1,
  policyFingerprint: 'p1',
  sourceNetworks: ['10.0.0.1/32'],
  destinationNetworks: ['10.1.0.10/32'],
  services: ['TCP/22'],
  owner: 'team',
  reason: 'approved',
  startsAt: '2026-12-07T14:00:00+08:00',
  endsAt: '2026-12-07T15:00:00+08:00',
  state: 'approved',
  scopeMode: 'frozen',
  createdAt: REVIEW_TIME,
};
const evaluate = (
  changes: {
    policy?: Partial<RiskPolicy>;
    control?: Partial<RiskControl>;
    ports?: PortDefinition[];
    exceptions?: RiskException[];
    now?: string;
  } = {},
) =>
  evaluateRisks(
    [{ ...policy, ...changes.policy }],
    [{ ...control, ...changes.control }],
    changes.ports ?? ports,
    changes.exceptions ?? [],
    changes.now ?? REVIEW_TIME,
  );
const volume = (flows: FlowSlice[]) =>
  flows.reduce((total, flow) => total + flowVolume(flow), 0);

describe('risk detection contracts', () => {
  it('matches protocol and port range intersection instead of names', () => {
    const finding = evaluate({ ports: [{ ...ports[0], ports: '25-35' }] })[0];
    expect(flowSummary(finding.rawSlices).services).toEqual(['TCP/25-30']);
    expect(
      evaluate({ ports: [{ ...ports[0], protocol: 'UDP' }] }),
    ).toHaveLength(0);
  });
  it('ANY covers selected TCP and UDP services, but application-default is not fabricated', () => {
    const mixed = [
      ...ports,
      {
        id: 'snmp',
        name: 'SNMP',
        protocol: 'UDP' as const,
        ports: '161',
        purpose: 'monitoring',
      },
    ];
    const finding = evaluate({
      policy: { services: ['any'] },
      ports: mixed,
      control: { portIds: ['ssh', 'snmp'] },
    })[0];
    expect(flowSummary(finding.rawSlices).services).toEqual([
      'TCP/22',
      'UDP/161',
    ]);
    expect(
      evaluate({
        policy: { services: ['any'] },
        control: { includeAnyService: false },
      }),
    ).toHaveLength(0);
    const unresolved = evaluate({
      policy: {
        services: ['application-default'],
        unresolved: ['application-default'],
      },
    })[0];
    expect(unresolved.status).toBe('unknown');
    expect(unresolved.rawSlices).toEqual([]);
  });
  it('does not turn a proven non-match in one condition into an unknown match in another', () => {
    expect(
      evaluate({
        policy: {
          services: ['TCP/443'],
          unresolved: ['source: dynamic-group'],
        },
      }),
    ).toHaveLength(0);
    expect(
      evaluate({
        policy: { unresolved: ['destination: updates.example.net'] },
        control: { sourceNetworks: ['192.168.0.0/24'] },
      }),
    ).toHaveLength(0);
  });
  it('requires region, action, source and destination conditions together', () => {
    expect(evaluate({ control: { fromZones: ['OPS'] } })).toHaveLength(0);
    expect(evaluate({ control: { action: 'deny' } })).toHaveLength(0);
    expect(
      evaluate({ control: { destinationNetworks: ['10.2.0.0/24'] } }),
    ).toHaveLength(0);
    expect(
      volume(
        evaluate({ control: { sourceNetworks: ['10.0.0.0/25'] } })[0].rawSlices,
      ),
    ).toBe(128);
  });
  it('does not interpret missing conditions as any or disabled rules as enabled', () => {
    expect(evaluate({ control: { sourceNetworks: [] } })).toHaveLength(0);
    expect(evaluate({ control: { enabled: false } })).toHaveLength(0);
    expect(evaluate({ policy: { enabled: false } })).toHaveLength(0);
  });
  it('deduplicates overlapping object and port intervals before matching', () => {
    const finding = evaluate({
      policy: {
        source: ['10.0.0.0/24', '10.0.0.0/25'],
        services: ['TCP/20-30', 'TCP/22'],
      },
      ports: [...ports, { ...ports[0], id: 'ssh-copy' }],
      control: { portIds: ['ssh', 'ssh-copy'] },
    })[0];
    expect(volume(finding.rawSlices)).toBe(256);
  });
  it('editing a port definition changes findings immediately', () => {
    expect(evaluate()).toHaveLength(1);
    expect(evaluate({ ports: [{ ...ports[0], ports: '2222' }] })).toHaveLength(
      0,
    );
  });
  it('preserves unresolved FQDN/dynamic scope as unknown rather than safe', () => {
    const finding = evaluate({
      policy: { source: [], unresolved: ['dynamic address membership'] },
      control: { kind: 'unresolved', portIds: [] },
      exceptions: [{ ...exception, sourceNetworks: ['any'] }],
    })[0];
    expect(finding.status).toBe('unknown');
    expect(finding.exceptionIds).toEqual([]);
    expect(finding.reasons).toEqual(['dynamic address membership']);
  });
});

describe('limited exceptions', () => {
  it('uses start-inclusive and end-exclusive time boundaries', () => {
    expect(
      exceptionState(exception, '2026-12-07T13:59:59+08:00', control, policy),
    ).toBe('scheduled');
    expect(exceptionState(exception, exception.startsAt, control, policy)).toBe(
      'active',
    );
    expect(
      exceptionState(exception, '2026-12-07T14:59:59+08:00', control, policy),
    ).toBe('active');
    expect(exceptionState(exception, exception.endsAt, control, policy)).toBe(
      'expired',
    );
  });
  it('keeps residual traffic when only one host is exempted', () => {
    const finding = evaluate({ exceptions: [exception] })[0];
    expect(finding.status).toBe('partial');
    expect(volume(finding.rawSlices)).toBe(256);
    expect(volume(finding.effectiveSlices)).toBe(255);
    expect(finding.rawSlices).toEqual(evaluate()[0].rawSlices);
  });
  it('does not let an approved protocol exempt the other protocol', () => {
    const finding = evaluate({
      exceptions: [{ ...exception, services: ['UDP/22'] }],
    })[0];
    expect(finding.status).toBe('open');
    expect(finding.exceptionIds).toEqual([]);
  });
  it('keeps the original finding when the matching scope is fully excepted', () => {
    const finding = evaluate({
      exceptions: [{ ...exception, sourceNetworks: ['10.0.0.0/24'] }],
    })[0];
    expect(finding.status).toBe('excepted');
    expect(finding.rawSlices.length).toBeGreaterThan(0);
    expect(finding.effectiveSlices).toHaveLength(0);
  });
  it('expiry and revocation restore risk without deleting exception history', () => {
    const all = { ...exception, sourceNetworks: ['10.0.0.0/24'] };
    expect(
      evaluate({ exceptions: [all], now: exception.endsAt })[0].status,
    ).toBe('open');
    expect(
      evaluate({ exceptions: [{ ...all, state: 'revoked' }] })[0].status,
    ).toBe('open');
    expect(all.state).toBe('approved');
  });
  it('binds approval to its control identity and policy identity', () => {
    expect(
      evaluate({ exceptions: [{ ...exception, controlId: 'R2' }] })[0]
        .exceptionIds,
    ).toEqual([]);
    expect(
      evaluate({ exceptions: [{ ...exception, policyId: 2 }] })[0].exceptionIds,
    ).toEqual([]);
  });
  it('requires review after detection version or policy membership changes', () => {
    expect(
      exceptionState(
        exception,
        REVIEW_TIME,
        { ...control, version: 2 },
        policy,
      ),
    ).toBe('review');
    expect(
      exceptionState(exception, REVIEW_TIME, control, {
        ...policy,
        fingerprint: 'members-changed',
      }),
    ).toBe('review');
    expect(
      evaluate({ exceptions: [exception], control: { version: 2 } })[0].status,
    ).toBe('open');
  });
  it('rejects invalid or empty time windows', () => {
    expect(
      exceptionState(
        { ...exception, endsAt: exception.startsAt },
        REVIEW_TIME,
        control,
        policy,
      ),
    ).toBe('review');
    expect(
      exceptionState(
        { ...exception, endsAt: 'invalid' },
        REVIEW_TIME,
        control,
        policy,
      ),
    ).toBe('review');
  });
  it('subtracts multi-dimensional subranges without losing unrelated source, destination or service', () => {
    const whole: FlowSlice = {
      source: { start: 0, end: 3 },
      destination: { start: 0, end: 4 },
      protocol: 'TCP',
      ports: { start: 20, end: 30 },
    };
    const cut: FlowSlice = {
      source: { start: 1, end: 2 },
      destination: { start: 2, end: 3 },
      protocol: 'TCP',
      ports: { start: 22, end: 24 },
    };
    const residual = subtractFlow(whole, cut);
    expect(volume(residual)).toBe(flowVolume(whole) - flowVolume(cut));
    expect(residual.every((piece) => !intersectFlow(piece, cut))).toBe(true);
    for (let i = 0; i < residual.length; i++)
      for (let j = i + 1; j < residual.length; j++)
        expect(intersectFlow(residual[i], residual[j])).toBeUndefined();
  });
  it('overlapping exceptions never subtract unrelated traffic twice', () => {
    const first = { ...exception, sourceNetworks: ['10.0.0.0/25'] };
    const second = { ...exception, id: 'E2', sourceNetworks: ['10.0.0.64/26'] };
    const finding = evaluate({ exceptions: [first, second] })[0];
    expect(volume(finding.effectiveSlices)).toBe(128);
  });
});

describe('shared product scenarios', () => {
  it('reads the same rich policy definitions and preserves partial database exceptions', () => {
    const result = evaluateRisks(
      riskPolicies,
      initialControls,
      initialPorts,
      createInitialExceptions(),
      REVIEW_TIME,
    );
    expect(result).toHaveLength(4);
    expect(result.find((item) => item.id === 'RC-001:4201')?.status).toBe(
      'excepted',
    );
    const database = result.find((item) => item.id === 'RC-002:4202');
    expect(database?.status).toBe('partial');
    expect(flowSummary(database?.effectiveSlices ?? []).services).toEqual([
      'TCP/1433',
      'TCP/5432',
      'TCP/6379',
    ]);
  });
  it('time travel restores the remote management finding after its approved window', () => {
    const result = evaluateRisks(
      riskPolicies,
      initialControls,
      initialPorts,
      createInitialExceptions(),
      REVIEW_NEXT_DAY,
    );
    expect(result.find((item) => item.id === 'RC-001:4201')?.status).toBe(
      'open',
    );
    expect(result.find((item) => item.id === 'RC-004:4203')?.status).toBe(
      'unknown',
    );
  });
  it('accepts CIDR ranges but not fabricated addresses', () => {
    expect(addressInterval('10.0.0.1/24')).toEqual(
      addressInterval('10.0.0.0/24'),
    );
    expect(addressInterval('300.1.1.1')).toBeUndefined();
    expect(addressInterval('updates.example.net')).toBeUndefined();
    expect(addressInterval('any')).toEqual({ start: 0, end: 4294967295 });
  });
  it('prefills only the actual matched address scope, using lossless CIDRs', () => {
    const finding = evaluate({
      control: { ...control, sourceNetworks: ['10.0.0.128/25'] },
    })[0];
    expect(findingNetworks(finding.effectiveSlices, 'source')).toEqual([
      '10.0.0.128/25',
    ]);
    expect(intervalCIDRs({ start: 1, end: 6 })).toEqual([
      '0.0.0.1/32',
      '0.0.0.2/31',
      '0.0.0.4/31',
      '0.0.0.6/32',
    ]);
  });
  it('converts the full IPv4 range without expanding billions of hosts', () => {
    expect(intervalCIDRs({ start: 0, end: 4294967295 })).toEqual(['0.0.0.0/0']);
  });
});
