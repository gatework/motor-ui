import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import readXlsxFile from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';

const headers = ['源IP', '目的IP', '服务端口', '接口描述'];
const mixedServices = 'TCP/443\nTCP/8443\nUDP/53\nUDP/123';

async function openQuery(page: Page) {
  await page.goto(
    '/#/firemon/policies?preview=1&tab=query&instanceId=101&snapshotId=7001',
  );
  await expect(
    page.getByRole('button', { name: '查询策略', exact: true }),
  ).toBeVisible();
}

async function fillAddresses(
  page: Page,
  source = '10.64.20.30',
  destination = '10.64.30.30',
) {
  await page
    .getByRole('textbox', { name: '第 1 行源 IP', exact: true })
    .fill(source);
  await page
    .getByRole('textbox', { name: '第 1 行目的 IP', exact: true })
    .fill(destination);
}

async function chooseProtocol(page: Page, protocol: 'TCP' | 'UDP' | 'IP') {
  await page
    .getByRole('combobox', { name: '第 1 行服务协议', exact: true })
    .click();
  await page
    .getByText(protocol, { exact: true })
    .filter({ visible: true })
    .last()
    .click();
}

async function copyField(page: Page, field: string) {
  const copy = page.getByRole('button', {
    name: `复制第 1 行${field}`,
    exact: true,
  });
  await copy.scrollIntoViewIfNeeded();
  await copy.focus();
  await expect(copy).toBeVisible();
  await expect(copy).toHaveText('');
  await copy.click();
}

async function importBytes(page: Page, buffer: Buffer) {
  await page.getByLabel('导入流量 Excel 文件', { exact: true }).setInputFiles({
    name: 'Motor_访问需求_测试.xlsx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
  });
  const preview = page.getByRole('dialog', {
    name: '确认导入流量需求',
    exact: true,
  });
  await expect(preview).toBeVisible();
  return preview;
}

test('V3.3-TRAFFIC-01 同一行混合 TCP 与 UDP，多值完整查询且四个字段只用图标复制', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const state = window as typeof window & { trafficFieldCopies?: string[] };
    state.trafficFieldCopies = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          state.trafficFieldCopies?.push(text);
        },
      },
    });
  });
  await openQuery(page);
  const source = '10.64.20.30,10.64.20.50';
  const destination = '10.64.30.30\n10.64.30.50';
  const description = '资产查询与时间同步';
  await fillAddresses(page, source, destination);
  await page
    .getByRole('textbox', { name: '第 1 行服务端口', exact: true })
    .fill('443,8443');
  await page
    .getByRole('button', { name: '添加第 1 行服务', exact: true })
    .click();
  await expect(
    page
      .getByRole('group', { name: '第 1 行服务', exact: true })
      .getByText('UDP', {
        exact: true,
      }),
  ).toBeVisible();
  await page
    .getByRole('textbox', { name: '第 1 行第 2 组服务端口', exact: true })
    .fill('53,123');
  await page
    .getByRole('textbox', { name: '第 1 行接口描述', exact: true })
    .fill(description);
  await expect(
    page.getByRole('textbox', { name: '第 2 行源 IP', exact: true }),
  ).toHaveCount(0);
  for (const field of ['源 IP', '目的 IP', '服务端口', '接口描述'])
    await copyField(page, field);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as typeof window & { trafficFieldCopies?: string[] })
            .trafficFieldCopies,
      ),
    )
    .toEqual([source, destination, mixedServices, description]);

  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  const results = page.getByRole('region', {
    name: '批量查询结果',
    exact: true,
  });
  await expect(
    results.getByText('1 条需求 · 16 个访问组合', { exact: true }),
  ).toBeVisible();
  await expect(
    results.getByRole('checkbox', { name: '选择第 1 行需求', exact: true }),
  ).toBeEnabled();
  await expect(results.getByText('UDP/123', { exact: true })).toHaveCount(0);
  await results.getByRole('button', { name: '+ 1 项', exact: true }).click();
  const detail = page.getByRole('dialog', {
    name: '第 1 行 · 查询与设计依据',
    exact: true,
  });
  for (const service of mixedServices.split('\n'))
    await expect(
      detail
        .locator('.fw-traffic-detail-input')
        .getByText(service, { exact: true }),
    ).toBeVisible();
  await detail.getByRole('button', { name: '关闭', exact: true }).click();
  await results
    .getByRole('checkbox', { name: '选择第 1 行需求', exact: true })
    .check();
  await page.getByRole('button', { name: '申请开通', exact: true }).click();
  await expect(page.getByText('核对访问范围', { exact: true })).toBeVisible();
  await expect(page.getByText('1 条申请', { exact: true })).toBeVisible();
  const review = page.getByRole('table', {
    name: '待提交的访问需求',
    exact: true,
  });
  const reviewCopy = review.getByRole('button', {
    name: '复制第 1 行服务',
    exact: true,
  });
  await reviewCopy.scrollIntoViewIfNeeded();
  await reviewCopy.focus();
  await reviewCopy.click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          window as typeof window & { trafficFieldCopies?: string[] }
        ).trafficFieldCopies?.at(-1),
      ),
    )
    .toBe(mixedServices);
});

