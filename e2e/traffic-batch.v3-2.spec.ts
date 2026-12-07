import { readFile } from 'node:fs/promises';
import { type Download, expect, type Page, test } from '@playwright/test';
import readXlsxFile from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';
import type { TrafficDesignDraft } from '../src/services/motor/firemon/traffic-design-handoff';

const route = (page: Page) =>
  new URL(new URL(page.url()).hash.slice(1), 'http://motor.local');
const fixtures = [
  { source: '10.64.20.10', destination: '10.64.30.10', ports: '443' },
  { source: '10.64.20.30', destination: '10.64.30.30', ports: '8443' },
  { source: '10.64.20.10', destination: '10.64.30.10', ports: '443,8443' },
  {
    source: '10.64.20.10',
    destination: '10.64.30.10',
    ports: '',
    protocol: 'ip',
  },
] as const;

async function openBatch(page: Page, instanceId = 101, snapshotId = 7001) {
  await page.goto(
    `/#/firemon/policies?preview=1&tab=query&instanceId=${instanceId}&snapshotId=${snapshotId}`,
  );
  await expect(
    page.getByRole('button', { name: '查询策略', exact: true }),
  ).toBeVisible();
}

async function fillRow(
  page: Page,
  row: number,
  values: {
    source: string;
    destination: string;
    ports: string;
    protocol?: string;
  },
) {
  await page
    .getByRole('textbox', { name: `第 ${row} 行源 IP`, exact: true })
    .fill(values.source);
  await page
    .getByRole('textbox', { name: `第 ${row} 行目的 IP`, exact: true })
    .fill(values.destination);
  if (values.protocol === 'ip') {
    await page
      .getByRole('combobox', { name: `第 ${row} 行服务协议`, exact: true })
      .click();
    await page
      .getByText('IP', { exact: true })
      .filter({ visible: true })
      .click();
  } else {
    await page
      .getByRole('textbox', { name: `第 ${row} 行服务端口`, exact: true })
      .fill(values.ports);
  }
}

async function analyzeFour(page: Page) {
  await openBatch(page);
  for (let index = 0; index < fixtures.length; index += 1) {
    if (index)
      await page.getByRole('button', { name: '增加一行', exact: true }).click();
    await fillRow(page, index + 1, fixtures[index]);
  }
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(
    page.getByRole('region', { name: '批量查询结果', exact: true }),
  ).toBeVisible();
}

async function acceptModification(page: Page) {
  await page
    .getByRole('button', { name: '查看第 3 行差异', exact: true })
    .click();
  const drawer = page.getByRole('dialog', {
    name: '第 3 行 · 查询与设计依据',
    exact: true,
  });
  await expect(drawer).toBeVisible();
  await drawer.getByRole('checkbox', { name: /^接受修改 / }).check();
  await drawer.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(drawer).not.toBeVisible();
}

async function enterDesign(page: Page) {
  await analyzeFour(page);
  await page
    .getByRole('checkbox', { name: '选择第 2 行需求', exact: true })
    .check();
  await acceptModification(page);
  await page.getByRole('button', { name: '申请开通', exact: true }).click();
  await expect
    .poll(() => route(page).pathname)
    .toBe('/firemon/policies/design');
  await expect(page.getByText('核对访问范围', { exact: true })).toBeVisible();
  await expect(page.getByText('2 条申请', { exact: true })).toBeVisible();
  const id = route(page).searchParams.get('batchDraft');
  expect(id).toBeTruthy();
  return id as string;
}

async function savedDraft(page: Page, id: string): Promise<TrafficDesignDraft> {
  return page.evaluate((draftId) => {
    const raw = sessionStorage.getItem(
      `motor:firemon:traffic-design:v3.2:1:${draftId}`,
    );
    if (!raw) throw new Error('Account-bound draft missing');
    return JSON.parse(raw);
  }, id);
}

async function workbook(rows: string[][]) {
  return writeXlsxFile(
    [['源IP', '目的IP', '服务端口', '备注'], ...rows].map((row) =>
      row.map((value) => ({ type: String, value })),
    ),
    { sheet: '访问需求' },
  ).toBuffer();
}

