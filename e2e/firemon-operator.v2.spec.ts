import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test';

/** Operator flows against the isolated fixture; no real firewall commands run. */
const clipboardMarker = 'motor-operator-copy-test: explicitly seeded clipboard';
const serviceMembers = [
  'OPS_SSH',
  'OPS_RDP',
  'OPS_HTTPS',
  'OPS_HTTPS_ALT',
  'OPS_VNC',
  'OPS_SNMP',
  'OPS_AGENT_PORTS',
];
const serviceConfig = [
  `set vsys vsys1 service-group OPS_SERVICE_SET members [ ${serviceMembers.join(' ')} ]`,
  'set vsys vsys1 service-group OPS_SERVICE_SET description "运维服务组合"',
].join('\n');

async function openCatalog(page: Page, kind = 'address', keyword = '') {
  const query = new URLSearchParams({
    instanceId: '101',
    snapshotId: '7001',
    kind,
    preview: '1',
    ...(keyword ? { keyword } : {}),
  });
  await page.goto(`/#/firemon/objects?${query}`);
  await expect(
    page.getByRole('combobox', { name: '选择防火墙实例', exact: true }),
  ).toBeVisible();
}

function parameter(page: Page, key: string) {
  return new URL(
    new URL(page.url()).hash.slice(1),
    'http://motor.local',
  ).searchParams.get(key);
}

function nativeCopy(scope: Page | Locator, name: string) {
  return scope.getByRole('button', {
    name: `复制 ${name} 的配置片段`,
    exact: true,
  });
}

function objectRow(page: Page, name: string) {
  return page.getByRole('row').filter({ has: nativeCopy(page, name) });
}

async function copyObject(page: Page, name: string) {
  const row = objectRow(page, name);
  const copy = nativeCopy(row, name);
  await copy.focus();
  await copy.click();
}

async function seedClipboard(page: Page, context: BrowserContext) {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.bringToFront();
  // Always write known fixture text before any read. Never inspect prior content.
  await page.evaluate(
    async (value) => navigator.clipboard.writeText(value),
    clipboardMarker,
  );
}

async function clipboardText(page: Page) {
  return page.evaluate(() => navigator.clipboard.readText());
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

test('悬停与键盘聚焦只显示复制入口，点击写入真实剪贴板且不打开对象', async ({
  page,
  context,
}) => {
  await openCatalog(page);
  await seedClipboard(page, context);
  const row = objectRow(page, 'PAY_APP_NET');
  const name = row.getByRole('button', { name: 'PAY_APP_NET', exact: true });
  const copy = nativeCopy(row, 'PAY_APP_NET');
  const originalUrl = page.url();
  await expect(copy).toHaveText('');
  await expect(
    row.getByRole('button', { name: /选择.*复制内容/u }),
  ).toHaveCount(0);
  await expect(copy).toHaveCSS('opacity', '0');

  await name.hover();
  await expect(copy).toHaveCSS('opacity', '1');
  await expect.poll(() => clipboardText(page)).toBe(clipboardMarker);

  await page.mouse.move(0, 0);
  await name.focus();
  await page.keyboard.press('Tab');
  await expect(copy).toBeFocused();
  await expect(copy).toHaveCSS('opacity', '1');
  await expect.poll(() => clipboardText(page)).toBe(clipboardMarker);

  await copy.click();
  await expect
    .poll(() => clipboardText(page))
    .toContain('set vsys vsys1 address PAY_APP_NET ip-netmask 10.64.20.0/24');
  const copied = await clipboardText(page);
  expect(copied).not.toMatch(/^(?:commit|delete|move)\b/mu);
  expect(copied).not.toContain('…');
  await expect(page).toHaveURL(originalUrl);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByText('已复制 PAY_APP_NET 的配置片段', { exact: true }),
  ).toBeVisible();
  await expect(copy).toHaveClass(/is-copied/u);
});

test('对象默认一键复制完整配置，IP与服务端口保留字段就地复制', async ({
  page,
  context,
}) => {
  await openCatalog(page, 'address', 'PAY_DB');
  await seedClipboard(page, context);
  await copyObject(page, 'PAY_DB');
  await expect
    .poll(() => clipboardText(page))
    .toContain('set vsys vsys1 address PAY_DB ip-netmask 10.64.30.10/32');
  const ipCopy = objectRow(page, 'PAY_DB').getByRole('button', {
    name: '复制 PAY_DB 的定义值 10.64.30.10/32',
    exact: true,
  });
  await ipCopy.focus();
  await ipCopy.click();
  await expect.poll(() => clipboardText(page)).toBe('10.64.30.10/32');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await openCatalog(page, 'service', 'MYSQL');
  const portCopy = objectRow(page, 'MYSQL').getByRole('button', {
    name: '复制 MYSQL 的定义值 TCP/3306',
    exact: true,
  });
  await portCopy.focus();
  await portCopy.click();
  await expect.poll(() => clipboardText(page)).toBe('TCP/3306');

  await openCatalog(page, 'service-group', 'OPS_SERVICE_SET');
  await copyObject(page, 'OPS_SERVICE_SET');
  await expect.poll(() => clipboardText(page)).toBe(serviceConfig);
  expect((await clipboardText(page)).split('\n')).toHaveLength(2);
  await expect(page.getByText('选择复制内容', { exact: true })).toHaveCount(0);
  await expect.poll(() => parameter(page, 'objectId')).toBeNull();
});

