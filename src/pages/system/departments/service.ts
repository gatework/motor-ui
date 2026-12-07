import type { DepartmentNode } from '@/services/motor/departments';

export function flattenDepartments(nodes: DepartmentNode[]): DepartmentNode[] {
  return nodes.flatMap((node) => [node, ...flattenDepartments(node.children)]);
}

export function departmentPath(
  nodes: DepartmentNode[],
  selectedId: number,
): DepartmentNode[] {
  for (const node of nodes) {
    if (node.id === selectedId) return [node];
    const path = departmentPath(node.children, selectedId);
    if (path.length) return [node, ...path];
  }
  return [];
}

/** Filter names, keeping ancestors so every search result retains its context. */
export function filterDepartmentTree(
  nodes: DepartmentNode[],
  keyword: string,
): DepartmentNode[] {
  const query = keyword.trim().toLocaleLowerCase();
  if (!query) return nodes;
  return nodes.flatMap((node) => {
    if (node.name.toLocaleLowerCase().includes(query)) return [node];
    const children = filterDepartmentTree(node.children, query);
    return children.length ? [{ ...node, children }] : [];
  });
}

export interface DepartmentOption {
  value: number;
  title: string;
  disabled?: boolean;
  children?: DepartmentOption[];
}

export function departmentParentOptions(
  nodes: DepartmentNode[],
  editingId?: number,
  ancestorDisabled = false,
): DepartmentOption[] {
  return nodes.map((node) => {
    const disabled = ancestorDisabled || node.id === editingId;
    return {
      value: node.id,
      title: node.name,
      disabled,
      children: departmentParentOptions(node.children, editingId, disabled),
    };
  });
}