async function upload(page: Page, rows: string[][], name = 'traffic.xlsx') {
  await page.getByLabel('导入流量 Excel 文件', { exact: true }).setInputFiles({
    name,
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await workbook(rows),
  });
  const preview = page.getByRole('dialog', {
    name: '确认导入流量需求',
    exact: true,
  });
  await expect(preview).toBeVisible();
  return preview;
}

async function downloadedSheets(download: Download) {
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/u);
  const path = await download.path();
  expect(path).toBeTruthy();
  const bytes = await readFile(path as string);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  return readXlsxFile(bytes);
}

test('V3.2-TRAFFIC-01 四态可解释，修改须接受，已有覆盖与待核实不可勾选', async ({
  page,
}) => {
  await analyzeFour(page);
  for (const label of ['已有策略', '建议新增', '建议修改', '待核实'])
    await expect(
      page.getByRole('button', { name: `${label} 1 条`, exact: true }),
    ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: '选择第 1 行需求', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('checkbox', { name: '选择第 2 行需求', exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole('checkbox', { name: '选择第 3 行需求', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('checkbox', { name: '选择第 4 行需求', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: '申请开通', exact: true }),
  ).toBeDisabled();
  await page
    .getByRole('button', { name: '查看第 3 行差异', exact: true })
    .click();
  const drawer = page.getByRole('dialog', {
    name: '第 3 行 · 查询与设计依据',
    exact: true,
  });
  await expect(page.getByRole('dialog')).toHaveCount(1);
  const diff = drawer.getByRole('table', { name: /变更差异$/ });
  for (const name of ['保留', '新增', '移除'])
    await expect(
      diff.getByRole('columnheader', { name, exact: true }),
    ).toBeVisible();
  await expect(diff.getByText('TCP/443', { exact: true })).toBeVisible();
  await expect(diff.getByText('TCP/8443', { exact: true })).toBeVisible();
  await drawer.getByRole('tab', { name: /^规则证据/ }).click();
  await expect(drawer.getByText('设计评审样例', { exact: true })).toBeVisible();
  await expect(
    drawer.getByText('配置匹配不等于端到端可达', { exact: true }),
  ).toBeVisible();
  await drawer.getByRole('tab', { name: /^变更差异/ }).click();
  await drawer.getByRole('checkbox', { name: /^接受修改 / }).check();
  await drawer.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(
    page.getByRole('checkbox', { name: '选择第 3 行需求', exact: true }),
  ).toBeChecked();
  await page
    .getByRole('button', { name: '已有策略 1 条', exact: true })
    .click();
  await expect(
    page.getByRole('checkbox', { name: '选择第 1 行需求', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: '选择第 2 行需求', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText('已选 1 条需求', { exact: true })).toBeVisible();
});

test('V3.2-TRAFFIC-02 输入修改立即使结果与接受失效，非法地址不扩为 ANY', async ({
  page,
}) => {
  await analyzeFour(page);
  await acceptModification(page);
  await page.getByRole('button', { name: '编辑需求', exact: true }).click();
  await page
    .getByRole('textbox', { name: '第 2 行服务端口', exact: true })
    .fill('8444');
  await expect(
    page.getByRole('region', { name: '批量查询结果', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText('输入已变更，请重新查询', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(
    page.getByRole('checkbox', { name: '选择第 3 行需求', exact: true }),
  ).toBeDisabled();
  await expect(page.getByText('已选 0 条需求', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '编辑需求', exact: true }).click();
  await page
    .getByRole('textbox', { name: '第 1 行源 IP', exact: true })
    .fill('ANY');
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveAttribute('aria-invalid', 'true');
  await expect(
    page.getByText('不接受 ANY、ALL 或 *，请明确输入地址范围。', {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: '批量查询结果', exact: true }),
  ).toHaveCount(0);
});

test('V3.2-TRAFFIC-03 Excel 预览取消不改草稿，追加与替换在确认后生效', async ({
  page,
}) => {
  await openBatch(page);
  await fillRow(page, 1, fixtures[1]);
  const imported = [
    ['10.64.20.10', '10.64.30.10', 'TCP/443', '完整输入'],
    ['10.64.20.40', '10.64.30.40', 'UDP/53', '第二条'],
  ];
  let preview = await upload(page, imported);
  await expect(
    preview.getByText('确认后共 3 行，现有内容保持不变。', { exact: true }),
  ).toBeVisible();
  await preview
    .getByRole('button', { name: '保留现有草稿', exact: true })
    .click();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue(fixtures[1].source);
  await expect(
    page.getByRole('textbox', { name: '第 2 行源 IP', exact: true }),
  ).toHaveCount(0);
  preview = await upload(page, imported);
  await preview.getByRole('button', { name: '确认导入', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue(fixtures[1].source);
  await expect(
    page.getByRole('textbox', { name: '第 3 行源 IP', exact: true }),
  ).toHaveValue('10.64.20.40');
  preview = await upload(page, [imported[0]]);
  await preview.getByText('替换现有草稿', { exact: true }).click();
  await expect(
    preview.getByText('确认后以文件中的 1 行替换现有 3 行。', { exact: true }),
  ).toBeVisible();
  await preview.getByRole('button', { name: '确认导入', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue('10.64.20.10');
  await expect(
    page.getByRole('textbox', { name: '第 2 行源 IP', exact: true }),
  ).toHaveCount(0);
});

test('V3.2-TRAFFIC-04 Excel 错误显示真实行号，整批禁确认且保留原查询', async ({
  page,
}) => {
  await openBatch(page);
  await fillRow(page, 1, fixtures[1]);
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  const preview = await upload(page, [
    ['10.64.20.10', '10.64.30.10', '443', '正确行'],
    ['999.1.1.1', '10.64.30.10', '443', '错误行'],
  ]);
  const errors = preview.getByRole('table', {
    name: '导入错误明细',
    exact: true,
  });
  const error = errors.getByRole('row').filter({ hasText: '999.1.1.1' });
  await expect(
    error.getByRole('cell', { name: '3', exact: true }),
  ).toBeVisible();
  await expect(
    error.getByRole('cell', { name: '源IP', exact: true }),
  ).toBeVisible();
  await expect(
    preview.getByRole('button', { name: '确认导入', exact: true }),
  ).toBeDisabled();
  await preview
    .getByRole('button', { name: '保留现有草稿', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: '建议新增 1 条', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '编辑需求', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue(fixtures[1].source);
});

test('V3.2-TRAFFIC-05 真实 XLSX 单表四列完整导出，不受查询结论筛选影响', async ({
  page,
}) => {
  await openBatch(page);
  let pending = page.waitForEvent('download');
  await page
    .getByRole('button', { name: '下载 Excel 模板', exact: true })
    .click();
  const template = await downloadedSheets(await pending);
  expect(template.map((sheet) => sheet.sheet)).toEqual(['访问需求']);
  expect(template[0].data[0]).toEqual([
    '源IP',
    '目的IP',
    '服务端口',
    '接口描述',
  ]);
  expect(template[0].data).toHaveLength(3);
  expect(template[0].data[2][2]).toBe('TCP/443\nTCP/8443\nUDP/53\nUDP/123');
  const source = '10.64.20.30\n10.64.20.32\n10.64.20.34\n10.64.20.36';
  const services = 'TCP/443\nTCP/8000-8002\nUDP/53';
  const description = '运维接口：配置查询与 DNS';
  await fillRow(page, 1, {
    source,
    destination: '10.64.30.30',
    ports: '443,8000-8002',
  });
  await page
    .getByRole('button', { name: '添加第 1 行服务', exact: true })
    .click();
  await page
    .getByRole('textbox', { name: '第 1 行第 2 组服务端口', exact: true })
    .fill('53');
  await page
    .getByRole('textbox', { name: '第 1 行接口描述', exact: true })
    .fill(description);
  await page.getByRole('button', { name: '增加一行', exact: true }).click();
  await fillRow(page, 2, fixtures[0]);
  pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 Excel', exact: true }).click();
  const draft = await downloadedSheets(await pending);
  expect(draft.map((sheet) => sheet.sheet)).toEqual(['访问需求']);
  expect(draft[0].data[0]).toEqual(['源IP', '目的IP', '服务端口', '接口描述']);
  expect(draft[0].data).toHaveLength(3);
  expect(draft[0].data[1]).toEqual([
    source,
    '10.64.30.30',
    services,
    description,
  ]);
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await page
    .getByRole('button', { name: '已有策略 1 条', exact: true })
    .click();
  await expect(
    page.getByRole('checkbox', { name: '选择第 1 行需求', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('checkbox', { name: '选择第 2 行需求', exact: true }),
  ).toBeVisible();
  pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 Excel', exact: true }).click();
  const results = await downloadedSheets(await pending);
  expect(results.map((sheet) => sheet.sheet)).toEqual(['访问需求']);
  expect(results[0].data).toEqual(draft[0].data);
});

test('V3.2-TRAFFIC-06 清空和离开有明确保护，继续保留，放弃后返回空草稿', async ({
  page,
}) => {
  await openBatch(page);
  await fillRow(page, 1, fixtures[1]);
  await page.getByRole('button', { name: '清空全部需求', exact: true }).click();
  const clear = page.getByRole('dialog', {
    name: '清空全部流量需求？',
    exact: true,
  });
  await expect(clear).toBeVisible();
  await clear.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue(fixtures[1].source);
  await page.getByRole('tab', { name: '策略清单', exact: true }).click();
  const leave = page.getByRole('dialog', {
    name: '离开未保存的批量需求？',
    exact: true,
  });
  await expect(leave).toBeVisible();
  await leave.getByRole('button', { name: '继续编辑', exact: true }).click();
  expect(route(page).searchParams.get('tab')).toBe('query');
  await page.getByRole('tab', { name: '策略清单', exact: true }).click();
  await leave.getByRole('button', { name: '放弃并离开', exact: true }).click();
  await expect.poll(() => route(page).searchParams.get('tab')).toBe('rules');
  await page.getByRole('tab', { name: '策略查询', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue('');
  await fillRow(page, 1, fixtures[1]);
  await page.getByRole('button', { name: '清空全部需求', exact: true }).click();
  await clear.getByRole('button', { name: '确认清空', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue('');
});

test('V3.2-TRAFFIC-07 切设备先保护草稿，有效其他设备仅待核实，无效快照不回落', async ({
  page,
}) => {
  await openBatch(page);
  await fillRow(page, 1, fixtures[1]);
  await page
    .getByRole('combobox', { name: '选择防火墙实例', exact: true })
    .click();
  await page
    .getByText('上海 · 核心出口 HA', { exact: true })
    .filter({ visible: true })
    .click();
  const leave = page.getByRole('dialog', {
    name: '离开未保存的批量需求？',
    exact: true,
  });
  await leave.getByRole('button', { name: '继续编辑', exact: true }).click();
  expect(route(page).searchParams.get('instanceId')).toBe('101');
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue(fixtures[1].source);
  await page
    .getByRole('combobox', { name: '选择防火墙实例', exact: true })
    .click();
  await page
    .getByText('上海 · 核心出口 HA', { exact: true })
    .filter({ visible: true })
    .click();
  await leave.getByRole('button', { name: '放弃并离开', exact: true }).click();
  await expect
    .poll(() => route(page).searchParams.get('instanceId'))
    .toBe('102');
  await fillRow(page, 1, fixtures[1]);
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(
    page.getByRole('button', { name: '待核实 1 条', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: '选择第 1 行需求', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: '申请开通', exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: '编辑需求', exact: true }).click();
  await page.getByRole('button', { name: '清空全部需求', exact: true }).click();
  await page
    .getByRole('dialog', { name: '清空全部流量需求？', exact: true })
    .getByRole('button', { name: '确认清空', exact: true })
    .click();
  await page.goto(
    '/#/firemon/policies?preview=1&tab=query&instanceId=101&snapshotId=7002',
  );
  await expect(
    page.getByText('快照与实例不匹配，请重新选择上下文', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveCount(0);
});

test('V3.2-TRAFFIC-08 完整四行意图交接但只选两行，从设计返回重算且不沿用接受', async ({
  page,
}) => {
  const id = await enterDesign(page);
  const draft = await savedDraft(page, id);
  expect(draft.selection.sourceDraft).toHaveLength(4);
  expect(draft.selection.sourceDraft[2].ports).toBe('443,8443');
  expect(draft.selection.selectedRowIds).toHaveLength(2);
  expect(
    draft.selection.selectedCandidates.map((item) => item.kind).sort(),
  ).toEqual(['add', 'modify']);
  expect(draft.selection.acceptedModificationIds).toHaveLength(1);
  expect(draft.selection.scope).toEqual({
    instanceId: 101,
    snapshotId: 7001,
    context: 'vsys1',
  });
  await expect(
    page.getByRole('dialog', { name: '离开未保存的批量需求？', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: '返回调整', exact: true }).click();
  await expect
    .poll(() => route(page).searchParams.get('restoreDraft'))
    .toBe(id);
  await expect(
    page.getByText('已恢复设计输入并重新查询', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '编辑需求', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: '第 3 行服务端口', exact: true }),
  ).toHaveValue('443, 8443');
  await expect(
    page.getByRole('button', { name: '待核实 1 条', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: '选择第 3 行需求', exact: true }),
  ).toBeDisabled();
  await expect(page.getByText('已选 0 条需求', { exact: true })).toBeVisible();
});

test('V3.2-TRAFFIC-09 取消已接受修改的选择后，仅交接选中新增且不夹带接受记录', async ({
  page,
}) => {
  await analyzeFour(page);
  await acceptModification(page);
  await page
    .getByRole('checkbox', { name: '选择第 3 行需求', exact: true })
    .uncheck();
  await page
    .getByRole('checkbox', { name: '选择第 2 行需求', exact: true })
    .check();
  await page.getByRole('button', { name: '申请开通', exact: true }).click();
  await expect
    .poll(() => route(page).pathname)
    .toBe('/firemon/policies/design');
  await expect(page.getByText('核对访问范围', { exact: true })).toBeVisible();
  await expect(page.getByText('1 条申请', { exact: true })).toBeVisible();
  const id = route(page).searchParams.get('batchDraft');
  expect(id).toBeTruthy();
  const draft = await savedDraft(page, id as string);
  expect(draft.selection.sourceDraft).toHaveLength(4);
  expect(draft.selection.selectedCandidates.map((item) => item.kind)).toEqual([
    'add',
  ]);
  expect(draft.selection.acceptedModificationIds).toEqual([]);
});

test('V3.2-TRAFFIC-10 行复制为单图标且载荷完整，删除可撤销，窄屏只局部滚动', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const state = window as typeof window & { trafficCopies?: string[] };
    state.trafficCopies = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          state.trafficCopies?.push(text);
        },
      },
    });
  });
  await openBatch(page);
  await fillRow(page, 1, fixtures[1]);
  const copy = page.getByRole('button', {
    name: '复制第 1 行到剪贴板',
    exact: true,
  });
  await copy.scrollIntoViewIfNeeded();
  await copy.focus();
  await expect(copy).toBeVisible();
  await expect(copy).toHaveText('');
  await copy.click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as typeof window & { trafficCopies?: string[] })
            .trafficCopies,
      ),
    )
    .toEqual(['10.64.20.30\t10.64.30.30\tTCP/8443\t']);
  await page.getByRole('button', { name: '增加一行', exact: true }).click();
  await page.getByRole('button', { name: '删除第 1 行', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue('');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: '第 1 行源 IP', exact: true }),
  ).toHaveValue(fixtures[1].source);
  const width = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    viewport: innerWidth,
  }));
  expect(width.page).toBeLessThanOrEqual(width.viewport + 1);
});
