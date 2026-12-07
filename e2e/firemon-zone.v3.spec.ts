import { expect, type Page, test } from '@playwright/test';

/** Local range design only. These flows do not call a firewall or save settings. */
async function openZones(page: Page) {
  await page.goto(
    '/#/firemon/zone-bindings?instanceId=101&snapshotId=7001&preview=1',
  );
  await expect(
    page.getByRole('combobox', { name: '选择防火墙实例', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: '选择安全区域', exact: true }),
  ).toBeVisible();
}

function parameter(page: Page, key: string) {
  return new URL(
    new URL(page.url()).hash.slice(1),
    'http://motor.local',
  ).searchParams.get(key);
}

function zoneButton(page: Page, key: string) {
  return page
    .getByRole('navigation', { name: '选择安全区域', exact: true })
    .getByRole('button', { name: new RegExp(`^${key}`, 'u') });
}

function included(page: Page) {
  return page.getByRole('textbox', { name: '包含网段', exact: true });
}

function excluded(page: Page) {
  return page.getByRole('textbox', { name: '区域排除', exact: true });
}

async function compute(page: Page) {
  await page.getByRole('button', { name: /预览影响$/u }).click();
}

async function expectEffectiveCount(page: Page, count: string) {
  await expect(
    page.locator('.fm-zone-result-final').getByText(count, { exact: true }),
  ).toBeVisible();
}

