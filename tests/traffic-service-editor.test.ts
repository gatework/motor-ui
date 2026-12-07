import { describe, expect, it } from 'vitest';
import {
  createTrafficDraftRow,
  validateTrafficRow,
} from '../src/services/motor/firemon/traffic-batch-input';
import {
  decodeServiceGroups,
  encodeServiceGroups,
} from '../src/services/motor/firemon/traffic-service-editor';

const valid = (value: ReturnType<typeof encodeServiceGroups>) =>
  validateTrafficRow(
    createTrafficDraftRow({
      source: '10.64.20.30',
      destination: '10.64.30.30',
      ...value,
    }),
  );

describe('same-demand service group contract', () => {
  it('qualifies every UDP token and keeps equal TCP/UDP port numbers distinct', () => {
    const value = encodeServiceGroups([
      { protocol: 'tcp', ports: '53,443,8443' },
      { protocol: 'udp', ports: '53,123,8000-8002' },
    ]);
    expect(valid(value).normalized?.services).toEqual([
      'TCP/53',
      'TCP/443',
      'TCP/8443',
      'UDP/53',
      'UDP/123',
      'UDP/8000-8002',
    ]);
    expect(valid(value).normalized?.combinationCount).toBe(6);
  });
  it('decodes imported mixed values without rewriting or merging the stored raw ranges', () => {
    const raw = {
      protocol: 'udp' as const,
      ports: 'TCP/8443\n53,123\nTCP/443',
    };
    const before = structuredClone(raw);
    const groups = decodeServiceGroups(raw);
    expect(raw).toEqual(before);
    expect(groups).toEqual([
      { protocol: 'tcp', ports: '8443, 443' },
      { protocol: 'udp', ports: '53, 123' },
    ]);
    expect(valid(encodeServiceGroups(groups)).normalized?.services).toEqual(
      valid(raw).normalized?.services,
    );
  });
  it('does not drop an unfinished group or invalid value when other fields are edited', () => {
    for (const ports of ['', 'ANY', '65536', '8002-8000']) {
      const value = encodeServiceGroups([
        { protocol: 'tcp', ports: '443' },
        { protocol: 'udp', ports },
      ]);
      expect(valid(value).valid).toBe(false);
      expect(valid(encodeServiceGroups(decodeServiceGroups(value))).valid).toBe(
        false,
      );
    }
  });
  it('keeps IP exclusive and retains malformed protocol tokens for validation', () => {
    expect(
      valid(encodeServiceGroups([{ protocol: 'ip', ports: '' }])).normalized
        ?.services,
    ).toEqual(['IP']);
    expect(
      valid(
        encodeServiceGroups([
          { protocol: 'ip', ports: '' },
          { protocol: 'tcp', ports: '443' },
        ]),
      ).valid,
    ).toBe(false);
    for (const ports of ['TCP/443,TCP/', 'IP/', 'ICMP/8']) {
      const value = { protocol: 'tcp' as const, ports };
      expect(valid(value).valid).toBe(false);
      expect(valid(encodeServiceGroups(decodeServiceGroups(value))).valid).toBe(
        false,
      );
    }
  });
});
