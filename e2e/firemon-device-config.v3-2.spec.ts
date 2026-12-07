import {
  type Download,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test';

const beijing = '北京 · 生产边界 HA';
const shenzhen = '深圳 · 分支防火墙';
async function openDevices(page: Page, extra = '') {
  await page.goto(`/#/firemon/devices?preview=1&previewUser=operator${extra}`);
  await expect(
    page.getByRole('button', { name: `查看 ${beijing} 当前配置`, exact: true }),
  ).toBeVisible();
}
const deviceRow = (page: Page, name: string) =>
  page.getByRole('row').filter({
    has: page.getByRole('button', {
      name: `查看 ${name} 当前配置`,
      exact: true,
    }),
  });
function parameter(page: Page, key: string) {
  return new URL(
    new URL(page.url()).hash.slice(1),
    'http://motor.local',
  ).searchParams.get(key);
}
async function chooseByTitle(
  page: Page,
  scope: Locator,
  name: string,
  label: string,
) {
  await scope.getByRole('combobox', { name, exact: true }).click();
  // The option title belongs to the visible choice; virtual ARIA mirrors are not clicked.
  await page
    .getByTitle(label, { exact: true })
    .filter({ visible: true })
    .click();
}
async function openImport(
  page: Page,
  text: string,
  member = 'BJ-EDGE-FW02 · 备用',
) {
  await page.getByRole('button', { name: /离线导入$/u }).click();
  const dialog = page.getByRole('dialog', {
    name: '离线配置导入',
    exact: true,
  });
  await chooseByTitle(page, dialog, '导入目标防火墙', beijing);
  await chooseByTitle(page, dialog, '配置来源成员', member);
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'offline-test.set',
    mimeType: 'text/plain',
    buffer: Buffer.from(text, 'utf8'),
  });
  await dialog.getByRole('button', { name: '解析预览', exact: true }).click();
  return dialog;
}
async function textDownload(download: Download) {
  const stream = await download.createReadStream();
  if (!stream) throw new Error('Expected actual browser download');
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  expect(await download.failure()).toBeNull();
  return Buffer.concat(chunks).toString('utf8');
}

