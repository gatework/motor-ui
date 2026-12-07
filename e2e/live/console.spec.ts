import fs from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import readXlsxFile from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';

const token = process.env.MOTOR_E2E_TOKEN;
async function session(page: Page) {
  if (!token)
    throw new Error('MOTOR_E2E_TOKEN 应指向隔离 Motor 测试库的已登录账号');
  await page.addInitScript(
    (t) => sessionStorage.setItem('motor.accessToken', t),
    token,
  );
}
const instance = Number(process.env.MOTOR_E2E_INSTANCE_ID),
  snapshot = Number(process.env.MOTOR_E2E_SNAPSHOT_ID);
const queryPath =
  '/firemon/policies?tab=query&instanceId=' +
  instance +
  '&snapshotId=' +
  snapshot;
async function openQuery(page: Page) {
  expect(instance).toBeGreaterThan(0);
  expect(snapshot).toBeGreaterThan(0);
  await session(page);
  await page.goto(queryPath);
  await expect(
    page.getByRole('button', { name: '查询策略', exact: true }),
  ).toBeVisible();
}
test('原版批量查询显示 Motor 快照中的策略命中证据', async ({ page }) => {
  await openQuery(page);
  await page
    .getByRole('textbox', { name: '第 1 行源 IP', exact: true })
    .fill('192.0.2.10');
  await page
    .getByRole('textbox', { name: '第 1 行目的 IP', exact: true })
    .fill('198.51.100.20');
  const ports = page.getByRole('textbox', {
    name: '第 1 行服务端口',
    exact: true,
  });
  await ports.fill('443');
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(
    page.getByRole('row').filter({ hasText: '已有策略' }),
  ).toBeVisible({ timeout: 45000 });
  await page.getByRole('button', { name: '查看第 1 行证据' }).click();
  await expect(
    page.getByText('permit-web', { exact: false }).first(),
  ).toBeVisible();
  await page.keyboard.press('Escape');
});
test('原版 Excel 先预览再写入，四列往返保留多值和混合协议', async ({
  page,
}) => {
  await openQuery(page);
  const source = page.getByRole('textbox', {
    name: '第 1 行源 IP',
    exact: true,
  });
  await source.fill('192.0.2.99');
  const headers = ['源IP', '目的IP', '服务端口', '接口描述'];
  const cells = [
    [
      '192.0.2.10\n192.0.2.11',
      '198.51.100.20',
      'TCP/443\nTCP/8443\nUDP/53\nUDP/123',
      '业务系统\n解析服务',
    ],
    ['192.0.2.12', '198.51.100.21', 'TCP/53\nUDP/53', ''],
  ];
  const buffer = await writeXlsxFile(
    [headers, ...cells].map((row) =>
      row.map((value) => ({ type: String, value })),
    ),
    { sheet: '访问需求' },
  ).toBuffer();
  await page.getByLabel('导入流量 Excel 文件', { exact: true }).setInputFiles({
    name: '访问需求.xlsx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
  });
  const preview = page.getByRole('dialog', { name: '确认导入流量需求' });
  await expect(
    preview.getByRole('columnheader', { name: '接口描述' }),
  ).toBeVisible();
  await expect(source).toHaveValue('192.0.2.99');
  await preview.getByText('替换现有草稿', { exact: true }).click();
  await preview.getByRole('button', { name: '确认导入', exact: true }).click();
  await expect(source).toHaveValue(cells[0][0]);
  await expect(
    page.getByRole('textbox', { name: '第 1 行第 2 组服务端口' }),
  ).toHaveValue('53, 123');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '导出 Excel', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/u);
  const local = await download.path();
  if (!local) throw new Error('未收到工作簿');
  const sheets = await readXlsxFile(await fs.readFile(local), { trim: false });
  expect(sheets.map((s) => s.sheet)).toEqual(['访问需求']);
  expect(sheets[0].data).toEqual([
    headers,
    cells[0],
    [...cells[1].slice(0, 3), null],
  ]);
});
test('对象目录使用快照原文、引用台账与真实 CSV', async ({ page }) => {
  await session(page);
  await page.goto(
    '/firemon/objects?instanceId=' +
      instance +
      '&snapshotId=' +
      snapshot +
      '&kind=address',
  );
  const row = page.getByRole('row').filter({ hasText: '192.0.2.10' });
  await expect(row).toBeVisible();
  await row.hover();
  const copy = row.getByRole('button', { name: /复制.*配置/ });
  await expect(copy).toBeVisible();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '导出 CSV' }).click(),
  ]);
  const local = await file.path();
  expect(local).toBeTruthy();
  const csv = await fs.readFile(local!, 'utf8');
  expect(csv).toContain('192.0.2.10');
  expect(csv).toContain('198.51.100.20');
  await page.goto(
    '/firemon/policies?instanceId=' +
      instance +
      '&snapshotId=' +
      snapshot +
      '&tab=rules',
  );
  await expect(
    page.getByText('permit-web', { exact: true }).first(),
  ).toBeVisible();
});
test('原版单卡登录在移动端正常显示，生产入口忽略 preview 参数', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/firemon/devices?preview=1');
  await page.waitForURL(/\/user\/login/u);
  const form = page.getByRole('region', { name: '账户访问', exact: true });
  await expect(form).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
test('同一行同时提交 TCP 和 UDP，两条需求独立成单并交由另一账号审批', async ({
  page,
  browser,
  baseURL,
}) => {
  const reviewer = process.env.MOTOR_E2E_REVIEW_TOKEN;
  if (!reviewer)
    throw new Error('此用例需要不同于申请人的 MOTOR_E2E_REVIEW_TOKEN');
  await openQuery(page);
  for (const [n, dest] of [
    [1, '198.51.100.31'],
    [2, '198.51.100.32'],
  ] as const) {
    if (n === 2) await page.getByRole('button', { name: '增加一行' }).click();
    await page
      .getByRole('textbox', { name: '第 ' + n + ' 行源 IP', exact: true })
      .fill('192.0.2.10');
    await page
      .getByRole('textbox', { name: '第 ' + n + ' 行目的 IP', exact: true })
      .fill(dest);
    await page
      .getByRole('textbox', { name: '第 ' + n + ' 行服务端口', exact: true })
      .fill(n === 1 ? '443,8443' : '22');
  }
  await page.getByRole('button', { name: '添加第 1 行服务' }).click();
  await page
    .getByRole('textbox', { name: '第 1 行第 2 组服务端口' })
    .fill('53,123');
  const posted = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().endsWith('/firemon/requests'),
  );
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  expect((await posted).postDataJSON().rows[0].service.toLowerCase()).toBe(
    'tcp/443,tcp/8443,udp/53,udp/123',
  );
  for (const address of ['198.51.100.31', '198.51.100.32']) {
    const row = page.getByRole('row').filter({ hasText: address });
    await expect(row).toBeVisible({ timeout: 45000 });
    const accept = row.getByText('接受修改', { exact: false });
    if (await accept.count()) await accept.click();
    await row.getByRole('checkbox').first().check();
  }
  await page.getByRole('button', { name: '申请开通' }).click();
  const orders: number[] = [];
  page.on('response', async (r) => {
    if (
      r.request().method() === 'POST' &&
      /\/drafts\/\d+\/deployments$/u.test(r.url()) &&
      r.ok()
    ) {
      const data = await r.json();
      orders.push(data.data.id);
    }
  });
  await page.getByRole('button', { name: '提交 2 张申请' }).click();
  await expect.poll(() => orders.length, { timeout: 30000 }).toBe(2);
  expect(new Set(orders).size).toBe(2);
  const path = '/firemon/approvals?orderId=' + orders[0];
  await page.goto(path);
  const approve = page.getByRole('button', { name: '确认并加入队列' });
  await expect(approve).not.toBeEnabled();
  const ctx = await browser.newContext({ baseURL, locale: 'zh-CN' });
  await ctx.addInitScript(
    (t) => sessionStorage.setItem('motor.accessToken', t),
    reviewer,
  );
  try {
    const second = await ctx.newPage();
    await second.goto(path);
    const action = second.getByRole('button', { name: '确认并加入队列' });
    await expect(action).toBeEnabled();
    const response = second.waitForResponse(
      (r) =>
        r.request().method() === 'PUT' &&
        r.url().includes('/' + orders[0] + '/approval'),
    );
    await action.click();
    expect((await response).ok()).toBeTruthy();
    const read = async (id: number) =>
      (
        await (
          await second.request.get('/api/v1/netops/firemon/deployments/' + id, {
            headers: { Authorization: 'Bearer ' + reviewer },
          })
        ).json()
      ).data;
    const approved = await read(orders[0]),
      pending = await read(orders[1]);
    expect(approved.approvedBy).toBeTruthy();
    expect(approved.approvedBy).not.toBe(approved.createdBy);
    expect(pending.approvedBy).toBeFalsy();
    await page.bringToFront();
    await expect(
      page.getByRole('button', { name: '查看本工单下发' }),
    ).toBeVisible({ timeout: 15000 });

    const execution = await page.context().newPage();
    await session(execution);
    const start = Date.parse(approved.windowStart);
    const end = Date.parse(approved.windowEnd);
    // Start more than one browser timer's maximum delay before the window.
    const day = 24 * 60 * 60 * 1000;
    const distant = start - 26 * day;
    await execution.clock.install({ time: new Date(distant - 60_000) });
    await execution.goto('/firemon/deployments?orderId=' + orders[0]);
    const run = execution.getByRole('button', { name: '开始本工单下发' });
    await expect(run).toBeDisabled();
    await execution.clock.pauseAt(new Date(distant));
    await execution.clock.fastForward(20 * day);
    await execution.clock.fastForward(6 * day - 500);
    await expect(run).toBeDisabled();
    await execution.clock.runFor(500);
    await expect(run).toBeEnabled();
    await execution.clock.fastForward(end - start - 500);
    await expect(run).toBeEnabled();
    await execution.clock.runFor(500);
    await expect(run).toBeDisabled();
    await execution.close();
  } finally {
    await ctx.close();
  }
});
