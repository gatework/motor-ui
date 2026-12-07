import { type Download, expect, type Page, test } from '@playwright/test';

const exportButton = (page: Page) =>
  page.getByRole('button', { name: '导出 CSV', exact: true });

async function openCatalog(page: Page, kind = 'address', identity = 'admin') {
  await page.goto(
    `/#/firemon/objects?instanceId=101&snapshotId=7001&kind=${kind}&preview=1&previewUser=${identity}`,
  );
  await expect(exportButton(page)).toBeVisible();
}

function parameter(page: Page, key: string) {
  return new URL(
    new URL(page.url()).hash.slice(1),
    'http://motor.local',
  ).searchParams.get(key);
}

function catalogTab(page: Page, label: string) {
  return page
    .getByRole('tablist')
    .getByRole('tab', { name: new RegExp(`${label}\\s*\\d+$`, 'u') });
}

/** Independent CSV reader: assertions inspect the actual browser download. */
function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/u, '');
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (char === '"') {
      if (quoted && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = !quoted;
    } else if (!quoted && char === ',') {
      row.push(cell);
      cell = '';
    } else if (!quoted && (char === '\r' || char === '\n')) {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (row.length || cell) rows.push([...row, cell]);
  if (quoted) throw new Error('Downloaded CSV has an unclosed quoted field');
  const [headers, ...records] = rows;
  return {
    headers,
    records: records.map((values) =>
      Object.fromEntries(
        headers.map((header, index) => [header, values[index]]),
      ),
    ),
  };
}

async function readDownload(download: Download) {
  const stream = await download.createReadStream();
  if (!stream) throw new Error('Browser download stream unavailable');
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const bytes = Buffer.concat(chunks);
  expect([...bytes.subarray(0, 3)]).toEqual([239, 187, 191]);
  expect(await download.failure()).toBeNull();
  return {
    ...parseCsv(bytes.toString('utf8')),
    filename: download.suggestedFilename(),
  };
}

async function downloadCsv(page: Page) {
  const pending = page.waitForEvent('download');
  await exportButton(page).click();
  return readDownload(await pending);
}

async function expectExportCount(page: Page, count: number) {
  // fill/press change focus without moving the pointer. Re-enter explicitly
  // after focus/disabled transitions so this assertion exercises a fresh hover.
  await page.getByRole('tablist').hover();
  await exportButton(page).hover();
  await expect(
    page.getByRole('tooltip', {
      name: `导出当前筛选结果（${count}条）`,
      exact: true,
    }),
  ).toBeVisible();
}

test('CSV01 十类对象通过同一个图标导出专属台账，复杂字段没有三条截断', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await openCatalog(page);
  const kinds = [
    { label: '地址', count: 35, header: '地址定义（完整）' },
    { label: '地址组', count: 9, header: '直接成员（完整）' },
    { label: '服务', count: 18, header: '协议 / 端口定义（完整）' },
    { label: '服务组', count: 2, header: '直接成员（完整）' },
    { label: '安全区域', count: 7, header: '接口关联网段（完整）' },
    { label: '接口', count: 7, header: '接口地址（完整）' },
    { label: '路由', count: 4, header: '目的前缀' },
    { label: '策略', count: 10, header: '服务 / 端口（完整）' },
    { label: '静态 NAT', count: 1, header: '转换后目的地址（完整）' },
    { label: '动态 NAT', count: 2, header: '转换后源地址（完整）' },
  ];
  for (const kind of kinds) {
    await test.step(kind.label, async () => {
      const tab = catalogTab(page, kind.label);
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expectExportCount(page, kind.count);
      const csv = await downloadCsv(page);
      expect(csv.records).toHaveLength(kind.count);
      expect(csv.headers.slice(0, 2)).toEqual(['对象名称', '配置位置']);
      expect(csv.headers).toContain(kind.header);
      expect(csv.headers).not.toContain('对象 ID');
      expect(csv.headers).not.toContain('配置证据说明');
      expect(
        csv.records.every(
          (record) =>
            record['快照 ID'] === '7001' &&
            record.防火墙 === '北京 · 生产边界 HA',
        ),
      ).toBe(true);
      expect(csv.filename).toMatch(
        /^Motor_北京-生产边界-HA_.+_I101_S7001_\d{14}-UTC8\.csv$/u,
      );
      if (kind.label === '服务组') {
        expect(
          csv.records
            .find((record) => record.对象名称 === 'OPS_SERVICE_SET')
            ?.['直接成员（完整）'].split('\n'),
        ).toHaveLength(7);
      } else if (kind.label === '接口') {
        expect(
          csv.records.find((record) => record.对象名称 === 'ae1.20')?.[
            '接口地址（完整）'
          ],
        ).toContain('10.80.23.1/24');
      } else if (kind.label === '策略') {
        const ops = csv.records.find(
          (record) => record.对象名称 === 'OPS-TO-PROD-SERVICES',
        );
        expect(ops?.['源地址（完整）'].split('\n')).toHaveLength(8);
        expect(ops?.['服务 / 端口（完整）']).toContain('TCP/8000-8010');
      } else if (kind.label === '静态 NAT') {
        expect(csv.records[0]['匹配目的地址（完整）']).toBe('203.0.113.20/32');
        expect(csv.records[0]['转换后目的地址（完整）']).toBe('10.64.40.10/32');
      } else if (kind.label === '动态 NAT') {
        expect(csv.records[0]['转换后服务（完整）']).toContain(
          '动态分配源端口（PAT）',
        );
        expect(csv.records[1]['原生 NAT 类型']).toContain('interface-address');
      }
    });
  }
});

