import { api } from '@/services/motor/firemon/live/api';
import {
  getNetworkDetails,
  records,
} from '@/services/motor/firemon/live/catalogue';
import type { Coverage, Domain } from '@/services/motor/firemon/live/wire';
import { parseIpv4Cidrs, rangesToCidrs } from './range-preview';

export type ZoneValues = {
  included: string;
  excluded: string;
  protected: boolean;
  routeExclusions: string;
  reason: string;
};
export type ZoneSettings = Coverage & {
  explicitProtection: boolean;
  zoneNotes: Record<string, string>;
};
export type Drafts = Record<string, ZoneValues>;
const lines = (s: string) =>
  s
    .trim()
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
function cidrLines(networks: string[]) {
  return networks
    .flatMap((n) => {
      if (n.includes('/') || n.includes(':')) return [n];
      const [a, b] = n.split('-');
      if (!b) return [`${a}/32`];
      const start = parseIpv4Cidrs(`${a}/32`)[0].start,
        end = parseIpv4Cidrs(`${b}/32`)[0].end;
      return rangesToCidrs([{ start, end }]);
    })
    .join('\n');
}
export async function readSettings(
  instanceId: number,
  domainId: number,
  signal?: AbortSignal,
) {
  const [coverage, domains] = await Promise.all([
    api<ZoneSettings>(`/instances/${instanceId}/settings`, { signal }),
    api<Domain[]>('/domains', { signal }),
  ]);
  const domain = domains.find((d) => d.id === domainId);
  if (!domain) throw new Error('未找到此实例的防火墙管理域');
  return { coverage, domain };
}
export function zoneRows(coverage: ZoneSettings) {
  const objects = new Map(
    [...records.values()]
      .filter((o) => o.snapshotId === coverage.snapshotId && o.kind === 'zone')
      .map((o) => [o.nativeId, o.id]),
  );
  return coverage.zones.map((z) => {
    const id = objects.get(z.id);
    const detail = id ? getNetworkDetails(id) : undefined;
    return {
      key: z.id,
      label: z.name,
      id,
      networks: z.configuredNetworks ?? [],
      interfaceCount: detail?.kind === 'zone' ? detail.interfaceIds.length : 0,
    };
  });
}
export function zoneValues(
  coverage: ZoneSettings,
  domain: Domain,
  zone: string,
): ZoneValues {
  const row = coverage.zones.find((z) => z.id === zone);
  return {
    included: cidrLines(
      row?.boundNetworks?.length
        ? row.boundNetworks
        : (row?.configuredNetworks ?? []),
    ),
    excluded: cidrLines(row?.excludedNetworks ?? []),
    protected: coverage.origin === 'all' || !!row?.protected,
    routeExclusions: (domain.ignoredOwnershipRoutes ?? []).join('\n'),
    reason: coverage.zoneNotes?.[zone] ?? '',
  };
}
export function zoneUpdate(
  coverage: ZoneSettings,
  domain: Domain,
  drafts: Drafts,
  routeText: string,
) {
  const zoneNotes = { ...coverage.zoneNotes };
  const zoneBindings: Record<string, string[]> = {},
    zoneExclusions: Record<string, string[]> = {};
  const protectedZones = new Set(coverage.protectedZones);
  let protectionChanged = false;
  if (coverage.origin === 'all')
    for (const zone of coverage.zones) protectedZones.add(zone.id);
  for (const zone of coverage.zones) {
    const draft = drafts[zone.id];
    let included = zone.boundNetworks ?? [],
      excluded = zone.excludedNetworks ?? [];
    if (draft) {
      const original = zoneValues(coverage, domain, zone.id);
      if (draft.included.trim() !== original.included.trim())
        included = lines(draft.included);
      if (draft.excluded.trim() !== original.excluded.trim())
        excluded = lines(draft.excluded);
      if (
        coverage.origin === 'all' &&
        (draft.included.trim() !== original.included.trim() ||
          draft.excluded.trim() !== original.excluded.trim())
      )
        protectionChanged = true;
      if (draft.protected !== original.protected) {
        protectionChanged = true;
        if (draft.protected) protectedZones.add(zone.id);
        else protectedZones.delete(zone.id);
      }
      if (draft.reason.trim()) zoneNotes[zone.id] = draft.reason.trim();
      else delete zoneNotes[zone.id];
    }
    if (included.length) zoneBindings[zone.id] = included;
    if (excluded.length) zoneExclusions[zone.id] = excluded;
  }
  const routes = lines(routeText);
  const routeChange =
    [...routes].sort().join('\n') !==
    [...(domain.ignoredOwnershipRoutes ?? [])].sort().join('\n');
  return {
    version: coverage.version,
    snapshotId: coverage.snapshotId,
    zoneNotes,
    zoneBindings,
    zoneExclusions,
    explicitProtection: protectionChanged || coverage.explicitProtection,
    protectedZones: protectionChanged
      ? [...protectedZones]
      : coverage.protectedZones,
    protectedNetworks: coverage.protectedNetworks,
    ...(routeChange
      ? { domainRoutes: { version: domain.version, prefixes: routes } }
      : {}),
  };
}
export function saveZoneSettings(
  id: number,
  coverage: ZoneSettings,
  domain: Domain,
  drafts: Drafts,
  routes: string,
) {
  return api<ZoneSettings>(`/instances/${id}/settings`, {
    method: 'PUT',
    body: zoneUpdate(coverage, domain, drafts, routes),
  });
}
