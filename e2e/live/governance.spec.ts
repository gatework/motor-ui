import { randomUUID } from 'node:crypto';
import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from '@playwright/test';

const origin = process.env.MOTOR_E2E_URL;
const token = process.env.MOTOR_E2E_TOKEN;
test.skip(!origin || !token, '需要隔离 Motor 的页面地址和操作员令牌');
const suffix = randomUUID().slice(0, 8);
const native = `allow-review-${suffix}`;
const unused = `unused-${suffix}`;
const config = `${[
  'set deviceconfig system hostname offline-review',
  'set network interface ethernet ethernet1/1 layer3 ip 192.0.2.1/24',
  'set network interface ethernet ethernet1/2 layer3 ip 198.51.100.1/24',
  'set network virtual-router default interface [ ethernet1/1 ethernet1/2 ]',
  'set zone inside network layer3 ethernet1/1',
  'set zone outside network layer3 ethernet1/2',
  'set address client ip-netmask 192.0.2.0/24',
  'set address target ip-netmask 198.51.100.20/32',
  `set address ${unused} ip-netmask 203.0.113.20/32`,
  'set service maintenance protocol tcp port 20-24',
  ...[
    'from inside',
    'to outside',
    'source client',
    'destination target',
    'service maintenance',
    'application any',
    'action allow',
  ].map((line) => `set rulebase security rules ${native} ${line}`),
].join('\n')}\n`;

let api: APIRequestContext,
  instanceId = 0,
  snapshotId = 0,
  domainId = 0;
let checkName = '';
const path = (name: string) =>
  `${origin}/firemon/${name}?instanceId=${instanceId}&snapshotId=${snapshotId}`;
async function call<T>(
  endpoint: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const response = await api.fetch(`/api/v1/netops/firemon${endpoint}`, {
    method,
    data: body,
  });
  const value = await response.json();
  expect(response.ok(), `${endpoint} ${value.msg ?? ''}`).toBeTruthy();
  expect(value.code).toBe(200);
  return value.data as T;
}
const tab = (page: Page, label: string) =>
  page.getByRole('tab', { name: new RegExp(label) });
const row = (page: Page, name: string) =>
  page.getByRole('row').filter({ hasText: name });
