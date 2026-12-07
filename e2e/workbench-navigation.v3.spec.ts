import { expect, type Page, test } from '@playwright/test';
import type { ChangeOrder } from '../src/services/motor/firemon/change-workflow';

function route(page: Page) {
  return new URL(new URL(page.url()).hash.slice(1), 'http://motor.local');
}

async function openPreview(
  page: Page,
  path: string,
  identity: 'admin' | 'operator' = 'admin',
) {
  await page.goto(
    `/#${path}${path.includes('?') ? '&' : '?'}preview=1&previewUser=${identity}`,
  );
}

/** Inspect fixture evidence only; identity and all navigation use the UI. */
async function readOrders(page: Page, actorId: number): Promise<ChangeOrder[]> {
  await expect
    .poll(() =>
      page.evaluate(
        (id) =>
          Boolean(
            sessionStorage.getItem(
              `motor:firemon:change-workspace:v1:user:${id}`,
            ),
          ),
        actorId,
      ),
    )
    .toBe(true);
  return page.evaluate((id) => {
    const raw = sessionStorage.getItem(
      `motor:firemon:change-workspace:v1:user:${id}`,
    );
    if (!raw) throw new Error(`Work-order fixture for user ${id} is missing`);
    return JSON.parse(raw).orders;
  }, actorId);
}

async function openQuickNavigation(page: Page) {
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', {
    name: '快速打开页面',
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('textbox', { name: '搜索页面或功能', exact: true }),
  ).toBeFocused();
  return dialog;
}

async function expectAnalysisScope(
  page: Page,
  pathname: string,
  instanceId: string,
  snapshotId: string,
) {
  await expect.poll(() => route(page).pathname).toBe(pathname);
  await expect
    .poll(() => route(page).searchParams.get('instanceId'))
    .toBe(instanceId);
  await expect
    .poll(() => route(page).searchParams.get('snapshotId'))
    .toBe(snapshotId);
  // No object, rule, view, search, return-path or demo-identity parameters leak.
  expect([...route(page).searchParams.keys()].sort()).toEqual([
    'instanceId',
    'snapshotId',
  ]);
}

test('管理员工作台只统计本人待办，全部工单入口仍可查看其他申请人', async ({
  page,
}) => {
  // Seed the ordinary user's legitimate workspace first, then switch via the
  // documented preview entrance. Do not write or fabricate work-order records.
  await openPreview(page, '/workbench', 'operator');
  await expect(page.getByText('陈悦，你好', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^处理工单 /u })).toHaveCount(
    2,
  );
  const foreign = await readOrders(page, 2);
  expect(foreign.length).toBeGreaterThan(0);

  await openPreview(page, '/workbench', 'admin');
  // A same-document hash change does not run getInitialState. The documented
  // preview identity switch requires a reload; retain both users' task fixtures.
  await page.reload();
  await expect(page.getByText('林辰，你好', { exact: true })).toBeVisible();
  await expect(page.getByText('管理员视图', { exact: true })).toBeVisible();
  const own = await readOrders(page, 1);
  const actionable = own.filter(
    (order) => !['succeeded', 'cancelled'].includes(order.status),
  );
  await expect(page.getByRole('button', { name: /^处理工单 /u })).toHaveCount(
    Math.min(actionable.length, 6),
  );
  for (const order of actionable.slice(0, 6)) {
    await expect(page.getByText(order.number, { exact: true })).toBeVisible();
  }
  for (const order of foreign) {
    await expect(page.getByText(order.number, { exact: true })).toHaveCount(0);
  }
  const queued = own.filter((order) => order.status === 'queued');
  const queuedMetric = page
    .getByRole('button', { name: '查看我的待下发', exact: true })
    .locator('..')
    .locator('..');
  await expect(
    queuedMetric.getByText(String(queued.length), { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: '查看我的待下发', exact: true })
    .click();
  await expect(page.getByRole('button', { name: /^处理工单 /u })).toHaveCount(
    Math.min(queued.length, 6),
  );

  await page.getByRole('button', { name: '查看全部工单', exact: true }).click();
  await expect.poll(() => route(page).pathname).toBe('/firemon/approvals');
  await expect.poll(() => route(page).searchParams.get('tab')).toBe('all');
  for (const order of [...own, ...foreign]) {
    await expect(
      page.getByRole('button', { name: order.number, exact: true }),
    ).toBeVisible();
  }
});