test('CSV02 跨分页导出全部匹配，未查询的新关键词不改变导出范围', async ({
  page,
}) => {
  await openCatalog(page);
  const catalog = page.getByRole('region', { name: '对象清单', exact: true });
  await expect(
    catalog.getByRole('button', { name: 'PAY_APP_NET', exact: true }),
  ).toBeVisible();
  await catalog.getByTitle('2', { exact: true }).click();
  await expect(
    catalog.getByRole('button', { name: 'PAY_APP_NET', exact: true }),
  ).toHaveCount(0);
  const input = catalog.getByRole('textbox', { name: /^搜索\s*[:：]?$/u });
  await input.fill('OPS_NODE_');
  await expectExportCount(page, 35);
  const full = await downloadCsv(page);
  expect(full.records).toHaveLength(35);
  expect(full.records.some((record) => record.对象名称 === 'PAY_APP_NET')).toBe(
    true,
  );
  await catalog.getByRole('button', { name: /^查\s*询$/u }).click();
  await expect.poll(() => parameter(page, 'keyword')).toBe('OPS_NODE_');
  await expect(
    catalog.getByRole('button', { name: /^OPS_NODE_\d+$/u }),
  ).toHaveCount(8);
  await expectExportCount(page, 8);
  const filtered = await downloadCsv(page);
  expect(filtered.records).toHaveLength(8);
  expect(
    filtered.records.every((record) => record.对象名称.startsWith('OPS_NODE_')),
  ).toBe(true);
  await input.fill('');
  await expectExportCount(page, 8);
  await expect.poll(() => parameter(page, 'keyword')).toBe('OPS_NODE_');
});

test('CSV03 网络查询只在提交后生效，零结果禁用，切类型清除旧筛选', async ({
  page,
}) => {
  await page.goto(
    '/#/firemon/objects?instanceId=101&snapshotId=7001&kind=address&keyword=MONITOR_NET&scope=shared&preview=1',
  );
  await expect(exportButton(page)).toBeVisible();
  await expectExportCount(page, 1);
  await catalogTab(page, '接口').click();
  await expect.poll(() => parameter(page, 'keyword')).toBeNull();
  await expect.poll(() => parameter(page, 'scope')).toBeNull();
  const input = page.getByRole('searchbox', {
    name: '搜索接口清单',
    exact: true,
  });
  await expect(input).toHaveValue('');
  await input.fill('no-such-interface-96271');
  await expectExportCount(page, 7);
  expect((await downloadCsv(page)).records).toHaveLength(7);
  await input.press('Enter');
  await expect(exportButton(page)).toBeDisabled();
  await expect(
    page.getByText('没有符合条件的对象，请调整关键词', { exact: true }),
  ).toBeVisible();
  await input.fill('');
  await expect(exportButton(page)).toBeDisabled();
  await input.press('Enter');
  await expect(exportButton(page)).toBeEnabled();
  await input.fill('ae1.20');
  await input.press('Enter');
  await expectExportCount(page, 1);
  const filtered = await downloadCsv(page);
  expect(filtered.records.map((record) => record.对象名称)).toEqual(['ae1.20']);
  expect(filtered.records[0]['接口地址（完整）'].split('\n')).toHaveLength(5);
});

test('CSV04 无效实例、错配快照与待采集范围不显示可导出数据', async ({
  page,
}) => {
  const scopes = [
    'instanceId=invalid&snapshotId=7001',
    'instanceId=101&snapshotId=7002',
    'instanceId=104',
    'instanceId=102&snapshotId=7002',
  ];
  for (const scope of scopes) {
    await page.goto(`/#/firemon/objects?${scope}&preview=1`);
    await expect(
      page.getByRole('combobox', { name: '选择防火墙实例', exact: true }),
    ).toBeVisible();
    await expect(exportButton(page)).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'PAY_APP_NET', exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: '打开完整示例', exact: true }),
    ).toBeVisible();
    expect(new URL(page.url()).hash).toContain(scope);
  }
});

test('CSV05 运维读权限即可导出，同一按钮双击只发起一次下载并给出反馈', async ({
  page,
}) => {
  await openCatalog(page, 'address', 'operator');
  const downloads: Download[] = [];
  page.on('download', (download) => downloads.push(download));
  const pending = page.waitForEvent('download');
  await exportButton(page).click({ clickCount: 2 });
  const csv = await readDownload(await pending);
  await expect(
    page.getByText('已发起下载，请查看浏览器下载列表', { exact: true }),
  ).toBeVisible();
  expect(downloads).toHaveLength(1);
  expect(csv.records).toHaveLength(35);
});

test('CSV06 窄屏保留图标与搜索，表格内滚动且导出仍包含完整接口定义', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCatalog(page, 'interface');
  await exportButton(page).scrollIntoViewIfNeeded();
  await expect(
    page.getByRole('searchbox', { name: '搜索接口清单', exact: true }),
  ).toBeVisible();
  await expect(exportButton(page)).toHaveText('');
  const csv = await downloadCsv(page);
  expect(csv.records).toHaveLength(7);
  expect(
    csv.records
      .find((record) => record.对象名称 === 'ae1.20')
      ?.['接口地址（完整）'].split('\n'),
  ).toHaveLength(5);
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
