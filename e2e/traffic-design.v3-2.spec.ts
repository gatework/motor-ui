import { expect, type Page, test } from '@playwright/test';
import type { ChangeOrder } from '../src/services/motor/firemon/change-workflow';
import type { TrafficDesignDraft } from '../src/services/motor/firemon/traffic-design-handoff';

const route = (page: Page) =>
  new URL(new URL(page.url()).hash.slice(1), 'http://motor.local');

async function readDraft(
  page: Page,
  id: string,
  actorId = 1,
): Promise<TrafficDesignDraft> {
  return page.evaluate(
    ({ draftId, actor }) => {
      const raw = sessionStorage.getItem(
        `motor:firemon:traffic-design:v3.2:${actor}:${draftId}`,
      );
      if (!raw) throw new Error('Expected persisted design draft');
      return JSON.parse(raw);
    },
    { draftId: id, actor: actorId },
  );
}

async function readOrders(page: Page, actorId = 1): Promise<ChangeOrder[]> {
  return page.evaluate((actor) => {
    const raw = sessionStorage.getItem(
      `motor:firemon:change-workspace:v1:user:${actor}`,
    );
    if (!raw) throw new Error('Expected persisted work-order workspace');
    return JSON.parse(raw).orders;
  }, actorId);
}

async function openTwoRowDesign(
  page: Page,
  identity: 'admin' | 'operator' = 'admin',
  firstInput?: {
    source: string;
    destination: string;
    ports: string;
    description: string;
  },
) {
  await page.goto(
    `/#/firemon/policies?preview=1&previewUser=${identity}&tab=query&instanceId=101&snapshotId=7001`,
  );
  const inputs = [
    firstInput ?? {
      source: '10.64.20.30',
      destination: '10.64.30.30',
      ports: '8443',
    },
    { source: '10.64.20.10', destination: '10.64.30.10', ports: '443,8443' },
  ];
  for (let index = 0; index < inputs.length; index += 1) {
    if (index)
      await page.getByRole('button', { name: '增加一行', exact: true }).click();
    const row = index + 1;
    await page
      .getByRole('textbox', { name: `第 ${row} 行源 IP`, exact: true })
      .fill(inputs[index].source);
    await page
      .getByRole('textbox', { name: `第 ${row} 行目的 IP`, exact: true })
      .fill(inputs[index].destination);
    await page
      .getByRole('textbox', { name: `第 ${row} 行服务端口`, exact: true })
      .fill(inputs[index].ports);
    if (index === 0 && firstInput?.description)
      await page
        .getByRole('textbox', { name: '第 1 行接口描述', exact: true })
        .fill(firstInput.description);
  }
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(
    page.getByText('已查询 2 条需求', { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('checkbox', { name: '选择第 1 行需求', exact: true })
    .check();
  await page
    .getByRole('button', { name: '查看第 2 行差异', exact: true })
    .click();
  const detail = page.getByRole('dialog', {
    name: '第 2 行 · 查询与设计依据',
    exact: true,
  });
  await detail.getByRole('checkbox', { name: /^接受修改 / }).check();
  await detail.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '申请开通', exact: true }).click();
  await expect
    .poll(() => route(page).pathname)
    .toBe('/firemon/policies/design');
  await expect(page.getByText('2 条申请', { exact: true })).toBeVisible();
  await expect(page.getByText('新增申请 1', { exact: true })).toBeVisible();
  await expect(page.getByText('修改申请 1', { exact: true })).toBeVisible();
  const id = route(page).searchParams.get('batchDraft');
  expect(id).toBeTruthy();
  return id as string;
}

test('V3.3-DESIGN-01 新增与修改提交两张独立工单，刷新不重放且仅确认一单入队', async ({
  page,
}) => {
  const draftId = await openTwoRowDesign(page);
  await expect(
    page.getByRole('textbox', { name: /批次名称|需求名称|业务说明/u }),
  ).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /我已核对/u })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('button', { name: '提交 2 张申请', exact: true }),
  ).toBeEnabled();
  await page
    .getByRole('button', { name: '提交 2 张申请', exact: true })
    .click();
  await expect(page.getByText('已提交 2 / 2', { exact: true })).toBeVisible();
  const submitted = await readDraft(page, draftId);
  expect(submitted.submissionMeta).toEqual({ title: '', reason: '' });
  expect(submitted.submissions).toHaveLength(2);
  expect(
    submitted.submissions.every((item) => item.status === 'submitted'),
  ).toBe(true);
  expect(new Set(submitted.submissions.map((item) => item.orderId)).size).toBe(
    2,
  );
  expect(
    new Set(submitted.submissions.map((item) => item.orderNumber)).size,
  ).toBe(2);
  const ids = submitted.submissions.map((item) => item.orderId);
  const before = await readOrders(page);
  const created = before.filter((order) => ids.includes(order.id));
  expect(created).toHaveLength(2);
  for (const order of created) {
    expect(order.requester.id).toBe(1);
    expect(order.title).toContain(' → ');
    expect(order.intent.reason).toBe('');
    expect(order.status).toBe('pending_approval');
    expect(order.approval).toBeUndefined();
    expect(order.tasks).toEqual([]);
    await expect(
      page.getByRole('button', { name: order.number, exact: true }),
    ).toBeVisible();
  }
  expect(created.map((order) => order.intent.service).sort()).toEqual(
    ['TCP/443\nTCP/8443', 'TCP/8443'].sort(),
  );

  await page.reload();
  await expect(page.getByText('已提交 2 / 2', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: '提交 2 张申请', exact: true }),
  ).toHaveCount(0);
  expect((await readDraft(page, draftId)).submissions).toEqual(
    submitted.submissions,
  );
  expect((await readOrders(page)).map((order) => order.id).sort()).toEqual(
    before.map((order) => order.id).sort(),
  );

  const first = created[0];
  const second = created[1];
  await page.getByRole('button', { name: first.number, exact: true }).click();
  await expect
    .poll(() => route(page).searchParams.get('orderId'))
    .toBe(first.id);
  await expect(
    page.getByRole('textbox', { name: '确认备注（选填）', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('checkbox', { name: /确认本工单访问范围/u }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: '确认并加入队列', exact: true })
    .click();
  await expect.poll(() => route(page).pathname).toBe('/firemon/deployments');
  await expect
    .poll(() => route(page).searchParams.get('orderId'))
    .toBe(first.id);
  const after = await readOrders(page);
  const queued = after.find((order) => order.id === first.id);
  expect(queued?.status).toBe('queued');
  expect(queued?.approval?.comment).toBe('');
  expect(queued?.tasks).toHaveLength(1);
  expect(queued?.tasks[0].orderId).toBe(first.id);
  expect(after.find((order) => order.id === second.id)).toEqual(second);
  expect(
    after
      .filter((order) => order.tasks.length)
      .map((order) => order.id)
      .sort(),
  ).toEqual(
    [
      ...before.filter((order) => order.tasks.length).map((order) => order.id),
      first.id,
    ].sort(),
  );
});

