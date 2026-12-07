/** Unified read model for the product prototype; identities stay scoped. */
import {
  objects as coreObjects,
  getRuleReferences as coreReferences,
} from './demo';
import {
  getNetworkNatReferences,
  getNetworkRuleReferences,
  getNetworkSearchText,
  networkKinds,
  networkObjects,
} from './network-catalog';
import {
  additionalCatalogObjects,
  getAdditionalRuleReferences,
} from './policy-ledger';
import type { FirewallObject } from '../../../src/services/motor/firemon/types';

export const objectTypes: Array<{
  value: FirewallObject['kind'];
  label: string;
}> = [
  { value: 'address', label: '地址' },
  { value: 'address-group', label: '地址组' },
  { value: 'service', label: '服务' },
  { value: 'service-group', label: '服务组' },
  { value: 'zone', label: '安全区域' },
  { value: 'interface', label: '接口' },
  { value: 'route', label: '路由' },
  { value: 'rule', label: '策略' },
  { value: 'static-nat', label: '静态 NAT' },
  { value: 'dynamic-nat', label: '动态 NAT' },
];

export const objects: FirewallObject[] = [
  ...coreObjects,
  ...additionalCatalogObjects,
  ...networkObjects,
].map((object) => ({
  ...object,
  references: {
    ...object.references,
    natPolicies: getNetworkNatReferences(object.id).length,
  },
}));

export function getRuleReferences(objectId: number) {
  if (additionalCatalogObjects.some((entry) => entry.id === objectId))
    return getAdditionalRuleReferences(objectId);
  if (networkObjects.some((entry) => entry.id === objectId))
    return getNetworkRuleReferences(objectId);
  return coreReferences(objectId);
}

export type ObjectCatalogQuery = {
  keyword?: string;
  kind?: string;
  instanceId?: number;
  snapshotId?: number | null;
  scope?: string;
};

/** One committed-filter predicate for the table, its total and CSV export. */
export function getObjectCatalogMatches(params: ObjectCatalogQuery) {
  const query = params.keyword?.trim().toLowerCase();
  const networkKind = networkKinds.some((kind) => kind === params.kind);
  return params.instanceId === 101
    ? objects.filter(
        (object) =>
          (params.snapshotId === undefined ||
            object.snapshotId === params.snapshotId) &&
          (!params.kind || object.kind === params.kind) &&
          (!query ||
            (networkKind
              ? getNetworkSearchText(object)
              : `${object.name} ${object.values.join(' ')} ${object.description}`.toLowerCase()
            ).includes(query)) &&
          (networkKind || !params.scope || object.scope === params.scope),
      )
    : [];
}

export async function listDemoObjects(
  params: ObjectCatalogQuery & {
    current?: number;
    pageSize?: number;
  },
) {
  const matches = getObjectCatalogMatches(params);
  const current = params.current ?? 1;
  const pageSize = params.pageSize ?? 20;
  return {
    data: matches.slice((current - 1) * pageSize, current * pageSize),
    total: matches.length,
    success: true,
  };
}
