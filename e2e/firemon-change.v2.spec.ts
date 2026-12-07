import { expect, type Page, test } from '@playwright/test';
import type { ChangeOrder } from '../src/services/motor/firemon/change-workflow';

const route = (page: Page) =>
  new URL(new URL(page.url()).hash.slice(1), 'http://motor.local');

/** Read the persisted fixture only as evidence; all changes go through the UI. */
async function orders(page: Page, actorId = 1): Promise<ChangeOrder[]> {
  return page.evaluate((id) => {
    const value = sessionStorage.getItem(
      `motor:firemon:change-workspace:v1:user:${id}`,
    );
    if (!value)
      throw new Error('The authenticated work-order fixture is missing');
    return JSON.parse(value).orders;
  }, actorId);
}

async function order(page: Page, id: string, actorId = 1) {
  const found = (await orders(page, actorId)).find((item) => item.id === id);
  if (!found) throw new Error(`Order ${id} is missing`);
  return found;
}

async function openQueue(page: Page, user: 'admin' | 'operator' = 'admin') {
  const actorId = user === 'admin' ? 1 : 2;
  await page.goto(`/#/firemon/deployments?preview=1&previewUser=${user}`);
  await expect(page.getByText('下发工单', { exact: true })).toBeVisible();
  return (await orders(page, actorId)).filter(
    (item) => item.approval && item.requester.id === actorId,
  );
}

async function openOrder(page: Page, value: ChangeOrder) {
  await page
    .getByRole('button', { name: `查看工单 ${value.number}`, exact: true })
    .click();
  await expect
    .poll(() => route(page).searchParams.get('orderId'))
    .toBe(value.id);
  await expect(page.getByText('本工单执行任务', { exact: true })).toBeVisible();
}

async function selectOutcome(page: Page, label: string) {
  await page
    .getByRole('combobox', { name: '演示执行结果', exact: true })
    .click();
  await page
    .getByText(label, { exact: true })
    .filter({ visible: true })
    .click();
}

async function submitDesign(
  page: Page,
  description: string,
  navigate = true,
  actorId = 1,
) {
  if (navigate)
    await page.goto(
      '/#/firemon/policies/design?preview=1&instanceId=101&snapshotId=7001',
    );
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toBeVisible();
  const beforeIds = new Set(
    (await orders(page, actorId)).map((item) => item.id),
  );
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
  await expect(page.getByText('核对访问范围', { exact: true })).toBeVisible();
  await page
    .getByRole('button', { name: '提交 1 张申请', exact: true })
    .click();
  await expect(page.getByText('已提交 1 / 1', { exact: true })).toBeVisible();
  const created = (await orders(page, actorId)).filter(
    (item) => !beforeIds.has(item.id),
  );
  expect(created).toHaveLength(1);
  await page
    .getByRole('button', { name: created[0].number, exact: true })
    .click();
  await expect.poll(() => route(page).pathname).toBe('/firemon/approvals');
  await expect
    .poll(() => route(page).searchParams.get('orderId'))
    .toBe(created[0].id);
  await expect(
    page.getByRole('button', { name: '确认并加入队列', exact: true }),
  ).toBeVisible();
  return created[0];
}

async function approve(page: Page, comment = '') {
  if (comment) {
    await page
      .getByRole('button', { name: '添加确认备注', exact: true })
      .click();
    await page
      .getByRole('textbox', { name: '确认备注（选填）', exact: true })
      .fill(comment);
  }
  await page
    .getByRole('button', { name: '确认并加入队列', exact: true })
    .click();
  await expect.poll(() => route(page).pathname).toBe('/firemon/deployments');
  await expect(
    page.getByRole('button', { name: /开始本工单下发$/ }),
  ).toBeVisible();
}