test('十类防火墙对象名称旁仅有一个无常驻文字的配置复制入口', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const examples = [
    ['address', 'PAY_APP_NET'],
    ['address-group', 'OPS_CLIENTS'],
    ['service', 'MYSQL'],
    ['service-group', 'OPS_SERVICE_SET'],
    ['zone', 'APP'],
    ['interface', 'ethernet1/1'],
    ['route', 'DEFAULT-INTERNET'],
    ['rule', 'PAY-APP-TO-DB'],
    ['static-nat', 'DNAT-PAY-PUBLIC'],
    ['dynamic-nat', 'SNAT-OPS-PUBLIC-POOL'],
  ] as const;
  for (const [kind, name] of examples) {
    await test.step(`${kind}: ${name}`, async () => {
      await openCatalog(page, kind, name);
      const row = objectRow(page, name);
      const copy = nativeCopy(row, name);
      await expect(copy).toHaveCount(1);
      await expect(copy).toBeEnabled();
      await expect(copy).toHaveText('');
      // Related interfaces or objects in other cells retain their own single action.
      const identityCell = row.getByRole('cell').filter({
        has: nativeCopy(page, name),
      });
      await expect(identityCell).toHaveCount(1);
      await expect(
        identityCell.locator('.fw-object-copy-actions').getByRole('button'),
      ).toHaveCount(1);
      await expect(
        row.getByRole('button', { name: /选择.*复制内容/u }),
      ).toHaveCount(0);
      await copy.focus();
      await expect(copy).toHaveCSS('opacity', '1');
      await expect.poll(() => parameter(page, 'kind')).toBe(kind);
    });
  }
});

test('策略原生片段保留区域与对象引用，依赖单列，缺失应用不补成any或执行命令', async ({
  page,
  context,
}) => {
  await page.goto(
    '/#/firemon/policies?instanceId=101&snapshotId=7001&preview=1&ruleId=4201&detailTab=native',
  );
  const drawer = page.getByRole('dialog', { name: '策略详情', exact: true });
  const code = drawer.getByRole('region', {
    name: 'OPS-TO-PROD-SERVICES 的原生配置片段',
    exact: true,
  });
  await expect(code).toBeVisible();
  await expect(drawer.getByText('原生顺序 #52', { exact: true })).toBeVisible();
  await expect(
    drawer.getByText('引用的对象与系统项', { exact: true }),
  ).toBeVisible();
  await expect(
    drawer.getByRole('button', { name: 'OPS_CLIENTS', exact: true }),
  ).toBeVisible();
  await expect(code).toContainText('from OPS');
  await expect(code).toContainText('to PROD');
  await expect(code).toContainText('source [ OPS_CLIENTS OPS_BREAKGLASS ]');
  await expect(code).toContainText('service [ OPS_SERVICE_SET OPS_TLS_ALIAS ]');
  const displayed = await code.textContent();
  expect(displayed).not.toMatch(/\bapplication any\b/u);
  expect(displayed).not.toMatch(/^(?:commit|delete|move)\b/mu);
  expect(displayed).not.toMatch(/^set (?:vsys vsys1 |shared )?address\b/mu);
  await seedClipboard(page, context);
  const copy = drawer.getByRole('button', {
    name: '复制本条配置片段',
    exact: true,
  });
  await expect(copy).toHaveText('');
  await expect(
    drawer.getByRole('button', { name: /复制.*配置片段/u }),
  ).toHaveCount(1);
  await copy.click();
  await expect.poll(() => clipboardText(page)).toBe(displayed);
  await expect.poll(() => parameter(page, 'ruleId')).toBe('4201');
  await expect(page.getByRole('dialog')).toHaveCount(1);

  await drawer.getByRole('tab', { name: '规则信息', exact: true }).click();
  await expect(
    drawer.getByText('未采集（不等于 any）', { exact: true }),
  ).toBeVisible();
});