test('区域目录与对象快照一致，APP 五个网段去除保留段后为 1,264 个地址', async ({
  page,
}) => {
  await openZones(page);
  const nav = page.getByRole('navigation', {
    name: '选择安全区域',
    exact: true,
  });
  await expect(nav.locator('button[aria-pressed]')).toHaveCount(7);
  await expect(zoneButton(page, 'APP')).toHaveAttribute('aria-pressed', 'true');
  await expect(included(page)).toHaveValue(
    '10.64.20.0/24\n10.80.20.0/24\n10.80.21.0/24\n10.80.22.0/24\n10.80.23.0/24',
  );
  await expect(
    page.locator('.fm-zone-result-metrics').getByText('1,280', { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('.fm-zone-result-metrics').getByText('16', { exact: true }),
  ).toBeVisible();
  await expectEffectiveCount(page, '1,264');
  await expect(
    page.getByText(
      '统计为地址集合大小，含网络地址与广播地址，不表示可用主机数。',
      { exact: true },
    ),
  ).toBeVisible();
  await zoneButton(page, 'UNTRUST').click();
  await expect(included(page)).toHaveValue('203.0.113.0/24');
  await expect(excluded(page)).toHaveValue('');
  await expectEffectiveCount(page, '256');
});

test('有效集合真实计算并复制全部 CIDR，保护范围与路由推断排除保持独立', async ({
  page,
  context,
}) => {
  await openZones(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.bringToFront();
  await page.evaluate(() =>
    navigator.clipboard.writeText('motor-zone-known-test-marker'),
  );
  await included(page).fill('10.64.20.0/24');
  await excluded(page).fill('10.64.20.0/28');
  await page.getByRole('switch', { name: '参与保护范围', exact: true }).click();
  await page
    .getByRole('button', { name: /高级设置.*路由归属推断排除/u })
    .click();
  await page
    .getByRole('textbox', { name: '忽略的精确路由前缀', exact: true })
    .fill('10.64.20.0/24');
  await compute(page);
  await expectEffectiveCount(page, '240');
  await expect(page.getByText('不参与分析', { exact: true })).toBeVisible();
  await expect(page.getByText('1 个精确前缀', { exact: true })).toBeVisible();
  await page
    .getByRole('button', { name: '复制有效范围的全部 CIDR', exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('10.64.20.16/28\n10.64.20.32/27\n10.64.20.64/26\n10.64.20.128/25');
  await expect.poll(() => parameter(page, 'instanceId')).toBe('101');
  await expect.poll(() => parameter(page, 'snapshotId')).toBe('7001');
});

test('无效 IPv4、主机位与 IPv6 保留字段错误，不显示假成功或零地址结果', async ({
  page,
}) => {
  await openZones(page);
  await included(page).fill('256.0.0.0/24');
  await compute(page);
  await expect(page.getByText(/不是有效的 IPv4 CIDR/u)).toBeVisible();
  await expect(page.locator('.fm-zone-result-final')).toHaveCount(0);
  await included(page).fill('10.64.20.1/24');
  await compute(page);
  await expect(
    page.getByText(/包含主机位；请明确使用网络地址 10\.64\.20\.0\/24/u),
  ).toBeVisible();
  await included(page).fill('2001:db8::/32');
  await compute(page);
  await expect(
    page.getByText(/为 IPv6；当前本地预览仅支持 IPv4/u),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /暂存本页草稿$/u }),
  ).toHaveCount(0);
});

test('未暂存内容切区与切换防火墙均可取消，取消后输入与快照保持', async ({
  page,
}) => {
  await openZones(page);
  await included(page).fill('10.100.0.0/24');
  await excluded(page).fill('');
  await zoneButton(page, 'DATABASE').click();
  const zoneConfirm = page.getByRole('dialog', {
    name: '切换区域并放弃未暂存的修改？',
    exact: true,
  });
  await expect(zoneConfirm).toBeVisible();
  await zoneConfirm
    .getByRole('button', { name: '继续编辑', exact: true })
    .click();
  await expect(zoneButton(page, 'APP')).toHaveAttribute('aria-pressed', 'true');
  await expect(included(page)).toHaveValue('10.100.0.0/24');

  await page
    .getByRole('combobox', { name: '选择防火墙实例', exact: true })
    .click();
  await page.getByText('上海 · 核心出口 HA', { exact: true }).click();
  const leaveConfirm = page.getByRole('dialog', {
    name: '离开并放弃未暂存的修改？',
    exact: true,
  });
  await expect(leaveConfirm).toBeVisible();
  await leaveConfirm
    .getByRole('button', { name: '继续编辑', exact: true })
    .click();
  await expect.poll(() => parameter(page, 'instanceId')).toBe('101');
  await expect.poll(() => parameter(page, 'snapshotId')).toBe('7001');
  await expect(included(page)).toHaveValue('10.100.0.0/24');
});

test('本页草稿切区可恢复，离开时明确确认并带同一快照进入区域对象', async ({
  page,
}) => {
  await openZones(page);
  await included(page).fill('10.64.20.0/24');
  await compute(page);
  await page.getByRole('button', { name: /暂存本页草稿$/u }).click();
  await expect(page.getByText('本页草稿已暂存', { exact: true })).toBeVisible();
  await zoneButton(page, 'DATABASE').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await zoneButton(page, 'APP').click();
  await expect(included(page)).toHaveValue('10.64.20.0/24');
  await expectEffectiveCount(page, '240');
  await page.getByRole('button', { name: /查看区域对象/u }).click();
  const confirm = page.getByRole('dialog', {
    name: '离开并清除本页草稿？',
    exact: true,
  });
  await expect(confirm).toBeVisible();
  await confirm
    .getByRole('button', { name: '放弃并离开', exact: true })
    .click();
  await expect(page).toHaveURL(/\/firemon\/objects\?/u);
  await expect.poll(() => parameter(page, 'objectId')).toBe('5001');
  await expect.poll(() => parameter(page, 'instanceId')).toBe('101');
  await expect.poll(() => parameter(page, 'snapshotId')).toBe('7001');
  await expect(page.getByRole('dialog', { name: /APP/u })).toBeVisible();
});

test('窄屏保持区域搜索、编辑与预览操作可达，不出现整页横向溢出', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openZones(page);
  await expect(
    page.getByRole('textbox', { name: '搜索安全区域', exact: true }),
  ).toBeVisible();
  await expect(included(page)).toBeVisible();
  await expectEffectiveCount(page, '1,264');
  await page
    .getByRole('button', { name: /暂存本页草稿$/u })
    .scrollIntoViewIfNeeded();
  await expect(
    page.getByRole('button', { name: /暂存本页草稿$/u }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          Math.max(
            document.documentElement.scrollWidth,
            document.body.scrollWidth,
          ) - document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(1);
});
