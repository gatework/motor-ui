import { describe, expect, it } from 'vitest';
import { objects as coreObjects } from './fixtures/streamlined/demo';
import {
  getNetworkDetails,
  getNetworkNatReferences,
  getNetworkObject,
  getNetworkRelations,
  getNetworkRuleReferences,
  getNetworkSearchText,
  networkKinds,
  networkObjects,
} from './fixtures/streamlined/network-catalog';
import {
  additionalCatalogObjects,
  ledgerRules,
} from './fixtures/streamlined/policy-ledger';

describe('network catalog navigation and evidence contracts', () => {
  it('keeps six specialized kinds and every policy identity without truncating the searchable model', () => {
    expect(new Set(networkObjects.map((object) => object.kind))).toEqual(
      new Set(networkKinds),
    );
    expect(
      networkObjects
        .filter((object) => object.kind === 'rule')
        .map((object) => object.id),
    ).toEqual(ledgerRules.map((rule) => rule.id));
    const all = [
      ...coreObjects,
      ...additionalCatalogObjects,
      ...networkObjects,
    ];
    expect(new Set(all.map((object) => object.id)).size).toBe(all.length);
    const operations = getNetworkObject(4201);
    expect(operations).toBeDefined();
    if (!operations) throw new Error('Expected operations policy');
    expect(getNetworkSearchText(operations)).toContain('10.80.10.18/32');
    expect(getNetworkSearchText(operations)).toContain('tcp/8000-8010');
    expect(getNetworkSearchText(operations)).toContain('ops_breakglass');
  });

  it('counts a same-zone policy once while retaining both source and destination evidence', () => {
    const references = getNetworkRuleReferences(5001);
    expect(new Set(references.map((rule) => rule.id)).size).toBe(
      references.length,
    );
    expect(references.filter((rule) => rule.id === 4108)).toHaveLength(1);
    expect(references.find((rule) => rule.id === 4108)?.paths).toEqual([
      '源区域 → APP',
      '目的区域 → APP',
    ]);
    expect(references.some((rule) => rule.id === 4199)).toBe(false);
    expect(getNetworkObject(5001)?.references.securityPolicies).toBe(
      references.length,
    );
  });

  it('resolves every relation in the same snapshot and navigates interface-zone-route relationships in both directions', () => {
    for (const object of networkObjects) {
      const detail = getNetworkDetails(object.id);
      for (const id of detail?.relatedIds ?? []) {
        const related = getNetworkObject(id);
        expect(related, `${object.name} → ${id}`).toBeDefined();
        expect(related?.snapshotId).toBe(object.snapshotId);
        expect(
          getNetworkRelations(object.id).some((entry) => entry.id === id),
        ).toBe(true);
        expect(
          getNetworkRelations(id).some((entry) => entry.id === object.id),
        ).toBe(true);
      }
    }
    expect(getNetworkRelations(5101).map((object) => object.id)).toEqual(
      expect.arrayContaining([5007, 5201, 5301, 5401, 5402]),
    );
  });

  it('treats route and interface flags as configuration and does not fabricate zero security use for other network types', () => {
    for (const object of networkObjects.filter(
      (entry) => entry.kind !== 'zone',
    )) {
      expect(object.references.securityPolicies).toBeNull();
      expect(object.references.coverage).toBe('unknown');
      expect(getNetworkRuleReferences(object.id)).toEqual([]);
      const detail = getNetworkDetails(object.id);
      if (detail?.kind === 'interface' || detail?.kind === 'route') {
        expect(detail.stateSource).toBe('configuration');
        expect(detail).not.toHaveProperty('online');
        expect(detail).not.toHaveProperty('operationalStatus');
      }
    }
    expect(getNetworkDetails(5204)).toMatchObject({
      kind: 'route',
      enabled: false,
      metric: 30,
    });
  });

  it('preserves NAT matching and translation directions plus native distinctions', () => {
    expect(getNetworkDetails(5301)).toMatchObject({
      kind: 'static-nat',
      nativeType: 'destination-translation',
      translationDirection: 'destination',
      fromZoneId: 5007,
      toZoneId: 5007,
      translatedZoneId: 5003,
      destination: [{ value: '203.0.113.20/32', objectId: 1005 }],
      translatedDestination: [{ value: '10.64.40.10/32', objectId: 1006 }],
      bidirectional: false,
    });
    expect(getNetworkDetails(5401)).toMatchObject({
      kind: 'dynamic-nat',
      nativeType:
        'source-translation / dynamic-ip-and-port / translated-address',
      translatedSource: [{ value: '203.0.113.100–203.0.113.110' }],
      translatedService: [
        { value: '目的端口保持 TCP/80、TCP/443' },
        { value: '动态分配源端口（PAT）' },
      ],
      translationDirection: 'source',
    });
    expect(getNetworkDetails(5402)).toMatchObject({
      kind: 'dynamic-nat',
      nativeType:
        'source-translation / dynamic-ip-and-port / interface-address',
      translatedSource: [
        { value: '203.0.113.2（ethernet1/1）', objectId: 5101 },
      ],
    });
  });

  it('counts NAT use for both sides and nested members, without treating inferred destination zone as an explicit NAT reference', () => {
    expect(getNetworkNatReferences(1005).map((object) => object.id)).toEqual([
      5301,
    ]);
    expect(getNetworkNatReferences(1006).map((object) => object.id)).toEqual([
      5301,
    ]);
    expect(getNetworkNatReferences(2001).map((object) => object.id)).toEqual([
      5401,
    ]);
    expect(getNetworkNatReferences(2004).map((object) => object.id)).toEqual([
      5401,
    ]);
    expect(getNetworkNatReferences(2011).map((object) => object.id)).toEqual([
      5401,
    ]);
    expect(getNetworkNatReferences(5003).map((object) => object.id)).toEqual([
      5402,
    ]);
    expect(getNetworkNatReferences(1004)).toEqual([]);
    expect(getNetworkNatReferences(999999)).toEqual([]);
  });
});