test('剪贴板被拒绝时展示完整手动复制文本，不报告成功或打开其他对象', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          throw new DOMException('Denied for this test', 'NotAllowedError');
        },
      },
    });
  });
  await openCatalog(page, 'service-group', 'OPS_SERVICE_SET');
  await copyObject(page, 'OPS_SERVICE_SET');
  const manual = page.getByRole('dialog', { name: '复制未完成', exact: true });
  await expect(manual).toBeVisible();
  await expect(
    manual.getByRole('textbox', { name: '待手动复制的完整内容', exact: true }),
  ).toHaveValue(serviceConfig);
  await expect(
    manual.getByRole('textbox', { name: '待手动复制的完整内容', exact: true }),
  ).toBeFocused();
  await expect(
    page.getByText('已复制 OPS_SERVICE_SET 的配置片段', { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect.poll(() => parameter(page, 'objectId')).toBeNull();
  await manual.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(manual).not.toBeVisible();
});

test('触屏复制入口常显，原生配置和依赖在窄屏内滚动且保持单层详情', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: { width: 430, height: 932 },
    hasTouch: true,
    isMobile: true,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  try {
    const page = await context.newPage();
    await openCatalog(page, 'service-group', 'OPS_SERVICE_SET');
    await seedClipboard(page, context);
    const row = objectRow(page, 'OPS_SERVICE_SET');
    await expect(nativeCopy(row, 'OPS_SERVICE_SET')).toHaveCSS('opacity', '1');
    await expect(nativeCopy(row, 'OPS_SERVICE_SET')).toHaveText('');
    await nativeCopy(row, 'OPS_SERVICE_SET').tap();
    await expect.poll(() => clipboardText(page)).toBe(serviceConfig);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expectNoDocumentOverflow(page);
    await row
      .getByRole('button', {
        name: 'OPS_SERVICE_SET',
        exact: true,
      })
      .tap();
    const drawer = page.getByRole('dialog', {
      name: /对象详情 · OPS_SERVICE_SET/u,
    });
    await drawer.getByRole('tab', { name: '原生配置', exact: true }).tap();
    const code = drawer.getByRole('region', {
      name: 'OPS_SERVICE_SET 的原生配置片段',
      exact: true,
    });
    await expect(code).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(nativeCopy(drawer, 'OPS_SERVICE_SET')).toHaveCount(1);
    await expect(nativeCopy(drawer, 'OPS_SERVICE_SET')).toHaveText('');
    await expectNoDocumentOverflow(page);
    await page.getByRole('checkbox', { name: '自动换行', exact: true }).check();
    await expectNoDocumentOverflow(page);
    await expect(code).toContainText('OPS_AGENT_PORTS');
  } finally {
    await context.close();
  }
});

test('切换实例或使用无效快照后不出现其他设备的配置与复制入口', async ({
  page,
  context,
}) => {
  await openCatalog(page);
  await seedClipboard(page, context);
  await expect(nativeCopy(page, 'PAY_APP_NET')).toBeEnabled();
  await page
    .getByRole('combobox', { name: '选择防火墙实例', exact: true })
    .click();
  await page
    .getByText('上海 · 核心出口 HA', { exact: true })
    .filter({ visible: true })
    .click();
  await expect.poll(() => parameter(page, 'instanceId')).toBe('102');
  await expect.poll(() => parameter(page, 'snapshotId')).toBe('7002');
  await expect(nativeCopy(page, 'PAY_APP_NET')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'PAY_APP_NET', exact: true }),
  ).toHaveCount(0);
  await expect.poll(() => clipboardText(page)).toBe(clipboardMarker);

  await page.goto(
    '/#/firemon/objects?instanceId=101&snapshotId=7002&kind=address&objectId=1001&view=native&preview=1',
  );
  await expect(
    page.getByText('请求的实例或快照未载入', { exact: true }),
  ).toBeVisible();
  await expect(nativeCopy(page, 'PAY_APP_NET')).toHaveCount(0);
  await expect(
    page.getByRole('region', {
      name: 'PAY_APP_NET 的原生配置片段',
      exact: true,
    }),
  ).toHaveCount(0);
  await expect.poll(() => clipboardText(page)).toBe(clipboardMarker);
});

test('FQDN和动态组复制原生定义，内置服务禁用并说明原因且不回退复制名称', async ({
  page,
  context,
}) => {
  await openCatalog(page, 'address', 'VENDOR_UPDATES');
  await seedClipboard(page, context);
  await copyObject(page, 'VENDOR_UPDATES');
  await expect
    .poll(() => clipboardText(page))
    .toContain('address VENDOR_UPDATES fqdn updates.example.net');

  await openCatalog(page, 'address-group', 'DMZ_AUTO');
  await copyObject(page, 'DMZ_AUTO');
  await expect
    .poll(() => clipboardText(page))
    .toContain('address-group DMZ_AUTO dynamic filter "\'update-client\'"');
  expect(await clipboardText(page)).not.toContain(' static ');

  await openCatalog(page, 'service', 'APPLICATION_DEFAULT');
  await seedClipboard(page, context);
  const unavailable = nativeCopy(page, 'APPLICATION_DEFAULT');
  await expect(unavailable).toBeDisabled();
  await expect(unavailable).toHaveAttribute(
    'aria-description',
    /不是可创建的自定义 service 对象/u,
  );
  await unavailable.focus();
  await expect(page.getByRole('tooltip')).toContainText(
    '不是可创建的自定义 service 对象',
  );
  await unavailable.press('Enter');
  await expect.poll(() => clipboardText(page)).toBe(clipboardMarker);
  await expect(
    page.getByRole('button', { name: /选择.*复制内容/u }),
  ).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