test('V3.3-DESIGN-02 设计刷新恢复同一用户完整选择，返回调整重算且清空候选接受', async ({
  page,
}) => {
  const draftId = await openTwoRowDesign(page);
  const original = await readDraft(page, draftId);
  expect(original.actorId).toBe(1);
  expect(original.selection.sourceDraft).toHaveLength(2);
  expect(
    original.selection.selectedCandidates
      .map((candidate) => candidate.kind)
      .sort(),
  ).toEqual(['add', 'modify']);
  expect(original.selection.acceptedModificationIds).toHaveLength(1);
  await page.reload();
  await expect(page.getByText('2 条申请', { exact: true })).toBeVisible();
  expect((await readDraft(page, draftId)).selection).toEqual(
    original.selection,
  );
  await page.getByRole('button', { name: '返回调整', exact: true }).click();
  await expect.poll(() => route(page).pathname).toBe('/firemon/policies');
  await expect
    .poll(() => route(page).searchParams.get('restoreDraft'))
    .toBe(draftId);
  await expect(
    page.getByText('已恢复设计输入并重新查询', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('已查询 2 条需求', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('已选 0 条需求', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: '选择第 2 行需求', exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: '编辑需求', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue('10.64.20.30');
  await expect(
    page.getByRole('textbox', { name: '第 2 行服务端口', exact: true }),
  ).toHaveValue('443, 8443');
  expect((await readDraft(page, draftId)).selection.sourceDraft[1].ports).toBe(
    '443,8443',
  );
  await expect(
    page.getByRole('button', { name: '建议修改 1 条', exact: true }),
  ).toBeVisible();
});

test('V3.3-DESIGN-03 管理员全量工单读取不扩大到其他用户私有设计草稿', async ({
  page,
}) => {
  const draftId = await openTwoRowDesign(page, 'operator');
  const original = await readDraft(page, draftId, 2);
  expect(original.actorId).toBe(2);
  await page.goto('about:blank');
  await page.goto(
    `/#/firemon/policies/design?preview=1&previewUser=admin&instanceId=101&snapshotId=7001&batchDraft=${draftId}`,
  );
  await expect(
    page.getByText('无法恢复设计草稿', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('草稿不存在，或不属于当前登录用户。', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: '提交 2 张申请', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText('2 条申请', { exact: true })).toHaveCount(0);
  expect(await readDraft(page, draftId, 2)).toEqual(original);
  await page.goto('about:blank');
  await page.goto(
    `/#/firemon/policies/design?preview=1&previewUser=operator&instanceId=101&snapshotId=7001&batchDraft=${draftId}`,
  );
  await expect(page.getByText('2 条申请', { exact: true })).toBeVisible();
  expect((await readDraft(page, draftId, 2)).selection).toEqual(
    original.selection,
  );
});

test('V3.3-DESIGN-04 核对表聚焦复制完整行与单元格，接口描述仅保存用户输入', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const target = window as unknown as { motorCopiedValues: string[] };
    target.motorCopiedValues = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          target.motorCopiedValues.push(value);
        },
      },
    });
  });
  const input = {
    source: '10.64.20.30\n10.64.20.31\n10.64.20.32\n10.64.20.33',
    destination: '10.64.30.30',
    ports: '8443,9443,10443,11443',
    description: '支付平台健康检查接口',
  };
  const draftId = await openTwoRowDesign(page, 'admin', input);
  await expect(
    page.getByRole('columnheader', { name: '接口描述', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(input.description, { exact: true }),
  ).toBeVisible();
  const copied = () =>
    page.evaluate(
      () =>
        (window as unknown as { motorCopiedValues: string[] })
          .motorCopiedValues,
    );
  const service = 'TCP/8443\nTCP/9443\nTCP/10443\nTCP/11443';
  const fullRow = `"${input.source}"\t${input.destination}\t"${service}"\t${input.description}`;
  const payloads = [
    ['复制第 1 行源 IP', input.source],
    ['复制第 1 行目的 IP', input.destination],
    ['复制第 1 行服务', service],
    ['复制第 1 行接口描述', input.description],
    ['复制第 1 行', fullRow],
  ];
  expect(await copied()).toEqual([]);
  for (const [label, expected] of payloads) {
    const button = page.getByRole('button', { name: label, exact: true });
    const count = (await copied()).length;
    await button.focus();
    await expect(button).toBeFocused();
    expect(await copied()).toHaveLength(count);
    await button.press('Enter');
    await expect.poll(async () => (await copied()).at(-1)).toBe(expected);
    expect(await copied()).toHaveLength(count + 1);
  }
  const beforeIds = new Set((await readOrders(page)).map((order) => order.id));
  await page
    .getByRole('button', { name: '提交 2 张申请', exact: true })
    .click();
  await expect(page.getByText('已提交 2 / 2', { exact: true })).toBeVisible();
  const submitted = await readDraft(page, draftId);
  expect(submitted.submissionMeta).toEqual({ title: '', reason: '' });
  const created = (await readOrders(page)).filter(
    (order) => !beforeIds.has(order.id),
  );
  expect(created).toHaveLength(2);
  expect(created.map((order) => order.intent.reason).sort()).toEqual(
    ['', input.description].sort(),
  );
  expect(
    created.every(
      (order) =>
        order.status === 'pending_approval' && order.tasks.length === 0,
    ),
  ).toBe(true);
});