test('普通运维的快速导航只展示可访问页面，并可搜索与关闭', async ({ page }) => {
  await openPreview(page, '/workbench', 'operator');
  await expect(page.getByText('陈悦，你好', { exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /系统管理$/u })).toHaveCount(
    0,
  );
  await expect(page.getByRole('menuitem', { name: /审计中心$/u })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('menuitem', { name: /网络安全$/u }),
  ).toBeVisible();
  const quick = await openQuickNavigation(page);
  await expect(
    quick.getByRole('button', { name: '打开对象查询', exact: true }),
  ).toBeVisible();
  await expect(
    quick.getByRole('button', { name: '打开个人设置', exact: true }),
  ).toBeVisible();
  for (const name of [
    '用户管理',
    '部门管理',
    '角色管理',
    '权限目录',
    '菜单管理',
    '操作日志',
    '登录日志',
  ]) {
    await expect(
      quick.getByRole('button', { name: `打开${name}`, exact: true }),
    ).toHaveCount(0);
  }
  await quick
    .getByRole('textbox', { name: '搜索页面或功能', exact: true })
    .fill('用户管理');
  await expect(
    quick.getByText('没有匹配的可访问页面', { exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(quick).not.toBeVisible();
  expect(route(page).pathname).toBe('/workbench');
});

test('Ctrl+K 搜索密码后按 Enter 可进入个人设置', async ({ page }) => {
  await openPreview(page, '/workbench', 'operator');
  await expect(page.getByText('陈悦，你好', { exact: true })).toBeVisible();
  const quick = await openQuickNavigation(page);
  const search = quick.getByRole('textbox', {
    name: '搜索页面或功能',
    exact: true,
  });
  await search.fill('密码');
  await expect(
    quick.getByRole('button', { name: '打开个人设置', exact: true }),
  ).toBeVisible();
  await search.press('Enter');
  await expect(quick).not.toBeVisible();
  await expect.poll(() => route(page).pathname).toBe('/account/settings');
  await expect(page.getByRole('menuitem', { name: '安全设置' })).toBeVisible();
  const identity = page.getByRole('complementary', {
    name: '组织身份',
    exact: true,
  });
  await expect(identity).toContainText('陈悦');
  await expect(identity).toContainText('@netops');
  await expect(identity).not.toContainText('@admin');
});

test('侧栏跨分析页导航保留非默认设备和快照，清除对象选择', async ({ page }) => {
  await openPreview(
    page,
    '/firemon/objects?instanceId=102&snapshotId=7002&kind=address&objectId=1001&view=native&keyword=APP',
  );
  await expect(
    page.getByRole('combobox', { name: '选择防火墙实例', exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: '策略工作台', exact: true }).click();
  await expectAnalysisScope(page, '/firemon/policies', '102', '7002');
  await expect(page.getByText('当前实例尚无策略台账样例')).toBeVisible();
});

test('快速导航跨分析页只携带当前设备和快照，不携带对象或视图定位', async ({
  page,
}) => {
  await openPreview(
    page,
    '/firemon/objects?instanceId=102&snapshotId=7002&kind=service&objectId=2001&view=references&keyword=HTTPS',
    'operator',
  );
  await expect(
    page.getByRole('combobox', { name: '选择防火墙实例', exact: true }),
  ).toBeVisible();
  const quick = await openQuickNavigation(page);
  const search = quick.getByRole('textbox', {
    name: '搜索页面或功能',
    exact: true,
  });
  await search.fill('风险与收敛');
  await search.press('Enter');
  await expect(quick).not.toBeVisible();
  await expectAnalysisScope(page, '/firemon/governance', '102', '7002');
});

test('无效快照经快速导航原样保留，不静默切回完整样例', async ({ page }) => {
  await openPreview(
    page,
    '/firemon/objects?instanceId=102&snapshotId=invalid&objectId=1001&kind=address',
  );
  await expect(
    page.getByRole('combobox', { name: '选择防火墙实例', exact: true }),
  ).toBeVisible();
  const quick = await openQuickNavigation(page);
  await quick
    .getByRole('button', { name: '打开策略工作台', exact: true })
    .click();
  await expectAnalysisScope(page, '/firemon/policies', '102', 'invalid');
  await expect(
    page.getByText(
      '当前页面不会静默使用另一份快照。请明确选择有效实例和快照后继续。',
    ),
  ).toBeVisible();
});

test('首次正常登录完成 MFA 后默认进入工作台', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => route(page).pathname).toBe('/user/login');
  await page.getByLabel('用户名', { exact: true }).fill('admin');
  await page.getByLabel('密码', { exact: true }).fill('Motor@2026');
  const captcha = await page
    .getByRole('button', { name: /^验证码 \d{4}，点击刷新$/u })
    .getAttribute('aria-label');
  const code = captcha?.match(/\d{4}/u)?.[0];
  if (!code) throw new Error('The visible captcha was not available');
  await page
    .getByRole('textbox', { name: '图形验证码', exact: true })
    .fill(code);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect.poll(() => route(page).pathname).toBe('/user/mfa');
  expect(route(page).searchParams.get('preview')).toBeNull();
  await page.getByText('演示说明', { exact: true }).click();
  await page
    .getByRole('button', { name: '填入演示验证码', exact: true })
    .click();
  await page.getByRole('button', { name: '验证并登录', exact: true }).click();
  await expect.poll(() => route(page).pathname).toBe('/workbench');
  expect(route(page).searchParams.get('preview')).toBeNull();
  await expect(page.getByText('林辰，你好', { exact: true })).toBeVisible();
});
