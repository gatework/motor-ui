import { describe, expect, it } from 'vitest';
import {
  formatIpv4Range,
  parseIpv4Cidrs,
  previewZoneRanges,
} from './range-preview';

describe('explicit IPv4 zone binding preview', () => {
  it('subtracts a reserved block and exposes an equivalent CIDR set', () => {
    const result = previewZoneRanges('10.64.20.0/24', '10.64.20.0/28');
    expect(result.includedAddressCount).toBe(256);
    expect(result.removedAddressCount).toBe(16);
    expect(result.effectiveAddressCount).toBe(240);
    expect(result.ranges.map(formatIpv4Range)).toEqual([
      '10.64.20.16 — 10.64.20.255',
    ]);
    expect(result.effectiveCidrs).toEqual([
      '10.64.20.16/28',
      '10.64.20.32/27',
      '10.64.20.64/26',
      '10.64.20.128/25',
    ]);
  });

  it('deduplicates overlapping include/exclude entries before counting', () => {
    const result = previewZoneRanges(
      '10.0.0.0/24\n10.0.0.0/25\n10.0.0.0/24',
      '10.0.0.0/26\n10.0.0.0/27',
    );
    expect(result.includedAddressCount).toBe(256);
    expect(result.removedAddressCount).toBe(64);
    expect(result.effectiveAddressCount).toBe(192);
  });

  it('handles the entire IPv4 space and the upper /32 boundary without enumeration or signed overflow', () => {
    const result = previewZoneRanges('0.0.0.0/0', '255.255.255.255/32');
    expect(result.includedAddressCount).toBe(4_294_967_296);
    expect(result.effectiveAddressCount).toBe(4_294_967_295);
    expect(result.ranges.map(formatIpv4Range)).toEqual([
      '0.0.0.0 — 255.255.255.254',
    ]);
    expect(previewZoneRanges('255.255.255.255/32', '').effectiveCidrs).toEqual([
      '255.255.255.255/32',
    ]);
  });

  it('distinguishes an empty result from exclusions outside the included scope', () => {
    const empty = previewZoneRanges('10.0.0.0/24', '10.0.0.0/23');
    expect(empty.effectiveAddressCount).toBe(0);
    expect(empty.ranges).toEqual([]);
    expect(empty.outsideExclusionAddressCount).toBe(256);
    const unchanged = previewZoneRanges('10.0.0.0/24', '192.168.1.0/24');
    expect(unchanged.removedAddressCount).toBe(0);
    expect(unchanged.outsideExclusionAddressCount).toBe(256);
  });

  it('keeps exact route inference exclusions independent from explicit address membership', () => {
    const result = previewZoneRanges('10.0.0.0/24', '', '10.0.0.0/24');
    expect(result.effectiveAddressCount).toBe(256);
    expect(result.routeExclusionCidrs).toEqual(['10.0.0.0/24']);
  });

  it('merges adjacent intervals and splits a middle exclusion correctly', () => {
    const result = previewZoneRanges(
      '10.0.0.0/25\n10.0.0.128/25',
      '10.0.0.64/26',
    );
    expect(result.ranges.map(formatIpv4Range)).toEqual([
      '10.0.0.0 — 10.0.0.63',
      '10.0.0.128 — 10.0.0.255',
    ]);
    expect(result.effectiveCidrs).toEqual(['10.0.0.0/26', '10.0.0.128/25']);
  });

  it.each([
    '256.0.0.0/24',
    '10.0.0/24',
    '010.0.0.0/24',
    '10.0.0.0/33',
    '10.0.0.0/-1',
    '10.0.0.0/24.0',
    '10.0.0.0',
  ])('rejects invalid IPv4/prefix syntax: %s', (input) => {
    expect(() => parseIpv4Cidrs(input)).toThrow('有效的 IPv4 CIDR');
  });

  it('requires explicit correction of host bits and never treats unsupported IPv6 as zero', () => {
    expect(() => parseIpv4Cidrs('10.0.0.1/24')).toThrow('10.0.0.0/24');
    expect(() => previewZoneRanges('2001:db8::/32', '')).toThrow('IPv6');
    expect(() => previewZoneRanges('10.0.0.0/24', '2001:db8::/32')).toThrow(
      'IPv6',
    );
    expect(() => previewZoneRanges(' \n ', '')).toThrow('至少填写');
  });
});
