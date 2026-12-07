import { expect, type Page, test } from '@playwright/test';
import type { ChangeOrder } from '../src/services/motor/firemon/change-workflow';

/** All writes go through the UI. Session storage is read only as result evidence. */
const route = (page: Page) =>
  new URL(new URL(page.url()).hash.slice(1), 'http://motor.local');
const parameter = (page: Page, name: string) =>
  route(page).searchParams.get(name);
const scope = 'preview=1&previewUser=admin&instanceId=101&snapshotId=7001';
const riskTab = (page: Page, name: string) =>
  page.getByRole('tab', { name: new RegExp(`^${name}`) });
const namedRow = (page: Page, name: string) =>
  page.getByRole('row').filter({
    has: page.getByRole('button', { name, exact: true }),
  });

async function readOwnOrders(page: Page): Promise<ChangeOrder[]> {
  return page.evaluate(() => {
    const raw = sessionStorage.getItem(
      'motor:firemon:change-workspace:v1:user:1',
    );
    if (!raw) throw new Error('Expected the authenticated admin fixture');
    return JSON.parse(raw).orders;
  });
}

async function openDesign(page: Page) {
  await page.goto(`/#/firemon/policies/design?${scope}`);
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toBeVisible();
}

async function openRisk(page: Page, query = '') {
  await page.goto(`/#/firemon/governance?${scope}${query}`);
  await expect(page.getByRole('button', { name: /重新检查$/ })).toBeVisible();
}

async function finishDesign(page: Page, description: string) {
  const beforeIds = new Set((await readOwnOrders(page)).map((item) => item.id));
  await page
    .getByRole('textbox', { name: '第 1 行源 IP', exact: true })
    .fill('10.64.20.30');
  await page
    .getByRole('textbox', { name: '第 1 行目的 IP', exact: true })
    .fill('10.64.30.30');
  await page
    .getByRole('textbox', { name: '第 1 行服务端口', exact: true })
    .fill('8443');
  await page
    .getByRole('textbox', { name: '第 1 行接口描述', exact: true })
    .fill(description);
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await page
    .getByRole('checkbox', { name: '选择第 1 行需求', exact: true })
    .check();
  await page.getByRole('button', { name: '申请开通', exact: true }).click();
  await page
    .getByRole('button', { name: '提交 1 张申请', exact: true })
    .click();
  await expect(page.getByText('已提交 1 / 1', { exact: true })).toBeVisible();
  const created = (await readOwnOrders(page)).filter(
    (item) => !beforeIds.has(item.id),
  );
  expect(created, 'Exactly one independent order is persisted').toHaveLength(1);
  await page
    .getByRole('button', { name: created[0].number, exact: true })
    .click();
  await expect.poll(() => route(page).pathname).toBe('/firemon/approvals');
  await expect(
    page.getByRole('button', { name: '确认并加入队列', exact: true }),
  ).toBeVisible();
  expect(parameter(page, 'orderId')).toBe(created[0].id);
  return created[0];
}

async function chooseFirewall(page: Page, name: string) {
  await page
    .getByRole('combobox', { name: '选择防火墙实例', exact: true })
    .click();
  await page.getByText(name, { exact: true }).filter({ visible: true }).click();
}

test('V3-WF-01 未提交设计：继续保留输入，明确放弃后才离开', async ({
  page,
}) => {
  await openDesign(page);
  const before = await readOwnOrders(page);
  const source = '10.64.20.31';
  await page
    .getByRole('textbox', { name: '第 1 行源 IP', exact: true })
    .fill(source);
  await page.getByRole('button', { name: '我的申请', exact: true }).click();
  const prompt = page.getByRole('dialog', {
    name: '离开未保存的批量需求？',
    exact: true,
  });
  await expect(prompt).toBeVisible();
  expect(route(page).pathname).toBe('/firemon/policies/design');
  await prompt.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(prompt).not.toBeVisible();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue(source);

  await page.getByRole('button', { name: '我的申请', exact: true }).click();
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: '放弃并离开', exact: true }).click();
  await expect.poll(() => route(page).pathname).toBe('/firemon/approvals');
  expect(parameter(page, 'requester')).toBe('mine');
  expect(await readOwnOrders(page)).toEqual(before);
});

test('V3-WF-02 切换实例也受保护，放弃后不沿用其他实例的分析结果', async ({
  page,
}) => {
  await openDesign(page);
  const source = '10.64.20.32';
  await page
    .getByRole('textbox', { name: '第 1 行源 IP', exact: true })
    .fill(source);
  await chooseFirewall(page, '上海 · 核心出口 HA');
  const prompt = page.getByRole('dialog', {
    name: '离开未保存的批量需求？',
    exact: true,
  });
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(prompt).not.toBeVisible();
  expect(parameter(page, 'instanceId')).toBe('101');
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue(source);

  await chooseFirewall(page, '上海 · 核心出口 HA');
  await prompt.getByRole('button', { name: '放弃并离开', exact: true }).click();
  await expect.poll(() => parameter(page, 'instanceId')).toBe('102');
  expect(parameter(page, 'snapshotId')).toBe('7002');
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue('');
  await expect(
    page.getByRole('textbox', { name: '第 1 行服务端口', exact: true }),
  ).toHaveValue('');
  await expect(page.getByText('核对访问范围', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /提交 \d+ 张申请/u }),
  ).toHaveCount(0);
});

