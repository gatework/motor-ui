import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useModel } from '@umijs/max';
import type {
  ChangeOrder,
  ChangeSubmitInput,
} from '@/services/motor/firemon/change-workflow';
import {
  listChangeOrders,
  loadChangeOrder,
  submitChangeOrder,
  updateOrder,
} from '@/services/motor/firemon/live/change-workspace';

export function useFiremonChangeWorkspace({
  enabled = true,
}: {
  enabled?: boolean;
} = {}) {
  const { initialState } = useModel('@@initialState');
  const actor = initialState?.currentUser;
  const actorId = actor?.id ?? 0;
  const scope = actor?.changeOrderScope === 'all' ? 'all' : 'own';
  const queryClient = useQueryClient();
  const location = useLocation();
  const orderId = new URLSearchParams(location.search).get('orderId');
  const queryKey = [
    'motor',
    'firemon',
    'change-workspace',
    actorId,
    scope,
  ] as const;
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => listChangeOrders(actorId, scope, signal),
    enabled: enabled && actorId > 0,
    staleTime: 10000,
    refetchInterval: (q) => {
      const orders = q.state.data?.orders;
      if (orders?.some((order) => order.status === 'running')) return 4000;
      return orders?.some((order) => order.status === 'pending_approval')
        ? 10000
        : false;
    },
  });
  const base = query.data?.orders.find((o) => o.id === orderId);
  const detail = useQuery({
    queryKey: [...queryKey, 'order', orderId, base?.revision, base?.updatedAt],
    queryFn: ({ signal }) => loadChangeOrder(String(orderId), base, signal),
    enabled: enabled && !!base && !!orderId,
    staleTime: 10000,
  });
  const orders =
    query.data?.orders.map((o) =>
      o.id === orderId && detail.data ? detail.data : o,
    ) ?? [];
  const requireActor = () => {
    if (!actorId) throw new Error('请先登录');
    return actorId;
  };
  const fresh = async (
    id: string,
    action: Parameters<typeof updateOrder>[1],
    body?: unknown,
  ) => {
    requireActor();
    const changed = await updateOrder(id, action, body);
    await queryClient.invalidateQueries({
      queryKey: ['motor', 'firemon', 'change-workspace', actorId],
    });
    const order = await loadChangeOrder(
      changed,
      orders.find((o) => o.id === changed),
    );
    return order;
  };
  const revision = (id: string) => {
    const order = orders.find((o) => o.id === id);
    if (!order) throw new Error('无法读取工单版本，请刷新。');
    return order.revision;
  };
  return {
    actor,
    canViewAll: scope === 'all',
    orders,
    notice: query.data?.notice,
    isLoading: query.isLoading,
    error: query.error ?? detail.error,
    reload: async () => {
      await query.refetch();
      if (base) await detail.refetch();
    },
    submit: async (input: ChangeSubmitInput): Promise<ChangeOrder> => {
      const order = await submitChangeOrder(requireActor(), input);
      await queryClient.invalidateQueries({
        queryKey: ['motor', 'firemon', 'change-workspace', actorId],
      });
      return order;
    },
    approve: (
      id: string,
      comment: string,
      windowStart: string,
      windowEnd: string,
    ) =>
      fresh(id, 'approval', {
        version: revision(id),
        comment,
        windowStart,
        windowEnd,
      }),
    returnForRevision: (id: string, reason: string) =>
      fresh(id, 'return', { version: revision(id), reason }),
    cancel: (id: string) => fresh(id, 'cancel'),
    run: (id: string) => fresh(id, 'execute', { version: revision(id) }),
    retry: (id: string) =>
      fresh(id, 'retry', {
        requestKey: crypto.randomUUID(),
        version: revision(id),
      }),
    reconcile: (id: string) =>
      fresh(id, 'reconcile', { version: revision(id) }),
  };
}
export default useFiremonChangeWorkspace;
