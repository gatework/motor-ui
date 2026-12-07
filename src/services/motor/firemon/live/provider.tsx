import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useModel } from '@umijs/max';
import { Alert, Button, Skeleton } from 'antd';
import { type ReactNode, useLayoutEffect, useState } from 'react';
import { hasPermission } from '@/utils/permission';
import { all, api } from './api';
import {
  activeScope,
  type CatalogueData,
  devices,
  type Edge,
  installCatalogue,
  type LiveDevice,
  ledgerRules,
  objects,
  projectDevices,
} from './catalogue';
import type {
  Appliance,
  Cluster,
  Instance,
  NativeObject,
  Snapshot,
} from './wire';

const kinds = [
  'address',
  'address_group',
  'service',
  'service_group',
  'route',
  'interface',
  'zone',
  'rule',
  'static_nat',
  'dynamic_nat',
  'schedule',
  'rule_binding',
  'policy_route',
];
const empty: LiveDevice[] = [];
export function useFiremonInventory() {
  const client = useQueryClient();
  return {
    devices,
    objects,
    ledgerRules,
    ...activeScope,
    refresh: () => client.invalidateQueries({ queryKey: ['motor-live'] }),
  };
}
export default function FiremonDataProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { initialState } = useModel('@@initialState'),
    user = initialState?.currentUser;
  const { pathname, search } = useLocation(),
    params = new URLSearchParams(search);
  const inWorkspace = pathname.startsWith('/firemon/'),
    enabled = Boolean(
      user &&
        (inWorkspace || pathname === '/workbench') &&
        hasPermission(user.permissions, 'network:firemon:list'),
    );
  const client = useQueryClient();
  const inventory = useQuery({
    queryKey: ['motor-live', user?.id, 'devices'],
    enabled,
    staleTime: 30000,
    queryFn: async ({ signal }) => {
      const [instances, appliances, clusters] = await Promise.all([
        all<Instance>('/instances', { signal }),
        all<Appliance>('/appliances', { signal }),
        all<Cluster>('/clusters', { signal }),
      ]);
      return projectDevices(instances, appliances, clusters);
    },
  });
  const list = enabled ? (inventory.data ?? empty) : empty;
  const raw = params.get('instanceId'),
    instance =
      raw === null ? list[0] : list.find((i) => String(i.instanceId) === raw);
  const rawSnap = params.get('snapshotId'),
    snap =
      rawSnap === null
        ? instance?.snapshotId
        : /^[1-9]\d*$/u.test(rawSnap)
          ? Number(rawSnap)
          : undefined;
  const detailNeeded =
    inWorkspace &&
    !!instance &&
    !!snap &&
    ![
      '/firemon/devices',
      '/firemon/approvals',
      '/firemon/deployments',
    ].includes(pathname);
  const cat = useQuery({
    queryKey: [
      'motor-live',
      user?.id,
      'catalogue',
      instance?.instanceId,
      snap,
      hasPermission(user?.permissions, 'network:firemon:query'),
    ],
    enabled: detailNeeded,
    staleTime: Infinity,
    queryFn: async ({ signal }): Promise<CatalogueData> => {
      const snapshot = await api<Snapshot>(`/snapshots/${snap}`, { signal });
      if (snapshot.instanceId !== instance?.instanceId)
        throw new Error('所选快照属于其他实例。');
      const [edges, ...pages] = await Promise.all([
        all<Edge>(`/snapshots/${snap}/relations`, { signal }),
        ...kinds
          .filter(
            (k) =>
              snapshot.objectCounts === undefined ||
              snapshot.objectCounts[k] > 0,
          )
          .map((k) =>
            all<NativeObject>(`/snapshots/${snap}/objects/${k}`, {
              signal,
              query: {
                withDetails: true,
                withEvidence: hasPermission(
                  user?.permissions,
                  'network:firemon:query',
                ),
              },
            }),
          ),
      ] as const);
      return { snapshot, edges, rows: pages.flat() };
    },
  });
  const current = detailNeeded ? cat.data : undefined,
    id = instance?.instanceId ?? 0;
  const [applied, setApplied] = useState<{
    list: LiveDevice[];
    id: number;
    current?: CatalogueData;
    actor?: number;
  }>();
  useLayoutEffect(() => {
    installCatalogue(list, id, current);
    setApplied({ list, id, current, actor: user?.id });
  }, [list, id, current, user?.id]);
  if (enabled && (inventory.isError || (detailNeeded && cat.isError)))
    return (
      <Alert
        type="error"
        showIcon
        title={(inventory.error ?? cat.error)?.message}
        action={
          <Button
            onClick={() =>
              void client.invalidateQueries({ queryKey: ['motor-live'] })
            }
          >
            重试
          </Button>
        }
      />
    );
  if (
    enabled &&
    (inventory.isPending ||
      (detailNeeded && cat.isPending) ||
      applied?.list !== list ||
      applied?.id !== id ||
      applied?.current !== current ||
      applied?.actor !== user?.id)
  )
    return <Skeleton active aria-label="载入防火墙数据" />;
  return <>{children}</>;
}
