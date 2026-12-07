import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDepartment,
  type DepartmentNode,
  deleteDepartment,
  departmentChoices,
  getDepartmentTree,
  toDepartmentInput,
  updateDepartment,
} from '../../../../services/motor/departments';
import { request } from '../../../../services/motor/http';
import {
  departmentParentOptions,
  departmentPath,
  filterDepartmentTree,
  flattenDepartments,
} from '../service';

vi.mock('../../../../services/motor/http', () => ({ request: vi.fn() }));
const send = vi.mocked(request);
const branch = (
  id: number,
  name: string,
  parentId: number | null,
  children: DepartmentNode[] = [],
): DepartmentNode => ({
  id,
  name,
  parentId,
  children,
  sort: 10,
  leader: '',
  email: '',
  phone: '',
  status: 'active',
});
const roots = [
  branch(53, '总部', null, [
    branch(79, '网络', 53, [branch(81, '骨干', 79)]),
    branch(91, '运维', 53),
  ]),
];
beforeEach(() => send.mockReset());
describe('Motor department forest', () => {
  it('loads the forest, preserves ancestor context and prevents moving below a descendant', async () => {
    send.mockResolvedValueOnce(roots);
    const tree = await getDepartmentTree();
    expect(send).toHaveBeenCalledWith('/departments');
    expect(
      departmentPath(filterDepartmentTree(tree, '骨干'), 81).map((n) => n.id),
    ).toEqual([53, 79, 81]);
    expect(
      flattenDepartments(filterDepartmentTree(tree, '骨干')).some(
        (n) => n.id === 91,
      ),
    ).toBe(false);
    const edited = departmentParentOptions(tree, 79)[0].children?.[0];
    expect(edited?.disabled).toBe(true);
    expect(edited?.children?.[0].disabled).toBe(true);
    expect(departmentChoices(tree).map((n) => n.value)).toEqual([
      53, 79, 81, 91,
    ]);
  });
  it('sends only department input fields and maps ID-only creates and empty mutation responses', async () => {
    const input = toDepartmentInput(roots[0], { name: '新部门', parentId: 79 });
    send.mockResolvedValueOnce({ id: 128 });
    expect(await createDepartment(input)).toEqual({ id: 128 });
    expect(send).toHaveBeenLastCalledWith('/departments', {
      method: 'POST',
      body: input,
    });
    expect(input).not.toHaveProperty('children');
    await updateDepartment(128, input);
    expect(send).toHaveBeenLastCalledWith('/departments/128', {
      method: 'PUT',
      body: input,
    });
    await deleteDepartment(128);
    expect(send).toHaveBeenLastCalledWith('/departments/128', {
      method: 'DELETE',
    });
  });
  it('retains occupied or cyclic assignment errors supplied by Motor', async () => {
    send.mockRejectedValueOnce(
      Object.assign(new Error('有成员'), { reason: 'iam.department_in_use' }),
    );
    await expect(deleteDepartment(79)).rejects.toMatchObject({
      reason: 'iam.department_in_use',
    });
  });
});
