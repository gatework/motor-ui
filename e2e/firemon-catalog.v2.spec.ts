import { expect, type Page, test } from '@playwright/test';

/** Real browser flows against the isolated v2 product prototype. */
async function openCatalog(page: Page, kind = 'address') {
  await page.goto(
    `/#/firemon/objects?instanceId=101&snapshotId=7001&kind=${kind}&preview=1`,
  );
  await expect(
    page.getByRole('combobox', { name: '选择防火墙实例', exact: true }),
  ).toBeVisible();
}

function parameter(page: Page, key: string) {
  const route = new URL(page.url()).hash.slice(1);
  return new URL(route, 'http://motor.local').searchParams.get(key);
}

function catalogTab(page: Page, label: string) {
  // AntD adds a spoken "Tab N of 10" prefix while a tab has keyboard focus.
  // The actual label and item count remain stable at the end of its name.
  return page.getByRole('tablist').getByRole('tab', {
    name: new RegExp(`${label}\\s*\\d+$`, 'u'),
  });
}

function basicObjectDrawer(page: Page, name: string) {
  return page.getByRole('dialog', {
    name: new RegExp(`对象详情 · ${name}`, 'u'),
  });
}

async function expectNoDocumentOverflow(page: Page) {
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
}

test('十个横向对象页签分别呈现其专用列', async ({ page }) => {
  test.setTimeout(45_000);
  await openCatalog(page);
  const tablist = page.getByRole('tablist');
  await expect(tablist.getByRole('tab')).toHaveCount(10);
  await expect
    .poll(() =>
      tablist.getByRole('tab').evaluateAll((tabs) => {
        const tops = tabs.map((tab) => tab.getBoundingClientRect().top);
        return Math.max(...tops) - Math.min(...tops);
      }),
    )
    .toBeLessThanOrEqual(2);

  const types = [
    {
      label: '地址',
      kind: 'address',
      headers: ['对象名称', '地址 / 网段', '引用策略'],
    },
    {
      label: '地址组',
      kind: 'address-group',
      headers: ['对象名称', '成员 / 匹配条件', '其他用途'],
    },
    {
      label: '服务',
      kind: 'service',
      headers: ['对象名称', '协议 / 端口', '引用策略'],
    },
    {
      label: '服务组',
      kind: 'service-group',
      headers: ['对象名称', '成员 / 匹配条件', '其他用途'],
    },
    {
      label: '安全区域',
      kind: 'zone',
      headers: ['区域名称', '成员接口', '接口所属网段', '引用策略'],
    },
    {
      label: '接口',
      kind: 'interface',
      headers: ['接口名称', '接口地址', '接口类型', '安全区域', '配置状态'],
    },
    {
      label: '路由',
      kind: 'route',
      headers: ['目的前缀', '下一跳', '出接口', '虚拟路由器', 'Metric'],
    },
    {
      label: '策略',
      kind: 'rule',
      headers: ['源地址', '目的地址', '服务端口', '动作 / 状态'],
    },
    {
      label: '静态 NAT',
      kind: 'static-nat',
      headers: ['匹配源地址', '匹配目的地址', '匹配服务', '转换后地址'],
    },
    {
      label: '动态 NAT',
      kind: 'dynamic-nat',
      headers: ['匹配源地址', '匹配目的地址', '匹配服务', '转换地址池 / 接口'],
    },
  ];
  for (const type of types) {
    await test.step(type.label, async () => {
      const tab = catalogTab(page, type.label);
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expect.poll(() => parameter(page, 'kind')).toBe(type.kind);
      for (const name of type.headers) {
        await expect(
          page.getByRole('columnheader', { name, exact: true }),
        ).toBeVisible();
      }
    });
  }
});

