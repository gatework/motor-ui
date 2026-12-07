import type { DepartmentInput, DepartmentNode } from './departments.types';
import { request } from './http';

export type {
  DepartmentInput,
  DepartmentNode,
  DepartmentStatus,
} from './departments.types';

export function toDepartmentInput(
  node: DepartmentInput,
  changes: Partial<DepartmentInput> = {},
): DepartmentInput {
  return {
    parentId: changes.parentId === undefined ? node.parentId : changes.parentId,
    name: changes.name ?? node.name,
    sort: changes.sort ?? node.sort,
    leader: changes.leader ?? node.leader,
    phone: changes.phone ?? node.phone,
    email: changes.email ?? node.email,
    status: changes.status ?? node.status,
  };
}

export function getDepartmentTree() {
  return request<DepartmentNode[]>('/departments');
}
export function createDepartment(input: DepartmentInput) {
  return request<{ id: number }>('/departments', {
    method: 'POST',
    body: toDepartmentInput(input),
  });
}
export function updateDepartment(id: number, input: DepartmentInput) {
  return request<void>(`/departments/${id}`, {
    method: 'PUT',
    body: toDepartmentInput(input),
  });
}
export function deleteDepartment(id: number) {
  return request<void>(`/departments/${id}`, { method: 'DELETE' });
}
export function departmentChoices(
  nodes: DepartmentNode[],
  parent = '',
): { value: number; label: string; disabled: boolean }[] {
  return nodes.flatMap((node) => {
    const label = parent ? `${parent} / ${node.name}` : node.name;
    return [
      { value: node.id, label, disabled: node.status === 'disabled' },
      ...departmentChoices(node.children, label),
    ];
  });
}