test('登录用户申请后先确认，再进入独立队列并完成本工单的模拟验证', async ({
  page,
}) => {
  const created = await submitDesign(page, '支付健康接口开通 · 流程验收');
  expect(created.status).toBe('pending_approval');
  expect(created.tasks).toEqual([]);
  expect(created.approval).toBeUndefined();

  await expect(
    page.getByRole('button', { name: '确认并加入队列', exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole('textbox', { name: '确认备注（选填）', exact: true }),
  ).toHaveCount(0);
  expect((await order(page, created.id)).status).toBe('pending_approval');
  expect((await order(page, created.id)).tasks).toHaveLength(0);

  await approve(page);
  const confirmed = await order(page, created.id);
  expect(confirmed.status).toBe('queued');
  expect(confirmed.tasks).toHaveLength(1);
  expect(confirmed.tasks[0].orderId).toBe(created.id);
  expect(confirmed.approval?.actor.id).toBe(created.requester.id);
  expect(confirmed.approval?.comment).toBe('');
  expect(confirmed.approval?.planDigest).toBe(created.plan.digest);
  await page.getByRole('button', { name: /开始本工单下发$/ }).click();
  await expect(
    page.getByText('本工单全部任务已完成', { exact: true }),
  ).toBeVisible();
  const completed = await order(page, created.id);
  expect(completed.status).toBe('succeeded');
  expect(
    completed.tasks[0].stages.every((stage) => stage.status === 'succeeded'),
  ).toBe(true);
  expect(completed.tasks[0].attempt).toBe(1);
});

test('两张工单分别执行与取消，状态、任务、日志和批准内容不互相改变', async ({
  page,
}) => {
  const [first, second] = await openQueue(page);
  expect(first.id).not.toBe(second.id);
  expect(first.tasks[0].id).not.toBe(second.tasks[0].id);
  expect(first.plan.ruleName).not.toBe(second.plan.ruleName);
  await openOrder(page, first);
  await page.getByRole('button', { name: /开始本工单下发$/ }).click();
  await expect(
    page.getByText('本工单全部任务已完成', { exact: true }),
  ).toBeVisible();
  expect(await order(page, second.id)).toEqual(second);
  const completedFirst = await order(page, first.id);
  await page.getByRole('button', { name: /返回下发队列$/ }).click();
  await openOrder(page, second);
  await page.getByRole('button', { name: /取消本工单$/ }).click();
  await page.getByRole('button', { name: '确认取消', exact: true }).click();
  await expect(page.getByText('本工单已取消', { exact: true })).toBeVisible();
  expect((await order(page, second.id)).tasks[0].logs).toEqual([]);
  expect(await order(page, first.id)).toEqual(completedFirst);
});

test('明确未写入的失败仅重试本工单，保留历史并不触发其他工单', async ({
  page,
}) => {
  const [first, second] = await openQueue(page);
  await openOrder(page, first);
  await selectOutcome(page, '下发前检查失败');
  await page.getByRole('button', { name: /开始本工单下发$/ }).click();
  const retry = page.getByRole('button', { name: /仅重试本工单$/ });
  await expect(retry).toBeVisible();
  const failed = await order(page, first.id);
  expect(failed.status).toBe('failed');
  expect(
    failed.tasks[0].stages.find((stage) => stage.key === 'apply')?.status,
  ).toBe('pending');
  await retry.click();
  await expect(
    page.getByText('本工单全部任务已完成', { exact: true }),
  ).toBeVisible();
  const recovered = await order(page, first.id);
  expect(recovered.tasks[0].attempt).toBe(2);
  expect(recovered.tasks[0].logs.slice(0, failed.tasks[0].logs.length)).toEqual(
    failed.tasks[0].logs,
  );
  expect(recovered.tasks[0].logs.some((log) => log.level === 'error')).toBe(
    true,
  );
  expect(await order(page, second.id)).toEqual(second);
});

test('结果不明确时仅能核对，核对不重放下发且保持其他工单独立', async ({
  page,
}) => {
  const [first, second] = await openQueue(page);
  await openOrder(page, first);
  await selectOutcome(page, '下发回执待核对');
  await page.getByRole('button', { name: /开始本工单下发$/ }).click();
  await expect(
    page.getByRole('button', { name: /核对执行结果$/ }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /仅重试本工单$/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('button', { name: /开始本工单下发$/ }),
  ).toHaveCount(0);
  const uncertain = await order(page, first.id);
  expect(uncertain.status).toBe('unknown');
  await page.getByRole('button', { name: /核对执行结果$/ }).click();
  await expect(
    page.getByText('本工单全部任务已完成', { exact: true }),
  ).toBeVisible();
  const reconciled = await order(page, first.id);
  expect(reconciled.tasks[0].attempt).toBe(uncertain.tasks[0].attempt);
  expect(
    reconciled.tasks[0].logs.slice(0, uncertain.tasks[0].logs.length),
  ).toEqual(uncertain.tasks[0].logs);
  expect(await order(page, second.id)).toEqual(second);
});

test('退回保留原申请，修改后生成关联新工单并重新确认', async ({ page }) => {
  const original = await submitDesign(page, '健康接口申请 · 待补充用途');
  await page.getByRole('button', { name: '退回修改', exact: true }).click();
  const dialog = page.getByRole('dialog', {
    name: '退回本工单修改',
    exact: true,
  });
  await dialog
    .getByLabel('退回原因', { exact: true })
    .fill('请补充健康探测用途和维护负责人。');
  await dialog
    .getByRole('button', { name: '确认退回本工单', exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: /修改并重新申请$/ }).click();
  await expect.poll(() => route(page).pathname).toBe('/firemon/policies');
  await expect(
    page.getByText('已恢复本工单的流量需求', { exact: true }),
  ).toBeVisible();
  expect(route(page).searchParams.get('restoreDraft')).toBeTruthy();
  const revised = await submitDesign(page, '支付服务健康探测接口', false);
  expect(revised.intent.reason).toBe('支付服务健康探测接口');
  expect(revised.id).not.toBe(original.id);
  expect(revised.sourceOrderId).toBe(original.id);
  expect(revised.status).toBe('pending_approval');
  expect(revised.approval).toBeUndefined();
  expect(revised.tasks).toHaveLength(0);
  const retained = await order(page, original.id);
  expect(retained.status).toBe('returned');
  expect(retained.intent).toEqual(original.intent);
  expect(retained.plan).toEqual(original.plan);
  await approve(page, '已补充用途与负责人，确认修订后的精确范围。');
  expect((await order(page, revised.id)).status).toBe('queued');
  expect((await order(page, original.id)).status).toBe('returned');
});

test('窄屏队列和详情不撑宽页面，刷新保留当前工单与等待任务', async ({
  page,
}) => {
  await page.setViewportSize({ width: 430, height: 932 });
  const [first] = await openQueue(page);
  const width = () =>
    page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
    }));
  expect(await width()).toEqual({ viewport: 430, document: 430 });
  await openOrder(page, first);
  expect(await width()).toEqual({ viewport: 430, document: 430 });
  await page.reload();
  await expect(
    page.getByRole('button', { name: /开始本工单下发$/ }),
  ).toBeVisible();
  expect(route(page).searchParams.get('orderId')).toBe(first.id);
  expect(await order(page, first.id)).toEqual(first);
  expect(await width()).toEqual({ viewport: 430, document: 430 });
});