test('V3-WF-03 快速导航不会静默丢弃设计草稿', async ({ page }) => {
  await openDesign(page);
  const source = '10.64.20.33';
  await page
    .getByRole('textbox', { name: '第 1 行源 IP', exact: true })
    .fill(source);
  await page.getByRole('button', { name: '快速打开页面', exact: true }).click();
  const navigation = page.getByRole('dialog', {
    name: '快速打开页面',
    exact: true,
  });
  await navigation
    .getByRole('textbox', { name: '搜索页面或功能', exact: true })
    .fill('对象');
  await navigation
    .getByRole('button', { name: '打开对象查询', exact: true })
    .click();
  const prompt = page.getByRole('dialog', {
    name: '离开未保存的批量需求？',
    exact: true,
  });
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(prompt).not.toBeVisible();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue(source);
  expect(route(page).pathname).toBe('/firemon/policies/design');
});

test('V3-WF-04 提交成功解除离开保护，只生成待本人确认的一张工单', async ({
  page,
}) => {
  await openDesign(page);
  const before = await readOwnOrders(page);
  const created = await finishDesign(page, '成功提交后解除草稿阻塞');
  await expect(
    page.getByRole('dialog', { name: '离开未保存的批量需求？', exact: true }),
  ).toHaveCount(0);
  expect((await readOwnOrders(page)).length).toBe(before.length + 1);
  expect(created.status).toBe('pending_approval');
  expect(created.approval).toBeUndefined();
  expect(created.tasks).toEqual([]);
  await page
    .getByRole('button', { name: /返回申请列表$/ })
    .first()
    .click();
  await expect.poll(() => parameter(page, 'orderId')).toBeNull();
  await expect(
    page.getByRole('button', { name: created.number, exact: true }),
  ).toBeVisible();
});