test('CFG01 真实文件导入先预览，HA 单成员来源与脱敏下载明确隔离旧对象台账', async ({
  page,
}) => {
  await openDevices(page);
  const text = [
    'set vsys vsys1 address IMPORTED_NET ip-netmask 10.120.0.0/24',
    'set vsys vsys1 address IMPORTED_NET description "离线导入验收"',
    'set network interface ethernet ethernet1/3 layer3 mtu 1500',
    'set mgt-config users admin phash DO-NOT-EXPOSE-THIS',
  ].join('\n');
  const modal = await openImport(page, text);
  await expect(
    modal.getByText('部分内容已识别，请核对待处理行', { exact: true }),
  ).toBeVisible();
  await expect(
    modal.getByRole('button', { name: /(?:^|\s)保存配置版本$/u }),
  ).toBeDisabled();
  await expect(modal.getByText(/DO-NOT-EXPOSE/u)).toHaveCount(0);
  await modal
    .getByRole('checkbox', {
      name: '保留未支持或脱敏配置，不将其视为已解析',
      exact: true,
    })
    .check();
  await expect(
    modal.getByRole('button', { name: /(?:^|\s)保存配置版本$/u }),
  ).toBeEnabled();
  await modal.getByRole('button', { name: /(?:^|\s)保存配置版本$/u }).click();
  const workspace = page.getByRole('dialog', {
    name: new RegExp(beijing, 'u'),
  });
  await expect(
    workspace.getByText('单成员离线配置 · HA 一致性未知 · 对象台账尚未重建', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    workspace.getByRole('region', { name: '配置原文（脱敏）', exact: true }),
  ).toContainText('IMPORTED_NET');
  await expect(
    workspace.getByRole('button', { name: /查看对象$/u }),
  ).toBeDisabled();
  await expect(
    workspace.getByText('BJ-EDGE-FW02', { exact: true }),
  ).toBeVisible();
  await expect(workspace.getByText(/DO-NOT-EXPOSE/u)).toHaveCount(0);
  const download = page.waitForEvent('download');
  await workspace
    .getByRole('button', { name: '下载当前配置（脱敏）', exact: true })
    .click();
  const output = await textDownload(await download);
  expect(output).toContain('ethernet1/3 layer3 mtu 1500');
  expect(output).toContain('敏感配置已脱敏');
  expect(output).not.toContain('DO-NOT-EXPOSE-THIS');
  await workspace
    .getByRole('tab', { name: 'HA / 成员证据', exact: true })
    .click();
  const standby = workspace
    .getByRole('row')
    .filter({ has: page.getByText('BJ-EDGE-FW02', { exact: true }) });
  await expect(standby).toContainText('离线导入');
  await expect(standby).toContainText('未知');
  await expect(standby).toContainText('文件已导入');
  const primary = workspace
    .getByRole('row')
    .filter({ has: page.getByText('BJ-EDGE-FW01', { exact: true }) });
  await expect(primary).toContainText('预置样例');
});

test('CFG02 错上下文文件不能保存，放弃导入后当前基线与对象入口保持', async ({
  page,
}) => {
  await openDevices(page);
  const modal = await openImport(
    page,
    'set vsys vsys2 address WRONG_SCOPE ip-netmask 10.2.0.0/24',
  );
  await expect(
    modal.getByText('解析未通过，现有基线保持不变', { exact: true }),
  ).toBeVisible();
  await expect(modal.getByText(/配置上下文与当前 vsys1 不一致/u)).toBeVisible();
  await expect(
    modal.getByRole('button', { name: /(?:^|\s)保存配置版本$/u }),
  ).toBeDisabled();
  await modal.getByRole('button', { name: /^取\s*消$/u }).click();
  await page
    .getByRole('dialog', { name: '放弃本次未保存的配置导入？', exact: true })
    .getByRole('button', { name: '放弃导入', exact: true })
    .click();
  await expect(deviceRow(page, beijing)).toContainText('R002');
  await expect(
    deviceRow(page, beijing).getByRole('button', {
      name: beijing,
      exact: true,
    }),
  ).toBeEnabled();
});

test('CFG03 批量采集逐设备独立结果，失败只重试自身且 HA 成员可下钻', async ({
  page,
}) => {
  await openDevices(page);
  await page
    .getByRole('checkbox', { name: `选择 ${beijing}`, exact: true })
    .check();
  await page
    .getByRole('checkbox', { name: `选择 ${shenzhen}`, exact: true })
    .check();
  await page.getByRole('button', { name: /批量采集 \(2\)$/u }).click();
  const confirm = page.getByRole('dialog', {
    name: '采集所选 2 台逻辑防火墙？',
    exact: true,
  });
  await expect(confirm).toContainText(beijing);
  await expect(confirm).toContainText(shenzhen);
  await confirm
    .getByRole('button', { name: '加入采集队列', exact: true })
    .click();
  const tasks = page.getByRole('dialog', { name: '配置采集任务', exact: true });
  const first = tasks
    .getByRole('row')
    .filter({ has: page.getByText(beijing, { exact: true }) });
  const second = tasks
    .getByRole('row')
    .filter({ has: page.getByText(shenzhen, { exact: true }) });
  await expect(first.getByText(/排队中|采集中|解析中/u)).toBeVisible();
  await expect(first.getByText('采集完成', { exact: true })).toBeVisible();
  await expect(second.getByText('失败', { exact: true })).toBeVisible();
  await tasks
    .getByRole('button', {
      name: `展开 ${beijing} 第 1 次成员结果`,
      exact: true,
    })
    .click();
  await expect(tasks.getByText('BJ-EDGE-FW02', { exact: true })).toBeVisible();
  await expect(tasks.getByText('解析完成', { exact: true })).toHaveCount(2);
  await tasks
    .getByRole('button', { name: `重试 ${shenzhen} 采集`, exact: true })
    .click();
  const retry = tasks
    .getByRole('row')
    .filter({ has: page.getByText('1 个成员 · 尝试 2', { exact: true }) });
  await expect(retry.getByText('采集完成', { exact: true })).toBeVisible();
  await expect(first).toHaveCount(1);
  await expect(first.getByText('采集完成', { exact: true })).toBeVisible();
  await retry
    .getByRole('button', { name: `查看 ${shenzhen} 采集版本`, exact: true })
    .click();
  const workspace = page.getByRole('dialog', {
    name: new RegExp(shenzhen, 'u'),
  });
  await expect(
    workspace.getByText('在线采集 · 模拟', { exact: true }),
  ).toBeVisible();
  await expect(
    workspace.getByRole('button', { name: /查看对象$/u }),
  ).toBeDisabled();
});

test('CFG04 采集计划按北京时间保存和暂停，界面展示准确周期', async ({
  page,
}) => {
  await openDevices(page);
  const more = page.getByRole('button', {
    name: `${beijing} 更多操作`,
    exact: true,
  });
  await more.click();
  await page.getByRole('menuitem', { name: /采集计划$/u }).click();
  const modal = page.getByRole('dialog', { name: /自动采集计划/u });
  await modal
    .getByRole('switch', { name: '启用自动采集', exact: true })
    .click();
  const intervalRadio = modal.getByRole('radio', {
    name: '固定间隔',
    exact: true,
  });
  await modal
    .locator('label')
    .filter({
      has: page.getByRole('radio', { name: '固定间隔', exact: true }),
    })
    .click();
  await expect(intervalRadio).toBeChecked();
  await modal
    .getByRole('spinbutton', { name: '采集间隔小时', exact: true })
    .fill('6');
  await expect(
    modal.getByText('Asia/Shanghai · UTC+8', { exact: true }),
  ).toBeVisible();
  await expect(modal.getByText(/下次执行：/u)).toBeVisible();
  await modal.getByRole('button', { name: '保存计划', exact: true }).click();
  await expect(deviceRow(page, beijing)).toContainText('每 6 小时');
  await more.click();
  await page.getByRole('menuitem', { name: /采集计划$/u }).click();
  await modal
    .getByRole('switch', { name: '启用自动采集', exact: true })
    .click();
  await modal.getByRole('button', { name: '保存计划', exact: true }).click();
  await expect(deviceRow(page, beijing)).toContainText('未启用');
});

test('CFG05 版本比较有新增修改删除与左右原文，切换版本后差异重算', async ({
  page,
}) => {
  await openDevices(page, '&configDeviceId=101&configTab=diff');
  const workspace = page.getByRole('dialog', {
    name: new RegExp(beijing, 'u'),
  });
  const summary = workspace.getByRole('region', {
    name: '配置差异摘要',
    exact: true,
  });
  await expect(summary.getByText('新增 1', { exact: true })).toBeVisible();
  await expect(summary.getByText('修改 1', { exact: true })).toBeVisible();
  await expect(summary.getByText('删除 1', { exact: true })).toBeVisible();
  await expect(
    workspace.getByText(
      'set vsys vsys1 address PAY_DB ip-netmask 10.64.30.9/32',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    workspace.getByText(
      'set vsys vsys1 address PAY_DB ip-netmask 10.64.30.10/32',
      { exact: true },
    ),
  ).toBeVisible();
  const baseline = workspace.getByRole('combobox', {
    name: '基线配置版本',
    exact: true,
  });
  await baseline.click();
  await baseline.press('ArrowUp');
  await baseline.press('Enter');
  await expect(summary.getByText('新增 0', { exact: true })).toBeVisible();
  await expect(summary.getByText('修改 0', { exact: true })).toBeVisible();
  await expect(summary.getByText('删除 0', { exact: true })).toBeVisible();
});

test('CFG06 筛选后选择范围清空，不把隐藏设备混入批量任务', async ({ page }) => {
  await openDevices(page);
  await page
    .getByRole('checkbox', { name: `选择 ${beijing}`, exact: true })
    .check();
  const search = page.getByRole('textbox', { name: /^关键词\s*[:：]?$/u });
  await search.fill('深圳');
  await expect(
    page.getByRole('button', { name: /批量采集 \(1\)$/u }),
  ).toBeEnabled();
  await page.getByRole('button', { name: /^查\s*询$/u }).click();
  await expect.poll(() => parameter(page, 'keyword')).toBe('深圳');
  await expect(page.getByRole('button', { name: /批量采集$/u })).toBeDisabled();
  await expect(deviceRow(page, beijing)).toHaveCount(0);
  await page
    .getByRole('checkbox', { name: `选择 ${shenzhen}`, exact: true })
    .check();
  await page.getByRole('button', { name: /批量采集 \(1\)$/u }).click();
  const confirm = page.getByRole('dialog', {
    name: '采集所选 1 台逻辑防火墙？',
    exact: true,
  });
  await expect(confirm).toContainText(shenzhen);
  await expect(confirm).not.toContainText(beijing);
});

test('CFG07 无效设备与错版本深链不回落，合法对象跳转保留筛选与返回路径', async ({
  page,
}) => {
  await openDevices(
    page,
    '&configDeviceId=101&configRevisionId=wrong-revision&configTab=diff',
  );
  let workspace = page.getByRole('dialog', { name: new RegExp(beijing, 'u') });
  await expect(
    workspace.getByText('请求的版本不属于当前设备，请明确选择有效版本', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    workspace.getByRole('region', { name: '配置差异摘要', exact: true }),
  ).toHaveCount(0);
  await expect(
    workspace.getByRole('button', { name: /查看对象$/u }),
  ).toBeDisabled();
  await openDevices(page, '&configDeviceId=999');
  workspace = page.getByRole('dialog', { name: /设备配置工作区/u });
  await expect(
    workspace.getByText('防火墙实例无效', { exact: true }),
  ).toBeVisible();
  await openDevices(page, '&keyword=生产边界');
  await page.getByRole('button', { name: beijing, exact: true }).click();
  await expect.poll(() => parameter(page, 'instanceId')).toBe('101');
  await expect.poll(() => parameter(page, 'snapshotId')).toBe('7001');
  await page.getByRole('button', { name: /返回设备清单$/u }).click();
  await expect.poll(() => parameter(page, 'keyword')).toBe('生产边界');
});

test('CFG08 窄屏配置原文可内部滚动，复制下载图标可达且不撑宽整页', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDevices(page, '&configDeviceId=101&configTab=current');
  const workspace = page.getByRole('dialog', {
    name: new RegExp(beijing, 'u'),
  });
  const download = workspace.getByRole('button', {
    name: '下载当前配置（脱敏）',
    exact: true,
  });
  await expect(download).toBeVisible();
  await expect(download).toHaveText('');
  await expect(
    workspace.getByRole('region', { name: '配置原文（脱敏）', exact: true }),
  ).toBeVisible();
  const pending = page.waitForEvent('download');
  await download.click();
  expect(await textDownload(await pending)).toContain('PAY-APP-TO-DB');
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