test('管理员可查看他人的下发工单，筛选本人后隐藏他人，详情保持只读', async ({
  page,
}) => {
  const [foreign] = await openQueue(page, 'operator');
  await page.goto('about:blank');
  const [mine] = await openQueue(page, 'admin');
  const foreignLink = page.getByRole('button', {
    name: `查看工单 ${foreign.number}`,
    exact: true,
  });
  await expect(foreignLink).toBeVisible();
  const mineOnly = page.getByRole('checkbox', {
    name: '只看我的工单',
    exact: true,
  });
  await mineOnly.check();
  await expect
    .poll(() => route(page).searchParams.get('requester'))
    .toBe('mine');
  await expect(foreignLink).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: `查看工单 ${mine.number}`, exact: true }),
  ).toBeVisible();
  await mineOnly.uncheck();
  await openOrder(page, foreign);
  await expect(
    page.getByText('他人创建的工单 · 只读', { exact: true }),
  ).toBeVisible();
  for (const label of [
    /开始本工单下发$/,
    /取消本工单$/,
    /仅重试本工单$/,
    /核对执行结果$/,
  ])
    await expect(page.getByRole('button', { name: label })).toHaveCount(0);
  await expect(
    page.getByRole('combobox', { name: '演示执行结果', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('tab', { name: /^变更命令 / }).click();
  await expect(
    page.getByRole('tabpanel', { name: /^变更命令 / }),
  ).toContainText(foreign.plan.commands[0]);
  expect(await order(page, foreign.id, 2)).toEqual(foreign);
});

test('普通用户真实创建的工单可被管理员只读查看，普通用户无法打开其他创建者的深链', async ({
  page,
}) => {
  await page.goto(
    '/#/firemon/policies/design?preview=1&previewUser=operator&instanceId=101&snapshotId=7001',
  );
  const created = await submitDesign(
    page,
    '普通用户创建 · 跨身份范围验收',
    false,
    2,
  );
  expect(created.requester.id).toBe(2);
  expect(created.status).toBe('pending_approval');

  await page.goto('about:blank');
  await page.goto('/#/firemon/approvals?preview=1&previewUser=admin&tab=all');
  await page.getByRole('button', { name: created.number, exact: true }).click();
  await expect(page.getByText('管理员只读查看', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: '确认并加入队列', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: '退回修改', exact: true }),
  ).toHaveCount(0);
  expect(await order(page, created.id, 2)).toEqual(created);
  const adminOrder = (await orders(page, 1)).find((value) => value.approval);
  expect(adminOrder).toBeTruthy();

  await page.goto('about:blank');
  await page.goto(
    `/#/firemon/approvals?preview=1&previewUser=operator&orderId=${encodeURIComponent(created.id)}`,
  );
  await approve(page, '本人核对自己的申请内容，确认进入下发队列。');
  expect((await order(page, created.id, 2)).status).toBe('queued');
  await page.goto(
    `/#/firemon/deployments?preview=1&previewUser=operator&orderId=${encodeURIComponent(adminOrder?.id ?? '')}`,
  );
  await expect(page.getByText('未找到此工单', { exact: true })).toBeVisible();
  await expect(
    page.getByText(adminOrder?.number ?? '', { exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: '返回下发队列', exact: true }).click();
  await expect(
    page.getByText('仅显示本人创建的工单', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: '只看我的工单', exact: true }),
  ).toHaveCount(0);
  const ownQueue = (await orders(page, 2)).filter((value) => value.approval);
  expect(ownQueue.every((value) => value.requester.id === 2)).toBe(true);
  await expect(page.getByRole('button', { name: /^查看工单 / })).toHaveCount(
    ownQueue.length,
  );
  await expect(
    page.getByRole('tab', { name: `全部工单 ${ownQueue.length}`, exact: true }),
  ).toBeVisible();
  await page.goto(
    `/#/firemon/approvals?preview=1&previewUser=operator&orderId=${encodeURIComponent(adminOrder?.id ?? '')}`,
  );
  await expect(page.getByText('未找到这张工单', { exact: true })).toBeVisible();
});