test('V3-WF-05 审批统计打开对应范围，待我确认始终只显示本人申请', async ({
  page,
}) => {
  await openDesign(page);
  const created = await finishDesign(page, '本人待确认 · 状态卡验收');
  await page
    .getByRole('button', { name: /返回申请列表$/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: '查看已确认的工单', exact: true })
    .click();
  await expect.poll(() => parameter(page, 'tab')).toBe('confirmed');
  expect(parameter(page, 'requester')).toBe('all');
  await expect(
    page.getByRole('button', { name: created.number, exact: true }),
  ).toHaveCount(0);

  const search = page.getByRole('searchbox', {
    name: '搜索申请工单',
    exact: true,
  });
  await search.fill('没有匹配结果的关键字');
  await search.press('Enter');
  await expect
    .poll(() => parameter(page, 'keyword'))
    .toBe('没有匹配结果的关键字');
  await page
    .getByRole('button', { name: '查看待我确认的工单', exact: true })
    .click();
  await expect.poll(() => parameter(page, 'requester')).toBe('mine');
  expect(parameter(page, 'tab')).toBe('pending');
  expect(parameter(page, 'keyword')).toBeNull();
  await expect(search).toHaveValue('');
  await expect(
    page.getByRole('button', { name: created.number, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('tab', { name: /^待确认/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('V3-WF-06 同页 URL 切换与浏览器后退同步审批搜索框及结果', async ({
  page,
}) => {
  const original = `/#/firemon/approvals?${scope}&requester=all&tab=all&keyword=${encodeURIComponent('结算')}`;
  await page.goto(original);
  const search = page.getByRole('searchbox', {
    name: '搜索申请工单',
    exact: true,
  });
  await expect(search).toHaveValue('结算');
  await expect(
    page.getByText('结算应用访问数据库管理接口', { exact: true }).first(),
  ).toBeVisible();

  // A new hash URL is ordinary same-document navigation, not an app-state write.
  await page.goto(`/#/firemon/approvals?${scope}&requester=all&tab=confirmed`);
  await expect(search).toHaveValue('');
  await expect.poll(() => parameter(page, 'tab')).toBe('confirmed');
  await page.goBack();
  await expect.poll(() => parameter(page, 'keyword')).toBe('结算');
  await expect(search).toHaveValue('结算');
  await expect(page.getByRole('tab', { name: /^全部/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    page.getByText('报表应用访问数据库导出接口', { exact: true }),
  ).toHaveCount(0);
});

test('V3-WF-07 待核实和即将到期统计均能进入准确的处理列表', async ({
  page,
}) => {
  await openRisk(page);
  await page.getByRole('button', { name: '查看待核实', exact: true }).click();
  await expect.poll(() => parameter(page, 'view')).toBe('unknown');
  const unresolved = namedRow(page, '外联策略的对象解析完整性');
  await expect(unresolved).toBeVisible();
  await expect(unresolved).toContainText('待核实');
  await expect(
    unresolved.getByRole('button', { name: '限时例外', exact: true }),
  ).toBeDisabled();
  await expect(namedRow(page, '应用区到数据库的敏感服务')).toHaveCount(0);

  await page
    .getByRole('button', { name: '查看24 小时内到期', exact: true })
    .click();
  await expect(riskTab(page, '例外管理')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(namedRow(page, '运维维护窗口')).toBeVisible();
  await expect(namedRow(page, '支付应用 MySQL 访问')).toHaveCount(0);
  await expect(namedRow(page, '旧监控联调窗口')).toHaveCount(0);

  await page
    .getByRole('button', { name: '查看生效中的例外', exact: true })
    .click();
  await expect(namedRow(page, '运维维护窗口')).toBeVisible();
  await expect(namedRow(page, '支付应用 MySQL 访问')).toBeVisible();
  await expect(namedRow(page, '旧监控联调窗口')).toHaveCount(0);
});

test('V3-WF-08 风险筛选和评审时刻在标签切换及策略证据回跳后保留', async ({
  page,
}) => {
  await openRisk(page, '&view=all');
  const search = page.getByRole('searchbox', {
    name: '搜索风险发现',
    exact: true,
  });
  await search.fill('数据库');
  await search.press('Enter');
  const severity = page.getByRole('combobox', {
    name: '风险级别',
    exact: true,
  });
  await severity.click();
  await expect(severity).toHaveAttribute('aria-expanded', 'true');
  // The visible Select option has this title; the table severity tag does not.
  await page
    .getByTitle('高', { exact: true })
    .filter({ visible: true })
    .click();
  await expect.poll(() => parameter(page, 'severity')).toBe('high');
  await expect(severity).toHaveAttribute('aria-expanded', 'false');
  const time = page.getByLabel('评审时间', { exact: true });
  await time.fill('2026-12-07 15:30');
  await time.press('Enter');
  await expect
    .poll(() => parameter(page, 'reviewAt'))
    .toBe('2026-12-07T15:30:00+08:00');
  await expect.poll(() => parameter(page, 'severity')).toBe('high');
  const expected = {
    instanceId: '101',
    snapshotId: '7001',
    keyword: '数据库',
    severity: 'high',
    view: 'all',
    reviewAt: '2026-12-07T15:30:00+08:00',
  };
  await riskTab(page, '检查规则').click();
  for (const [name, value] of Object.entries(expected))
    expect(parameter(page, name)).toBe(value);
  await riskTab(page, '风险发现').click();
  await expect(search).toHaveValue('数据库');
  await expect(time).toHaveValue('2026-12-07 15:30');

  await namedRow(page, '应用区到数据库的敏感服务')
    .getByRole('button', { name: '查看依据', exact: true })
    .click();
  let evidence = page.getByRole('dialog', {
    name: '风险发现依据',
    exact: true,
  });
  await evidence.getByRole('button', { name: /查看完整策略$/ }).click();
  const policy = page.getByRole('dialog', { name: '策略详情', exact: true });
  await expect(policy).toBeVisible();
  await policy.getByRole('button', { name: /返回风险与收敛$/ }).click();
  evidence = page.getByRole('dialog', { name: '风险发现依据', exact: true });
  await expect(evidence).toBeVisible();
  await expect(evidence).toContainText('2026-12-07 15:30 UTC+8');
  for (const [name, value] of Object.entries(expected))
    expect(parameter(page, name)).toBe(value);
  await evidence.getByRole('button', { name: /Close|关闭/ }).click();
  await expect(search).toHaveValue('数据库');
  await expect(time).toHaveValue('2026-12-07 15:30');
});

test('V3-WF-09 高危端口未保存时继续编辑保留输入，放弃不改变目录', async ({
  page,
}) => {
  await openRisk(page, '&tab=controls');
  await page.getByRole('button', { name: /高危端口库$/ }).click();
  const library = page.getByRole('dialog', { name: '高危端口库', exact: true });
  await library.getByRole('button', { name: '编辑 SSH', exact: true }).click();
  const editor = page.getByRole('dialog', {
    name: '编辑高危端口',
    exact: true,
  });
  await expect(
    editor.getByText('协议或端口变更会重新评估风险', { exact: true }),
  ).toBeVisible();
  await editor.getByLabel('端口或区间', { exact: true }).fill('2222');
  // Ant Design inserts spacing in two-character Chinese button labels.
  const cancelEdit = editor.getByRole('button', { name: /^取\s*消$/u });
  await cancelEdit.click();
  const prompt = page.getByRole('dialog', {
    name: '放弃未保存的端口定义？',
    exact: true,
  });
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(prompt).not.toBeVisible();
  await expect(editor.getByLabel('端口或区间', { exact: true })).toHaveValue(
    '2222',
  );
  await cancelEdit.click();
  await prompt.getByRole('button', { name: '放弃修改', exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(library.getByText('TCP/22', { exact: true })).toBeVisible();
  await expect(library.getByText('TCP/2222', { exact: true })).toHaveCount(0);
  await library.getByRole('button', { name: '编辑 SSH', exact: true }).click();
  await expect(editor.getByLabel('端口或区间', { exact: true })).toHaveValue(
    '22',
  );
});