test('V3.3-TRAFFIC-02 未填写的新增服务组使旧结果失效且阻止查询，补齐后仍是一条需求', async ({
  page,
}) => {
  await openQuery(page);
  await fillAddresses(page);
  await page
    .getByRole('textbox', { name: '第 1 行服务端口', exact: true })
    .fill('443');
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(
    page.getByRole('region', { name: '批量查询结果', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '编辑需求', exact: true }).click();
  await page
    .getByRole('button', { name: '添加第 1 行服务', exact: true })
    .click();
  const secondPorts = page.getByRole('textbox', {
    name: '第 1 行第 2 组服务端口',
    exact: true,
  });
  await expect(secondPorts).toHaveValue('');
  await expect(
    page.getByRole('region', { name: '批量查询结果', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(secondPorts).toHaveAttribute('aria-invalid', 'true');
  await expect(
    page.getByText('1 行输入需要修正', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: '批量查询结果', exact: true }),
  ).toHaveCount(0);
  await secondPorts.fill('53,123');
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(
    page.getByText('1 条需求 · 3 个访问组合', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: '选择第 1 行需求', exact: true }),
  ).toBeEnabled();
});

test('V3.3-TRAFFIC-03 单表四列 Excel 往返保留多行地址、混合协议、同端口异协议与可选接口描述', async ({
  page,
}) => {
  await openQuery(page);
  const rows = [
    [
      '10.64.20.30\n10.64.20.50',
      '10.64.30.30,10.64.30.50',
      mixedServices,
      '资产接口\nDNS 与 HTTPS',
    ],
    ['10.64.20.40', '10.64.30.40', 'TCP/53\nUDP/53', ''],
  ];
  const original = await writeXlsxFile(
    [headers, ...rows].map((row) =>
      row.map((value) => ({ type: String, value })),
    ),
    { sheet: '访问需求' },
  ).toBuffer();
  let preview = await importBytes(page, original);
  const descriptionHeader = preview.getByRole('columnheader', {
    name: '接口描述',
    exact: true,
  });
  await expect(descriptionHeader).toBeVisible();
  await expect(descriptionHeader).toBeInViewport({ ratio: 1 });
  const originalDescription = preview
    .getByRole('table', { name: '待导入需求预览', exact: true })
    .getByText(rows[0][3], { exact: true });
  await expect(originalDescription).toBeVisible();
  await expect(originalDescription).toBeInViewport({ ratio: 1 });
  await expect(
    preview.getByRole('button', { name: '确认导入', exact: true }),
  ).toBeEnabled();
  await preview.getByRole('button', { name: '确认导入', exact: true }).click();
  const verifyInputs = async () => {
    await expect(
      page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
    ).toHaveValue(rows[0][0]);
    await expect(
      page.getByRole('textbox', { name: '第 1 行目的 IP', exact: true }),
    ).toHaveValue(rows[0][1]);
    await expect(
      page.getByRole('textbox', { name: '第 1 行服务端口', exact: true }),
    ).toHaveValue('443, 8443');
    await expect(
      page.getByRole('textbox', {
        name: '第 1 行第 2 组服务端口',
        exact: true,
      }),
    ).toHaveValue('53, 123');
    await expect(
      page.getByRole('textbox', { name: '第 1 行接口描述', exact: true }),
    ).toHaveValue(rows[0][3]);
    await expect(
      page.getByRole('textbox', { name: '第 2 行服务端口', exact: true }),
    ).toHaveValue('53');
    await expect(
      page.getByRole('textbox', {
        name: '第 2 行第 2 组服务端口',
        exact: true,
      }),
    ).toHaveValue('53');
    await expect(
      page.getByRole('textbox', { name: '第 2 行接口描述', exact: true }),
    ).toHaveValue('');
    await expect(
      page.getByRole('textbox', { name: '第 3 行源 IP', exact: true }),
    ).toHaveCount(0);
  };
  await verifyInputs();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 Excel', exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(
    /^Motor_访问需求_\d{14}_UTC8\.xlsx$/u,
  );
  const path = await download.path();
  expect(path).toBeTruthy();
  const exported = await readFile(path as string);
  expect(exported.subarray(0, 2).toString()).toBe('PK');
  const sheets = await readXlsxFile(exported, { trim: false });
  expect(sheets.map((sheet) => sheet.sheet)).toEqual(['访问需求']);
  expect(sheets[0].data).toEqual([
    headers,
    rows[0],
    [rows[1][0], rows[1][1], rows[1][2], null],
  ]);
  preview = await importBytes(page, exported);
  await preview.getByText('替换现有草稿', { exact: true }).click();
  await preview.getByRole('button', { name: '确认导入', exact: true }).click();
  await verifyInputs();
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(
    page.getByText('2 条需求 · 18 个访问组合', { exact: true }),
  ).toBeVisible();
});

test('V3.3-TRAFFIC-04 默认 TCP，IP 与端口组互斥且切回保留输入，390px 只在表格内横向滚动', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openQuery(page);
  const service = page.getByRole('group', { name: '第 1 行服务', exact: true });
  await expect(service.getByTitle('TCP', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('combobox', { name: '第 1 行服务协议', exact: true }),
  ).toHaveCount(1);
  await fillAddresses(page);
  await page
    .getByRole('textbox', { name: '第 1 行服务端口', exact: true })
    .fill('443,8443');
  await chooseProtocol(page, 'IP');
  await expect(
    service.getByText('全部 IP 协议', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: '第 1 行服务端口', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: '添加第 1 行服务', exact: true }),
  ).toHaveCount(0);
  await chooseProtocol(page, 'TCP');
  await expect(
    page.getByRole('textbox', { name: '第 1 行服务端口', exact: true }),
  ).toHaveValue('443,8443');
  await page
    .getByRole('button', { name: '添加第 1 行服务', exact: true })
    .click();
  await page
    .getByRole('textbox', { name: '第 1 行第 2 组服务端口', exact: true })
    .fill('53');
  await page
    .getByRole('combobox', { name: '第 1 行服务协议', exact: true })
    .click();
  const ipOption = page
    .locator('.ant-select-dropdown')
    .filter({ visible: true })
    .getByTitle('IP', { exact: true });
  await expect(ipOption).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await expect(service.getByTitle('TCP', { exact: true })).toBeVisible();
  await expect(service.getByTitle('UDP', { exact: true })).toBeVisible();
  const description = page.getByRole('textbox', {
    name: '第 1 行接口描述',
    exact: true,
  });
  await description.scrollIntoViewIfNeeded();
  await description.fill('窄屏也可选填');
  const geometry = await page
    .locator('.fw-traffic-editor .ant-table-content')
    .evaluate((element) => ({
      content: element.scrollWidth,
      viewport: element.clientWidth,
      offset: element.scrollLeft,
      page: document.documentElement.scrollWidth,
      window: innerWidth,
      pageOffset: scrollX,
    }));
  expect(geometry.content).toBeGreaterThan(geometry.viewport);
  expect(geometry.offset).toBeGreaterThan(0);
  expect(geometry.page).toBeLessThanOrEqual(geometry.window + 1);
  expect(geometry.pageOffset).toBe(0);
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(
    page.getByText('1 条需求 · 3 个访问组合', { exact: true }),
  ).toBeVisible();
});
