import { expect, type Page, test } from '@playwright/test';

const base = '/#/firemon/governance?preview=1&instanceId=101&snapshotId=7001';
const riskRow = (page: Page, name: string) =>
  page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name, exact: true }) });
const tab = (page: Page, name: string) =>
  page.getByRole('tab', { name: new RegExp(`^${name}`) });

async function open(page: Page, extra = '') {
  await page.goto(`${base}${extra}`);
  await expect(page.getByRole('button', { name: /重新检查$/ })).toBeVisible();
}

test('到期时刻恢复仍匹配的风险，并保留例外历史', async ({ page }) => {
  await open(page);
  await expect(
    page.getByRole('button', { name: '生产区远程管理端口暴露', exact: true }),
  ).toHaveCount(0);
  await expect(riskRow(page, '应用区到数据库的敏感服务')).toContainText(
    '部分例外',
  );
  await page.getByRole('button', { name: /查看到期后$/ }).click();
  await expect(riskRow(page, '生产区远程管理端口暴露')).toContainText(
    '例外到期后复现',
  );
  await tab(page, '例外管理').click();
  await expect(riskRow(page, '运维维护窗口')).toContainText('已到期');
  await expect(riskRow(page, '支付应用 MySQL 访问')).toContainText('生效中');
});

test('端口语义变更实际重算发现，原批准转为待复核', async ({ page }) => {
  await open(page, '&tab=controls');
  await page.getByRole('button', { name: /高危端口库$/ }).click();
  const library = page.getByRole('dialog', { name: /高危端口库$/ });
  await library.getByRole('button', { name: '编辑 SSH', exact: true }).click();
  const editor = page.getByRole('dialog', {
    name: '编辑高危端口',
    exact: true,
  });
  await editor.getByLabel('端口或区间', { exact: true }).fill('2222');
  await editor
    .getByRole('button', { name: '保存端口定义', exact: true })
    .click();
  await expect(editor).not.toBeVisible();
  await expect(library.getByText('TCP/2222', { exact: true })).toBeVisible();
  await library.getByRole('button', { name: /Close|关闭/ }).click();
  await tab(page, '例外管理').click();
  await expect(riskRow(page, '运维维护窗口')).toContainText('需复核');
  await tab(page, '风险发现').click();
  const row = riskRow(page, '生产区远程管理端口暴露');
  await expect(row).toContainText('TCP/3389');
  await expect(row).not.toContainText('TCP/22');
  await expect(row).toContainText('RC-001 · v4');
});

test('窄流量例外保留剩余风险，下钻返回保存草稿，到期再次发现', async ({
  page,
}) => {
  await open(page);
  await page
    .getByRole('button', { name: '生产区 SNMP 管理访问', exact: true })
    .click();
  let detail = page.getByRole('dialog', { name: '风险发现依据', exact: true });
  await detail
    .getByRole('button', { name: '为选定流量设置例外', exact: true })
    .click();
  const editor = page.getByRole('dialog', {
    name: '新增限时例外',
    exact: true,
  });
  await editor
    .getByLabel('例外名称', { exact: true })
    .fill('限定主机的 SNMP 维护');
  await editor.getByLabel('例外源地址', { exact: true }).fill('10.80.10.11/32');
  await editor
    .getByLabel('例外目的地址', { exact: true })
    .fill('10.90.20.11/32');
  await editor
    .getByLabel('例外原因 / 批准依据', { exact: true })
    .fill('仅批准一对主机临时核对 SNMP 采集，窗口结束后复查。');
  await editor.getByLabel('到期时间', { exact: true }).fill('2026-12-07 14:00');
  await editor.getByLabel('到期时间', { exact: true }).press('Enter');
  await editor
    .getByRole('button', { name: '保存限时例外', exact: true })
    .click();
  await expect(
    editor.getByText('到期时间必须晚于开始时间', { exact: true }),
  ).toBeVisible();
  await editor.getByLabel('到期时间', { exact: true }).fill('2026-12-07 15:00');
  await editor.getByLabel('到期时间', { exact: true }).press('Enter');
  await editor
    .getByRole('button', { name: '保存限时例外', exact: true })
    .click();
  await expect(editor).not.toBeVisible();
  await expect(riskRow(page, '生产区 SNMP 管理访问')).toContainText('部分例外');
  await page
    .getByRole('button', { name: '生产区 SNMP 管理访问', exact: true })
    .click();
  detail = page.getByRole('dialog', { name: '风险发现依据', exact: true });
  await expect(
    detail.getByText('当前仍需处理的范围', { exact: true }),
  ).toBeVisible();
  await detail.getByRole('button', { name: /查看完整策略$/ }).click();
  const policy = page.getByRole('dialog', { name: /策略详情/ });
  await expect(policy).toBeVisible();
  await policy.getByRole('button', { name: /返回风险与收敛$/ }).click();
  detail = page.getByRole('dialog', { name: '风险发现依据', exact: true });
  await expect(detail).toBeVisible();
  await expect(
    detail.getByText('限定主机的 SNMP 维护', { exact: true }),
  ).toBeVisible();
  await detail.getByRole('button', { name: /Close|关闭/ }).click();
  await page.getByLabel('评审时间', { exact: true }).fill('2026-12-07 15:00');
  await page.getByLabel('评审时间', { exact: true }).press('Enter');
  await expect(riskRow(page, '生产区 SNMP 管理访问')).toContainText('待处理');
  await expect(riskRow(page, '生产区 SNMP 管理访问')).not.toContainText(
    '部分例外',
  );
  await tab(page, '例外管理').click();
  await expect(riskRow(page, '限定主机的 SNMP 维护')).toContainText('已到期');
});

test('收敛计划要求显式选择，高风险整改项不能直接选为删除', async ({ page }) => {
  await open(page, '&tab=plans');
  const generate = page.getByRole('button', {
    name: /生成收敛计划$/,
  });
  await expect(generate).toBeDisabled();
  await expect(
    riskRow(page, 'APP-TO-DATABASE-POOL').getByRole('checkbox'),
  ).toBeDisabled();
  await riskRow(page, 'LEGACY_CRM_NET').getByRole('checkbox').check();
  await generate.click();
  const plan = page.getByRole('dialog', { name: '收敛计划', exact: true });
  await expect(plan.getByText('LEGACY_CRM_NET', { exact: true })).toBeVisible();
  await expect(plan.getByText('LEGACY-APP-ALLOW', { exact: true })).toHaveCount(
    0,
  );
  await expect(
    plan.getByRole('heading', { name: '明确选择的 1 项变更', exact: true }),
  ).toBeVisible();
  await plan
    .getByRole('button', { name: '保存待复核计划', exact: true })
    .click();
  await expect(plan).not.toBeVisible();
  await expect(
    page.getByText('收敛计划 · 待复核', { exact: true }),
  ).toBeVisible();
});
