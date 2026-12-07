import { expect, test } from '@playwright/test';

const pages = [
  ['/account/settings', '基本资料'],
  ['/workbench', '，你好'],
  ['/firemon/devices', '导出设备清单', 'label'],
  ['/firemon/objects', '查看对象内容、使用位置与原生配置'],
  ['/firemon/zone-bindings', '确定区域的地址归属'],
  ['/firemon/policies', '策略清单'],
  ['/firemon/policies/design', '我的申请'],
  ['/firemon/governance', '明确检查规则'],
  ['/firemon/approvals', '搜索申请工单', 'label'],
  ['/firemon/deployments', '查看审批工单'],
  ['/system/users', '用户列表'],
  ['/system/departments', '组织结构'],
  ['/system/roles', '角色列表'],
  ['/system/permissions', 'system:user:list'],
  ['/system/menus', '菜单导航树', 'label'],
  ['/audit/operations', '操作记录'],
  ['/audit/logins', '登录记录'],
] as const;

test('V3.3 的 17 个登录后入口显示各自的原版页面', async ({ page }) => {
  test.setTimeout(180_000);
  const token = process.env.MOTOR_E2E_TOKEN;
  if (!token) throw new Error('需配置联调管理员令牌 MOTOR_E2E_TOKEN');
  await page.addInitScript(
    (t) => sessionStorage.setItem('motor.accessToken', t),
    token,
  );
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/api/') && r.status() >= 400)
      errors.push(r.status() + ' ' + path);
  });
  for (const [path, text, lookup] of pages) {
    await test.step(path, async () => {
      await page.goto(path);
      const main = page.locator('main').first();
      const control =
        lookup === 'label' ? main.getByLabel(text) : main.getByText(text);
      await expect(control.first()).toBeVisible({ timeout: 15000 });
      expect(new URL(page.url()).pathname).toBe(path);
      expect(errors).toEqual([]);
    });
  }
});
