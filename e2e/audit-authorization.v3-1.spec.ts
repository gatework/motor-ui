import { expect, type Page, test } from '@playwright/test';

async function openAudit(
  page: Page,
  route: string,
  identity: 'admin' | 'auditor',
) {
  await page.goto(
    `/#${route}${route.includes('?') ? '&' : '?'}preview=1&previewUser=${identity}`,
  );
}

async function expectReadOnlyAudit(page: Page) {
  await expect(
    page.getByRole('region', { name: '审计日志工作区', exact: true }),
  ).toContainText('只读审计');
  await expect(page.getByRole('button', { name: /清理|删除/u })).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(
    page.getByRole('dialog', { name: '清理历史日志', exact: true }),
  ).toHaveCount(0);
}

test('AUD-V31-01 普通审计用户可查询和下钻两类日志，但没有任何删除入口', async ({
  page,
}) => {
  await openAudit(page, '/audit/operations', 'auditor');
  await expectReadOnlyAudit(page);
  await expect(
    page.getByRole('row').filter({ hasText: '调整角色授权' }),
  ).toBeVisible();
  await page
    .getByRole('row')
    .filter({ hasText: '调整角色授权' })
    .getByRole('button', { name: '详情', exact: true })
    .click();
  const detail = page.getByRole('dialog', { name: '操作详情', exact: true });
  await expect(detail).toContainText('req_20261207_a275db10');
  await expect(detail.getByRole('button', { name: /清理|删除/u })).toHaveCount(
    0,
  );
  await detail.getByRole('button', { name: '关闭', exact: true }).click();

  await page.getByLabel('操作人', { exact: true }).fill('linchen');
  await page.getByRole('button', { name: /查\s*询/u }).click();
  await expect(
    page.getByRole('row').filter({ hasText: 'linchen' }),
  ).toHaveCount(2);
  await expect(
    page.getByRole('row').filter({ hasText: '192.0.2.18' }),
  ).toHaveCount(0);
  await page.getByRole('tab', { name: /登录日志$/u }).click();
  await expectReadOnlyAudit(page);
  await expect(page.getByLabel('用户名', { exact: true })).toHaveValue(
    'linchen',
  );
  await expect(
    page.getByRole('row').filter({ hasText: 'linchen' }),
  ).toHaveCount(1);
  await page
    .getByRole('row')
    .filter({ hasText: 'linchen' })
    .getByRole('button', { name: '详情', exact: true })
    .click();
  const login = page.getByRole('dialog', { name: '登录详情', exact: true });
  await expect(login).toContainText('linchen');
  await expect(login.getByRole('button', { name: /清理|删除/u })).toHaveCount(
    0,
  );
});

test('AUD-V31-02 普通审计用户的清理深链与评审导航不能打开清理表单', async ({
  page,
}) => {
  await openAudit(page, '/audit/logins?panel=cleanup', 'auditor');
  await expectReadOnlyAudit(page);
  await expect(page.getByText('待二次验证', { exact: true })).toBeVisible();
  await page
    .getByRole('button', { name: '原型说明与页面导航', exact: true })
    .click();
  const help = page.getByRole('dialog', {
    name: 'Motor · 原型评审导航',
    exact: true,
  });
  await help.getByRole('tab', { name: /审计记录$/u }).click();
  await expect(
    help.getByRole('button', { name: '清理历史日志', exact: true }),
  ).toHaveCount(0);
  await expect(
    help.getByRole('button', { name: '操作日志', exact: true }),
  ).toBeVisible();
});

test('AUD-V31-03 获授权管理员确认范围后清理两类历史日志', async ({ page }) => {
  await openAudit(page, '/audit/operations', 'admin');
  await expect(
    page.getByRole('region', { name: '审计日志工作区', exact: true }),
  ).toContainText('管理员维护');
  await expect(page.getByText('共 8 条', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /清理历史日志$/u }).click();
  const cleanup = page.getByRole('dialog', {
    name: '清理历史日志',
    exact: true,
  });
  await expect(cleanup).toContainText('全部登录日志、全部操作日志');
  await expect(cleanup).toContainText('不受当前页面筛选条件影响');
  await cleanup.getByRole('button', { name: '确认清理', exact: true }).click();
  await expect(
    cleanup.getByText('请确认已知晓清理范围及不可恢复性'),
  ).toBeVisible();
  await cleanup.getByRole('checkbox').check();
  await cleanup.getByRole('button', { name: '确认清理', exact: true }).click();
  await expect(cleanup).not.toBeVisible();
  await expect(
    page.getByText('已清理 2 条历史日志', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('共 7 条', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /登录日志$/u }).click();
  await expect(page.getByText('共 7 条', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /清理历史日志$/u }),
  ).toBeVisible();
});
