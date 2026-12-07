import {
  getNetworkDetails,
  getNetworkObject,
  ledgerRules,
  records,
} from './live/catalogue';
import type { FirewallObject } from './types';

export {
  getGroupMember,
  getNetworkDetails,
  getNetworkNatReferences,
  getNetworkObject,
  getNetworkRelations,
  getNetworkRuleReferences,
  getParentGroups,
} from './live/catalogue';
export const networkKinds = [
  'route',
  'interface',
  'zone',
  'rule',
  'static-nat',
  'dynamic-nat',
] as const;
export type NetworkKind = (typeof networkKinds)[number];
export const networkKindLabels: Record<NetworkKind, string> = {
  route: '路由',
  interface: '接口',
  zone: '安全区域',
  rule: '策略',
  'static-nat': '静态 NAT',
  'dynamic-nat': '动态 NAT',
};
export type NetworkValue = { value: string; objectId?: number };
type DetailBase = {
  objectId: number;
  nativeType: string;
  relatedIds: number[];
};
export type RouteDetails = DetailBase & {
  kind: 'route';
  stateSource: 'configuration';
  prefix: string;
  nextHop: string;
  interfaceId: number;
  virtualRouter: string;
  metric?: number;
  enabled?: boolean;
};
export type InterfaceDetails = DetailBase & {
  kind: 'interface';
  stateSource: 'configuration';
  addresses: string[];
  zoneId: number;
  virtualRouter: string;
  vlan?: number;
  enabled?: boolean;
  mtu?: number;
};
export type ZoneDetails = DetailBase & {
  kind: 'zone';
  interfaceIds: number[];
  networks: string[];
  protectionProfile: string;
};
export type NatDetails = DetailBase & {
  kind: 'static-nat' | 'dynamic-nat';
  position: number;
  fromZoneId: number;
  toZoneId: number;
  interfaceId: number;
  source: NetworkValue[];
  destination: NetworkValue[];
  service: NetworkValue[];
  translatedSource: NetworkValue[];
  translatedDestination: NetworkValue[];
  translatedService: NetworkValue[];
  translationDirection: 'source' | 'destination' | 'both' | 'none' | 'unknown';
  fromZones?: NetworkValue[];
  toZones?: NetworkValue[];
  conditions?: string[];
  reverseMapping?: string;
  translationLabel: string;
  translatedZoneId?: number;
  bidirectional: boolean;
  enabled: boolean;
};
export type NetworkDetails =
  | RouteDetails
  | InterfaceDetails
  | ZoneDetails
  | NatDetails;

export function getNetworkSearchText(object: FirewallObject): string {
  const detail = getNetworkDetails(object.id);
  const rule =
    object.kind === 'rule'
      ? ledgerRules.find((entry) => entry.id === object.id)
      : undefined;
  return [
    object.name,
    object.description,
    ...object.values,
    detail?.nativeType,
    ...(detail?.relatedIds.map((id) => records.get(id)?.name) ?? []),
    detail?.kind === 'route'
      ? [
          detail.prefix,
          detail.nextHop,
          detail.virtualRouter,
          detail.metric,
        ].join(' ')
      : '',
    detail?.kind === 'interface'
      ? [detail.virtualRouter, ...detail.addresses].join(' ')
      : '',
    detail?.kind === 'zone'
      ? detail.interfaceIds.map((id) => getNetworkObject(id)?.name).join(' ')
      : '',
    detail && 'translatedService' in detail
      ? [
          detail.translationLabel,
          detail.reverseMapping,
          ...(detail.conditions ?? []),
          ...[
            ...detail.source,
            ...detail.destination,
            ...detail.service,
            ...detail.translatedSource,
            ...detail.translatedDestination,
            ...detail.translatedService,
            ...(detail.fromZones ?? []),
            ...(detail.toZones ?? []),
          ].map((v) => v.value),
        ].join(' ')
      : '',
    rule
      ? `${rule.from} ${rule.to} ${Object.values(rule.definitions).flat().join(' ')}`
      : '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}
