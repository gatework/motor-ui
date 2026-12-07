/** Department DTO fields verified against Motor internal/iam/department.go. */
export type DepartmentStatus = 'active' | 'disabled';

export interface DepartmentInput {
  parentId: number | null;
  name: string;
  sort: number;
  leader: string;
  phone: string;
  email: string;
  status: DepartmentStatus;
}

export interface DepartmentNode extends DepartmentInput {
  id: number;
  children: DepartmentNode[];
}

export type DepartmentRow = Omit<DepartmentNode, 'children'>;
