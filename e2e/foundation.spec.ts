import { expect, type Page, test } from '@playwright/test';

async function open(page: Page, route: string) {
  await page.goto(
    '/#' + route + (route.includes('?') ? '&' : '?') + 'preview=1',
  );
}

test('用户编辑保护草稿并保留已停用角色', async ({ page }) => {
  await open(page, '/system/users?panel=edit');
  const drawer = page.getByRole('dialog', { name: '编辑用户', exact: true });
  await drawer.getByLabel('姓名', { exact: true }).fill('陈昱 · 联动验证');
  await drawer.getByRole('button', { name: /^取\s*消$/ }).click();
  await expect(
    page.getByRole('dialog', { name: '放弃本次用户修改？', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(drawer.getByLabel('姓名', { exact: true })).toHaveValue(
    '陈昱 · 联动验证',
  );
  await drawer.getByRole('button', { name: /^保\s*存$/ }).click();
  await expect(page.getByText('用户信息已更新', { exact: true })).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: '陈昱 · 联动验证' });
  await expect(row).toContainText('只读访客 · 停用');
});

test('管理员重置先确认目标与两次密码一致', async ({ page }) => {
  await open(page, '/system/users?panel=reset&id=102');
  const modal = page.getByRole('dialog');
  await expect(modal).toContainText('陈昱（chenyu）');
  await expect(modal).toContainText('所有现有会话将失效');
  await modal.getByLabel('新密码', { exact: true }).fill('Review@2026');
  await modal.getByLabel('确认新密码', { exact: true }).fill('Mismatch@2026');
  await modal.getByRole('button', { name: '重置密码', exact: true }).click();
  await expect(modal.getByText('两次输入的密码不一致')).toBeVisible();
  await modal.getByLabel('确认新密码', { exact: true }).fill('Review@2026');
  await modal.getByRole('button', { name: '重置密码', exact: true }).click();
  await expect(
    page.getByText('密码已重置，该用户原有登录将失效'),
  ).toBeVisible();
});

test('角色授权保留草稿并提交变更摘要', async ({ page }) => {
  await open(page, '/system/roles?panel=grants&id=2');
  const drawer = page.getByRole('dialog', { name: '角色授权', exact: true });
  const row = drawer
    .locator('.ant-tree-treenode')
    .filter({ has: page.getByText('删除用户', { exact: true }) });
  await row.locator('.ant-tree-checkbox').click();
  await expect(drawer).toContainText('新增 1 / 移除 0');
  await drawer.getByRole('button', { name: /^取\s*消$/ }).click();
  await expect(
    page.getByRole('dialog', { name: '放弃本次授权修改？', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await drawer.getByRole('button', { name: '保存授权', exact: true }).click();
  await expect(page.getByText('角色权限已保存', { exact: true })).toBeVisible();
});

test('菜单草稿离开保护和版本冲突均可恢复', async ({ page }) => {
  await open(page, '/system/menus?scenario=conflict');
  await page.getByLabel('显示名称', { exact: true }).fill('用户与账号');
  await page.getByRole('link', { name: '角色管理', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: '离开菜单编辑？', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(page.getByLabel('显示名称', { exact: true })).toHaveValue(
    '用户与账号',
  );
  await page.getByRole('button', { name: '保存配置', exact: true }).click();
  await expect(page.getByText('配置版本冲突', { exact: true })).toBeVisible();
  await expect(page.getByLabel('显示名称', { exact: true })).toHaveValue(
    '用户与账号',
  );
  await page.getByRole('button', { name: '重新加载', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /确.*定/ })
    .click();
  await expect(page.getByLabel('显示名称', { exact: true })).toHaveValue(
    '用户管理',
  );
});

test('不兼容导航版本禁止写入', async ({ page }) => {
  await open(page, '/system/menus?scenario=manifest');
  await expect(page.getByText('前端与服务器的发布版本不一致')).toBeVisible();
  await expect(
    page.getByRole('button', { name: '保存配置', exact: true }),
  ).toBeDisabled();
  await expect(page.getByLabel('显示名称', { exact: true })).toBeDisabled();
});

test('审计区分MFA中间态并约束部分清理失败后的重试', async ({ page }) => {
  await open(page, '/audit/logins');
  await expect(page.getByText('待二次验证', { exact: true })).toBeVisible();
  await open(page, '/audit/operations?panel=cleanup&cleanupFailure=partial');
  const modal = page.getByRole('dialog');
  await expect(modal).toContainText('全部登录日志、全部操作日志');
  await modal.getByRole('button', { name: '确认清理', exact: true }).click();
  await expect(
    modal.getByText('请确认已知晓清理范围及不可恢复性'),
  ).toBeVisible();
  await modal.getByRole('checkbox').check();
  await modal.getByRole('button', { name: '确认清理', exact: true }).click();
  await expect(modal.getByText('清理结果需要核对')).toBeVisible();
  await expect(
    modal.getByRole('button', { name: '确认清理', exact: true }),
  ).toBeDisabled();
  await modal.getByRole('button', { name: '关闭并刷新', exact: true }).click();
  await expect(modal).not.toBeVisible();
});
