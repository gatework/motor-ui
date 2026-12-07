import { expect, type Page, test } from '@playwright/test';

async function open(page: Page, route: string) {
  await page.goto(`/#${route}${route.includes('?') ? '&' : '?'}preview=1`);
}

async function expectNoPageOverflow(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  const width = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: Math.max(
      document.documentElement.scrollWidth,
      document.body.scrollWidth,
    ),
  }));
  expect(width.document).toBeLessThanOrEqual(width.viewport + 1);
}

test('用户详情区分资料、组织与停用角色，并保留部门下钻上下文', async ({
  page,
}) => {
  await open(page, '/system/users?panel=detail&id=102');
  const detail = page.getByRole('dialog', { name: '用户详情', exact: true });
  await expect(
    detail.getByRole('heading', { name: '陈昱', exact: true }),
  ).toBeVisible();
  await expect(detail.getByText('账号启用', { exact: true })).toBeVisible();
  await expect(
    detail.getByRole('region', { name: '基本资料', exact: true }),
  ).toContainText('chenyu@example.com');
  const roles = detail.getByRole('region', { name: '角色与授权', exact: true });
  await expect(roles).toContainText('2 个已绑定角色');
  const disabled = roles.getByRole('listitem').filter({ hasText: '只读访客' });
  await expect(disabled).toContainText('已停用');
  await detail
    .getByRole('button', { name: '查看网络运维部', exact: true })
    .click();
  await expect(detail).not.toBeVisible();
  await expect(page).toHaveURL(/system\/departments\?departmentId=11/u);
  await expect(
    page.getByRole('tree', { name: '部门组织树', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: /查看成员$/u }).click();
  await expect(page).toHaveURL(/system\/users\?departmentId=11/u);
  await expect(page.getByRole('row').filter({ hasText: '陈昱' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: '王璟' })).toHaveCount(
    0,
  );
});

test('权限目录切换模块后展示对应权限，局部搜索可恢复', async ({ page }) => {
  await open(page, '/system/permissions');
  const tree = page.getByRole('tree', { name: '权限范围', exact: true });
  await expect(tree).toBeVisible();
  await tree.getByText('角色管理', { exact: true }).click();
  await expect(
    page.getByRole('cell', { name: 'system:role:query', exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole('cell', { name: 'system:user:list', exact: false }),
  ).toHaveCount(0);
  const search = page.getByRole('textbox', {
    name: '搜索当前模块权限',
    exact: true,
  });
  await search.fill('system:role:remove');
  await expect(
    page.getByRole('row').filter({ hasText: 'system:role:remove' }),
  ).toBeVisible();
  await expect(
    page.getByRole('row').filter({ hasText: 'system:role:query' }),
  ).toHaveCount(0);
  await search.fill('不存在的权限');
  await expect(
    page.getByRole('row').filter({ hasText: 'system:role:' }),
  ).toHaveCount(0);
  await search.fill('');
  await expect(
    page.getByRole('row').filter({ hasText: 'system:role:query' }),
  ).toBeVisible();
  const moduleSearch = page.getByRole('textbox', {
    name: '搜索功能模块',
    exact: true,
  });
  await moduleSearch.fill('审计');
  await expect(tree.getByText('审计日志', { exact: true })).toBeVisible();
  await expect(tree.getByText('用户管理', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '收起全部', exact: true }).click();
  await expect(tree.getByText('审计日志', { exact: true })).not.toBeVisible();
  await page.getByRole('button', { name: '展开全部', exact: true }).click();
  await expect(tree.getByText('审计日志', { exact: true })).toBeVisible();
  await moduleSearch.fill('');
  await expect(tree.getByText('用户管理', { exact: true })).toBeVisible();
});

test('部门搜索保留父路径，搜索结果仍可展开收起和选择', async ({ page }) => {
  await open(page, '/system/departments');
  const search = page.getByRole('textbox', { name: '搜索部门', exact: true });
  await search.fill('骨干');
  const tree = page.getByRole('tree', { name: '部门组织树', exact: true });
  await expect(tree.getByText('Motor 总部', { exact: true })).toBeVisible();
  await expect(tree.getByText('网络运维部', { exact: true })).toBeVisible();
  await expect(tree.getByText('骨干网络组', { exact: true })).toBeVisible();
  await expect(tree.getByText('园区网络组', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '收起全部', exact: true }).click();
  await expect(tree.getByText('骨干网络组', { exact: true })).not.toBeVisible();
  await page.getByRole('button', { name: '展开全部', exact: true }).click();
  await tree.getByText('骨干网络组', { exact: true }).click();
  await expect(page).toHaveURL(/departmentId=111/u);
  await search.fill('');
  await expect(tree.getByText('园区网络组', { exact: true })).toBeVisible();
  await expect(tree.getByRole('treeitem', { selected: true })).toContainText(
    '骨干网络组',
  );
});

test('菜单搜索命中分组时保留子节点，切换筛选不丢失编辑草稿', async ({
  page,
}) => {
  await open(page, '/system/menus');
  const search = page.getByRole('textbox', { name: '搜索菜单', exact: true });
  const tree = page.getByRole('tree', { name: '菜单导航树', exact: true });
  await search.fill('审计中心');
  await expect(tree.getByText('操作日志', { exact: true })).toBeVisible();
  await expect(tree.getByText('登录日志', { exact: true })).toBeVisible();
  await expect(tree.getByText('系统管理', { exact: true })).toHaveCount(0);
  await tree.getByText('登录日志', { exact: true }).click();
  const title = page.getByLabel('显示名称', { exact: true });
  await expect(title).toHaveValue('登录日志');
  await title.fill('登录记录');
  await expect(page.getByText('有未保存的修改', { exact: true })).toBeVisible();
  await search.fill('');
  await expect(title).toHaveValue('登录记录');
  await expect(tree.getByText('登录记录', { exact: true })).toBeVisible();
  await expect(tree.getByText('系统管理', { exact: true })).toBeVisible();
});

test('授权搜索仅修改可见权限，隐藏已选项和未保存草稿保持', async ({ page }) => {
  await open(page, '/system/roles?panel=grants&id=2');
  const drawer = page.getByRole('dialog', { name: '角色授权', exact: true });
  await expect(drawer).toContainText('已选 10 项操作权限');
  const search = drawer.getByRole('textbox', {
    name: '搜索权限名称或标识',
    exact: true,
  });
  await search.fill('删除用户');
  const tree = drawer.getByRole('tree', { name: '可分配权限', exact: true });
  await tree.getByText('删除用户', { exact: true }).click();
  await expect(drawer).toContainText('已选 11 项操作权限');
  await expect(drawer).toContainText('新增 1 / 移除 0');
  await drawer.getByRole('button', { name: '收起全部', exact: true }).click();
  await expect(tree.getByText('删除用户', { exact: true })).not.toBeVisible();
  await drawer.getByRole('button', { name: '展开全部', exact: true }).click();
  await expect(tree.getByText('删除用户', { exact: true })).toBeVisible();
  await search.fill('');
  await expect(
    tree.getByRole('treeitem').filter({ hasText: '查询用户列表' }),
  ).toHaveAttribute('aria-checked', 'true');
  await drawer.getByRole('button', { name: '取消', exact: true }).click();
  const confirm = page.getByRole('dialog', {
    name: '放弃本次授权修改？',
    exact: true,
  });
  await confirm.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(drawer).toContainText('新增 1 / 移除 0');
});

test('窄屏用户详情正文可读且编辑操作可达', async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 932 });
  await open(page, '/system/users?panel=detail&id=102');
  const detail = page.getByRole('dialog', { name: '用户详情', exact: true });
  await expect(
    detail.getByRole('region', { name: '基本资料', exact: true }),
  ).toBeVisible();
  await expect(
    detail.getByRole('button', { name: '编辑用户', exact: true }),
  ).toBeInViewport();
  await expectNoPageOverflow(page);
  const bounds = await detail.boundingBox();
  if (!bounds) throw new Error('用户详情没有可见边界');
  expect(bounds.x).toBeGreaterThanOrEqual(-1);
  expect(bounds.width).toBeLessThanOrEqual(431);
});

for (const screen of [
  { route: '/system/permissions', tree: '权限范围' },
  { route: '/system/departments', tree: '部门组织树' },
  { route: '/system/menus', tree: '菜单导航树' },
]) {
  test(`窄屏 ${screen.tree} 保留操作入口且无页面级横向溢出`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 430, height: 932 });
    await open(page, screen.route);
    await expect(
      page.getByRole('tree', { name: screen.tree, exact: true }),
    ).toBeVisible();
    await expectNoPageOverflow(page);
  });
}