test('路由通过出接口继续下钻安全区域，引用清单保持同一快照', async ({
  page,
}) => {
  await openCatalog(page, 'route');
  await page
    .getByRole('button', { name: '查看 DEFAULT-INTERNET', exact: true })
    .click();
  const route = page.getByRole('dialog', { name: /DEFAULT-INTERNET/u });
  await expect(route).toBeVisible();
  await expect(route.getByText('0.0.0.0/0', { exact: true })).toBeVisible();
  await expect(route.getByText('203.0.113.1', { exact: true })).toBeVisible();
  await route
    .getByRole('button', { name: '查看 ethernet1/1', exact: true })
    .click();

  const networkInterface = page.getByRole('dialog', { name: /ethernet1\/1/u });
  await expect(networkInterface).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect.poll(() => parameter(page, 'objectId')).toBe('5101');
  await expect(
    networkInterface.getByText('203.0.113.2/24', { exact: true }),
  ).toBeVisible();
  await expect(
    networkInterface.getByText('配置启用', { exact: true }),
  ).toBeVisible();
  await networkInterface
    .getByRole('button', { name: '查看 UNTRUST', exact: true })
    .click();

  const zone = page.getByRole('dialog', { name: /UNTRUST/u });
  await expect(zone).toBeVisible();
  await expect.poll(() => parameter(page, 'objectId')).toBe('5007');
  await expect.poll(() => parameter(page, 'snapshotId')).toBe('7001');
  await expect(zone.getByText('203.0.113.0/24', { exact: true })).toBeVisible();
  await zone.getByRole('tab', { name: /引用策略\s+1$/u }).click();
  await expect(
    zone.getByRole('button', {
      name: '查看 DMZ-TO-EXTERNAL-UPDATES',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    zone.getByText('目的区域 → UNTRUST', { exact: true }),
  ).toBeVisible();
  await zone.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => parameter(page, 'objectId')).toBeNull();
  await expect(catalogTab(page, '安全区域')).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('公网地址沿NAT用途进入转换详情，并识别转换后对象的同一用途', async ({
  page,
}) => {
  await openCatalog(page);
  const publicAddress = page.getByRole('row').filter({
    has: page.getByRole('button', { name: 'PAY_PUBLIC_VIP', exact: true }),
  });
  await expect(
    publicAddress.getByRole('button', {
      name: '查看 PAY_PUBLIC_VIP 的引用策略',
      exact: true,
    }),
  ).toHaveText('0');
  await expect(publicAddress.getByText('NAT 1', { exact: true })).toBeVisible();
  await publicAddress
    .getByRole('button', { name: 'PAY_PUBLIC_VIP', exact: true })
    .click();
  const address = basicObjectDrawer(page, 'PAY_PUBLIC_VIP');
  await expect(address).toBeVisible();
  await address.getByRole('tab', { name: '其他用途', exact: true }).click();
  await address
    .getByRole('button', { name: 'DNAT-PAY-PUBLIC', exact: true })
    .click();

  const nat = page.getByRole('dialog', { name: /DNAT-PAY-PUBLIC/u });
  await expect(nat).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect.poll(() => parameter(page, 'kind')).toBe('static-nat');
  await expect(
    nat.getByRole('columnheader', { name: '转换前匹配值', exact: true }),
  ).toBeVisible();
  await expect(
    nat.getByRole('columnheader', { name: '转换结果', exact: true }),
  ).toBeVisible();
  const destination = nat.getByRole('row').filter({
    has: page.getByRole('cell', { name: '目的地址', exact: true }),
  });
  await expect(destination).toContainText('203.0.113.20/32');
  await expect(destination).toContainText('10.64.40.10/32');
  await destination
    .getByRole('button', { name: '查看 API_GATEWAY', exact: true })
    .click();

  const gateway = basicObjectDrawer(page, 'API_GATEWAY');
  await expect(gateway).toBeVisible();
  await expect.poll(() => parameter(page, 'objectId')).toBe('1006');
  await expect(
    gateway.getByText('10.64.40.10/32', { exact: true }),
  ).toBeVisible();
  await gateway.getByRole('tab', { name: '其他用途', exact: true }).click();
  await expect(
    gateway.getByRole('button', { name: 'DNAT-PAY-PUBLIC', exact: true }),
  ).toBeVisible();
  await expect(
    gateway.getByRole('button', { name: 'DNAT-PAY-PUBLIC', exact: true }),
  ).toHaveCount(1);
  await gateway.getByRole('button', { name: '关闭', exact: true }).click();
  const gatewayRow = page.getByRole('row').filter({
    has: page.getByRole('button', { name: 'API_GATEWAY', exact: true }),
  });
  await expect(gatewayRow.getByText('NAT 1', { exact: true })).toBeVisible();
});

test('窄屏保持文档宽度，溢出的横向页签可用键盘连续操作', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCatalog(page);
  await expectNoDocumentOverflow(page);

  const address = catalogTab(page, '地址');
  await address.focus();
  await address.press('End');
  const dynamicNat = catalogTab(page, '动态 NAT');
  await expect(dynamicNat).toBeFocused();
  await dynamicNat.press('Enter');
  await expect(dynamicNat).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => parameter(page, 'kind')).toBe('dynamic-nat');
  await expect(
    page.getByRole('columnheader', { name: '转换地址池 / 接口', exact: true }),
  ).toBeVisible();
  await expectNoDocumentOverflow(page);

  await dynamicNat.press('Home');
  await expect(address).toBeFocused();
  await address.press('Enter');
  await expect.poll(() => parameter(page, 'kind')).toBe('address');
  await address.press('ArrowRight');
  const addressGroup = catalogTab(page, '地址组');
  await expect(addressGroup).toBeFocused();
  await addressGroup.press('Enter');
  await expect(addressGroup).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => parameter(page, 'kind')).toBe('address-group');
  await expect(
    page.getByRole('button', { name: 'PAYMENT_SERVERS', exact: true }),
  ).toBeVisible();
  await expectNoDocumentOverflow(page);
});