test.describe('真实快照治理与区域范围', () => {
  test.describe.configure({ mode: 'serial', timeout: 90000 });
  test.beforeAll(async ({ playwright }) => {
    api = await playwright.request.newContext({
      baseURL: origin,
      extraHTTPHeaders: { Authorization: `Bearer ${token}` },
    });
    domainId = (
      await call<{ id: number }>('/domains', 'POST', {
        name: `governance-${suffix}`,
      })
    ).id;
    instanceId = (
      await call<{ id: number }>('/instances', 'POST', {
        domainId,
        name: `review-${suffix}`,
        vendor: 'paloalto',
      })
    ).id;
    const imp = await call<{ id: number }>(
      `/instances/${instanceId}/imports`,
      'POST',
      {
        requestKey: randomUUID(),
        complete: true,
        text: config,
        filename: 'review.set',
      },
    );
    await expect
      .poll(
        async () => {
          const saved = await call<{
            snapshotId: number | null;
            status: string;
          }>(`/imports/${imp.id}`);
          snapshotId = saved.snapshotId ?? 0;
          return saved.status;
        },
        { timeout: 45000 },
      )
      .toBe('succeeded');
    const view = await call<{
      settings: {
        controls: { id: string; name: string; portIds?: string[] }[];
        ports: { id: string; ports: string; protocol: string }[];
      };
    }>(`/snapshots/${snapshotId}/governance`);
    const ssh = view.settings.ports.find(
      (p) => p.ports === '22' && p.protocol === 'tcp',
    );
    checkName =
      view.settings.controls.find((c) => c.portIds?.includes(ssh?.id ?? ''))
        ?.name ?? '';
    expect(checkName).toBeTruthy();
  });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(
      (value) => sessionStorage.setItem('motor.accessToken', value),
      token ?? '',
    );
  });
  test.afterAll(async () => {
    if (!api) return;
    if (instanceId) {
      const instance = await call<{ version: number }>(
        `/instances/${instanceId}`,
      );
      await call(
        `/instances/${instanceId}?version=${instance.version}`,
        'DELETE',
      );
    }
    await api.dispose();
  });

  test('真实证据可以创建窄例外、回看过期并撤销', async ({ page }) => {
    await page.goto(path('governance'));
    const finding = row(page, native).filter({ hasText: checkName });
    await expect(finding).toContainText('TCP/22', { timeout: 30000 });
    await finding.getByRole('button', { name: '查看依据' }).click();
    const drawer = page.getByRole('dialog', { name: '风险发现依据' });
    await expect(
      drawer.getByText('192.0.2.0/24', { exact: true }).first(),
    ).toBeVisible();
    await drawer.getByRole('button', { name: '为选定流量设置例外' }).click();
    const editor = page.getByRole('dialog', { name: '新增限时例外' });
    const title = `单主机维护 ${suffix}`;
    await editor.getByLabel('例外名称').fill(title);
    await editor.getByLabel('例外源地址').fill('192.0.2.33/32');
    await editor.getByLabel('责任人 / 业务团队').fill('运维联调');
    await editor
      .getByLabel('例外原因 / 批准依据')
      .fill('限定测试主机的维护有效期');
    await editor.getByRole('button', { name: '保存限时例外' }).click();
    await expect(finding).toContainText('部分例外');
    await page.reload();
    await expect(finding).toContainText('部分例外');
    await tab(page, '例外管理').click();
    const approved = row(page, title);
    await expect(approved).toContainText('生效中');
    await page.getByRole('button', { name: '查看到期后' }).click();
    await expect(approved).toContainText('已到期');
    await page.getByRole('button', { name: '返回当前时间' }).click();
    await expect(approved).toContainText('生效中');
    await approved.getByRole('button', { name: '撤销', exact: true }).click();
    await page.getByRole('button', { name: '撤销例外', exact: true }).click();
    await expect(approved).toContainText('已撤销');
    await tab(page, '风险发现').click();
    await expect(finding).toContainText('待处理');
  });

  test('治理结果回读前，连续保存的端口和服务端规则版本均保留', async ({
    page,
  }) => {
    await page.goto(`${path('governance')}&tab=controls`);
    await page.getByRole('button', { name: '高危端口库' }).click();
    const library = page.getByRole('dialog', { name: '高危端口库' });
    await expect(
      library.getByRole('button', { name: '编辑 SSH', exact: true }),
    ).toBeVisible();

    const refresh = Promise.withResolvers<void>();
    await page.route(
      `**/snapshots/${snapshotId}/governance*`,
      async (route) => {
        await refresh.promise;
        await route.continue();
      },
    );
    const saveButton = { name: '保存端口定义', exact: true } as const;
    const save = () =>
      page.waitForResponse(
        (r) =>
          r.request().method() === 'PUT' &&
          r.url().endsWith(`/snapshots/${snapshotId}/risk-settings`),
      );
    try {
      await library
        .getByRole('button', { name: '编辑 SSH', exact: true })
        .click();
      const edit = page.getByRole('dialog', {
        name: '编辑高危端口',
        exact: true,
      });
      await edit.getByLabel('端口或区间').fill('2222');
      const firstWrite = save();
      await edit.getByRole('button', saveButton).click();
      const first = (await (await firstWrite).json()).data;
      await expect(edit).toBeHidden();
      expect(
        first.controls.some(
          (c: { portIds: string[]; version: number }) =>
            c.portIds?.includes('ssh') && c.version === first.version,
        ),
      ).toBe(true);

      await library.getByRole('button', { name: '新增高危端口' }).click();
      const add = page.getByRole('dialog', {
        name: '新增高危端口',
        exact: true,
      });
      await add.getByLabel('服务名称').fill('治理端口联调');
      await add.getByLabel('端口或区间').fill('8443');
      await add.getByLabel('业务用途').fill('连续保存回归验证');
      const secondWrite = save();
      await add.getByRole('button', saveButton).click();
      const second = await secondWrite;
      expect(second.ok()).toBe(true);
      const sent = second.request().postDataJSON();
      expect(sent.version).toBe(first.version);
      expect(sent.controls).toEqual(
        first.controls.map((c: { portIds?: string[] }) => ({
          ...c,
          portIds: c.portIds ?? [],
        })),
      );
      await expect(add).toBeHidden();
      const persisted = await call<{
        settings: { ports: { name: string; ports: string }[] };
      }>(`/snapshots/${snapshotId}/governance`);
      expect(persisted.settings.ports).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'SSH', ports: '2222' }),
          expect.objectContaining({ name: '治理端口联调', ports: '8443' }),
        ]),
      );
    } finally {
      refresh.resolve();
      await page.unrouteAll({ behavior: 'wait' });
    }
  });

  test('收敛计划只保存明确选择的候选，刷新后可查看离线验证', async ({
    page,
  }) => {
    await page.goto(`${path('governance')}&tab=plans`);
    const candidate = row(page, unused);
    await expect(candidate).toContainText('可生成计划', { timeout: 30000 });
    const generate = page.getByRole('button', { name: '生成收敛计划' });
    await expect(generate).toBeDisabled();
    await candidate.getByRole('checkbox').check();
    await generate.click();
    const dialog = page.getByRole('dialog', { name: '收敛计划', exact: true });
    await expect(
      dialog.getByRole('heading', { name: '明确选择的 1 项变更' }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: '保存待复核计划' }).click();
    await expect(dialog).toBeHidden();
    await page.reload();
    await page.getByRole('button', { name: '打开计划' }).click();
    await expect(dialog).toContainText(unused);
    await expect(dialog).toContainText('已完成离线等价验证', {
      timeout: 30000,
    });
  });

  test('原版区域预览、跨区暂存和原子保存可从服务端回读', async ({ page }) => {
    await page.goto(path('zone-bindings'));
    const nav = page.getByRole('navigation', { name: '选择安全区域' });
    await nav.getByRole('button', { name: /inside/ }).click();
    await page.getByLabel('区域排除').fill('192.0.2.0/28');
    await page.getByLabel('调整说明').fill(`保留联调地址 ${suffix}`);
    await page
      .getByText('高级设置 · 路由归属推断排除', { exact: true })
      .click();
    await page.getByLabel('忽略的精确路由前缀').fill('203.0.113.0/24');
    await page.getByRole('button', { name: '预览影响' }).click();
    await expect(page.locator('.fm-zone-result-final')).toContainText('240');
    await page.getByRole('button', { name: '暂存本页草稿' }).click();
    await nav.getByRole('button', { name: /outside/ }).click();
    await page.getByRole('switch', { name: '参与保护范围' }).click();
    await page.getByRole('button', { name: '预览影响' }).click();
    await page.getByRole('button', { name: '暂存本页草稿' }).click();
    await page.getByRole('button', { name: '保存范围设置' }).click();
    await expect
      .poll(
        async () =>
          (
            await call<{ zoneNotes: Record<string, string> }>(
              `/instances/${instanceId}/settings`,
            )
          ).zoneNotes?.inside,
      )
      .toBe(`保留联调地址 ${suffix}`);
    await page.reload();
    await nav.getByRole('button', { name: /inside/ }).click();
    await expect(page.getByLabel('区域排除')).toHaveValue('192.0.2.0/28');
    const coverage = await call<{
      zones: { id: string; protected: boolean }[];
    }>(`/instances/${instanceId}/settings`);
    expect(coverage.zones.find((z) => z.id === 'outside')?.protected).toBe(
      false,
    );
    const domains =
      await call<{ id: number; ignoredOwnershipRoutes: string[] }[]>(
        '/domains',
      );
    expect(
      domains.find((d) => d.id === domainId)?.ignoredOwnershipRoutes,
    ).toEqual(['203.0.113.0/24']);
  });
});
