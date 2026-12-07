import type { ChangeOrder } from '@/services/motor/firemon/change-workflow';

const attentionStatuses = new Set(['failed', 'unknown', 'returned']);
export function personalOrders(orders: ChangeOrder[], actorId: number) {
  return actorId > 0
    ? orders.filter((order) => order.requester.id === actorId)
    : [];
}
export function personalWorkSummary(orders: ChangeOrder[], actorId: number) {
  const mine = personalOrders(orders, actorId);
  return {
    pending: mine.filter((order) => order.status === 'pending_approval').length,
    queued: mine.filter((order) => order.status === 'queued').length,
    attention: mine.filter((order) => attentionStatuses.has(order.status))
      .length,
    running: mine.filter((order) => order.status === 'running').length,
    todo: mine
      .filter((order) => !['succeeded', 'cancelled'].includes(order.status))
      .sort(
        (left, right) =>
          Date.parse(right.updatedAt) - Date.parse(left.updatedAt),
      ),
  };
}
export function changeOrderPath(order: ChangeOrder) {
  const path = ['pending_approval', 'returned'].includes(order.status)
    ? '/firemon/approvals'
    : '/firemon/deployments';
  return `${path}?${new URLSearchParams({ orderId: order.id })}`;
}
