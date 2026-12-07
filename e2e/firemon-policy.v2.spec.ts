import { expect, type Locator, type Page, test } from '@playwright/test';

/** Real UI flows against the isolated v2 fixture, not claims about a live device. */
async function openPolicies(page: Page, query = '') {
  await page.goto(
    `/#/firemon/policies?instanceId=101&snapshotId=7001&preview=1${query ? `&${query}` : ''}`,
  );
  await expect(
    page.getByRole('combobox', { name: '选择防火墙实例', exact: true }),
  ).toBeVisible();
}

function route(page: Page) {
  return new URL(page.url()).hash.slice(1);
}

function param(page: Page, key: string) {
  return new URL(route(page), 'http://motor.local').searchParams.get(key);
}

function ruleRow(page: Page, scope: Locator, ruleName: string) {
  return scope.getByRole('row').filter({
    has: page.getByRole('button', { name: ruleName, exact: true }),
  });
}

async function choose(
  page: Page,
  scope: Locator,
  label: string,
  option: string,
) {
  await scope.getByRole('combobox', { name: label, exact: true }).click();
  // AntD virtual Select has off-screen ARIA mirrors. Its visible exact option
  // label is the interactive choice; never click the hidden mirror or nth().
  await page
    .getByText(option, { exact: true })
    .filter({ visible: true })
    .click();
}

test('8 / 5 / 7 项策略字段均只预览三项，展开保留地址与服务的双来源', async ({
  page,
}) => {
  await openPolicies(page, 'keyword=OPS-TO-PROD-SERVICES');
  const list = page.getByRole('tabpanel', { name: '策略清单', exact: true });
  const policy = ruleRow(page, list, 'OPS-TO-PROD-SERVICES');
  await expect(policy).toBeVisible();

  const fields = [
    { label: '源地址', total: 8, pattern: /^10\.80\.10\.\d+$/u },
    { label: '目的地址', total: 5, pattern: /^10\.90\.20\.\d+$/u },
    {
      label: '服务端口',
      total: 7,
      pattern: /^(?:TCP|UDP)\/[0-9]+(?:-[0-9]+)?$/u,
    },
  ];
  for (const field of fields) {
    await test.step(`${field.label}：三条摘要与全部 ${field.total} 项`, async () => {
      const expand = policy.getByRole('button', {
        name: `展开${field.label}，共${field.total}项`,
        exact: true,
      });
      const cell = policy.getByRole('cell').filter({
        has: page.getByRole('button', {
          name: `展开${field.label}，共${field.total}项`,
          exact: true,
        }),
      });
      await expect(cell.getByText(field.pattern)).toHaveCount(3);
      await expect(
        cell.getByText(`+${field.total - 3}`, { exact: true }),
      ).toBeVisible();
      await expand.click();

      const drawer = page.getByRole('dialog', {
        name: `${field.label} · 全部定义值`,
        exact: true,
      });
      await expect(drawer).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await expect(
        drawer.getByRole('tab', {
          name: `解析值 ${field.total}`,
          exact: true,
        }),
      ).toBeVisible();
      await expect(drawer.getByText(field.pattern)).toHaveCount(field.total);

      if (field.label === '源地址') {
        const value = drawer.getByRole('row').filter({
          has: page.getByText('10.80.10.11', { exact: true }),
        });
        await expect(
          value.getByRole('button', { name: 'OPS_NODE_01', exact: true }),
        ).toBeVisible();
        await expect(
          value.getByRole('button', { name: 'OPS_BREAKGLASS', exact: true }),
        ).toBeVisible();
        await expect(
          value.getByText('OPS_CLIENTS → OPS_SITE_A → OPS_NODE_01', {
            exact: true,
          }),
        ).toBeVisible();
      }
      if (field.label === '服务端口') {
        const value = drawer.getByRole('row').filter({
          has: page.getByText('TCP/443', { exact: true }),
        });
        await expect(
          value.getByRole('button', { name: 'OPS_HTTPS', exact: true }),
        ).toBeVisible();
        await expect(
          value.getByRole('button', { name: 'OPS_TLS_ALIAS', exact: true }),
        ).toBeVisible();
      }
      await drawer.getByRole('button', { name: '关闭', exact: true }).click();
      await expect(drawer).not.toBeVisible();
    });
  }
});

test('地址台账区分网段包含与定义值完全相同，变更条件清除旧结果', async ({
  page,
}) => {
  await openPolicies(page, 'tab=addresses');
  const ledger = page.getByRole('tabpanel', { name: '地址台账', exact: true });
  const input = ledger.getByRole('textbox', {
    name: /^(?:\*\s*)?IP \/ 网段(?:\s*:)?$/u,
  });
  const submit = ledger.getByRole('button', { name: /查找关联策略/u });
  await input.fill('10.80.20.42');
  await submit.click();
  const result = ruleRow(page, ledger, 'APP-TO-DATABASE-POOL');
  await expect(result).toBeVisible();
  await expect(
    result.getByText('10.80.20.0/24', { exact: true }),
  ).toBeVisible();
  await expect(
    result.getByText('对象范围包含查询地址', { exact: true }),
  ).toBeVisible();

  await choose(page, ledger, '匹配方式', '定义值完全相同');
  await expect(result).toHaveCount(0);
  await expect(
    ledger.getByText('提交条件后，按原生规则顺序查看匹配结果', { exact: true }),
  ).toBeVisible();
  await submit.click();
  await expect(
    ledger.getByText('找到 0 条策略', { exact: true }),
  ).toBeVisible();
  await expect(
    ledger.getByText('当前条件没有匹配到确定的配置值', { exact: true }),
  ).toBeVisible();

  await input.fill('10.80.20.0/24');
  await submit.click();
  await expect(result).toBeVisible();
  await expect(result.getByText('精确匹配', { exact: true })).toBeVisible();
  await expect.poll(() => param(page, 'addressMatch')).toBe('exact');
});

test('服务台账以协议和端口共同匹配，TCP 命中不会泄漏到 UDP 查询', async ({
  page,
}) => {
  await openPolicies(page, 'tab=services');
  const ledger = page.getByRole('tabpanel', { name: '服务台账', exact: true });
  const input = ledger.getByRole('textbox', {
    name: /^(?:\*\s*)?端口 \/ 端口范围(?:\s*:)?$/u,
  });
  const submit = ledger.getByRole('button', { name: /查找端口策略/u });
  await input.fill('3389');
  await submit.click();
  const result = ruleRow(page, ledger, 'OPS-TO-PROD-SERVICES');
  await expect(result.getByText('TCP/3389', { exact: true })).toBeVisible();
  await expect(
    result.getByText('协议与端口精确匹配', { exact: true }),
  ).toBeVisible();

  await choose(page, ledger, '协议', 'UDP');
  await expect(result).toHaveCount(0);
  await submit.click();
  await expect(
    ledger.getByText('找到 0 条策略', { exact: true }),
  ).toBeVisible();
  await expect(ledger.getByText('TCP/3389', { exact: true })).toHaveCount(0);

  await input.fill('161');
  await submit.click();
  await expect(result.getByText('UDP/161', { exact: true })).toBeVisible();
  await expect(
    result.getByText('协议与端口精确匹配', { exact: true }),
  ).toBeVisible();
  await expect.poll(() => param(page, 'serviceProtocol')).toBe('UDP');
  await expect.poll(() => param(page, 'serviceQuery')).toBe('161');
});

test('台账到字段和来源对象再返回，恢复快照、原字段与已提交查询', async ({
  page,
}) => {
  await openPolicies(
    page,
    'tab=addresses&keyword=OPS&action=allow&status=enabled&display=objects',
  );
  const ledger = page.getByRole('tabpanel', { name: '地址台账', exact: true });
  const input = ledger.getByRole('textbox', {
    name: /^(?:\*\s*)?IP \/ 网段(?:\s*:)?$/u,
  });
  await input.fill('10.80.10.11');
  await choose(page, ledger, '查询字段', '仅源地址');
  await choose(page, ledger, '匹配方式', '定义值完全相同');
  await ledger.getByRole('button', { name: /查找关联策略/u }).click();
  const result = ruleRow(page, ledger, 'OPS-TO-PROD-SERVICES');
  await expect(result.getByText('精确匹配', { exact: true })).toBeVisible();
  await result
    .getByRole('button', { name: '查看全部与来源', exact: true })
    .click();

  const field = page.getByRole('dialog', {
    name: '源地址 · 全部定义值',
    exact: true,
  });
  await expect(field).toBeVisible();
  await expect.poll(() => param(page, 'ruleId')).toBe('4201');
  await expect.poll(() => param(page, 'field')).toBe('source');
  const source = route(page);
  await field.getByRole('button', { name: 'OPS_NODE_01', exact: true }).click();

  const object = page.getByRole('dialog', { name: /对象详情 · OPS_NODE_01/u });
  await expect(object).toBeVisible();
  await expect(
    object.getByText('10.80.10.11/32', { exact: true }),
  ).toBeVisible();
  await expect.poll(() => param(page, 'policyReturnTo')).toBe(source);
  await expect.poll(() => param(page, 'snapshotId')).toBe('7001');
  // The return action belongs to the object workspace, outside its drawer.
  await object.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: /返回来源策略/u }).click();

  await expect.poll(() => route(page)).toBe(source);
  await expect(field).toBeVisible();
  await expect(
    field.getByRole('tab', { name: '解析值 8', exact: true }),
  ).toBeVisible();
  await field.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(input).toHaveValue('10.80.10.11');
  await expect(ledger.getByText('仅源地址', { exact: true })).toBeVisible();
  await expect(
    ledger.getByText('定义值完全相同', { exact: true }),
  ).toBeVisible();
  await expect(result.getByText('精确匹配', { exact: true })).toBeVisible();
  for (const [key, value] of Object.entries({
    instanceId: '101',
    snapshotId: '7001',
    tab: 'addresses',
    addressQuery: '10.80.10.11',
    addressField: 'source',
    addressMatch: 'exact',
    addressSearched: '1',
    keyword: 'OPS',
    action: 'allow',
    status: 'enabled',
    display: 'objects',
  })) {
    await expect.poll(() => param(page, key)).toBe(value);
  }
  await expect.poll(() => param(page, 'ruleId')).toBeNull();
  await expect.poll(() => param(page, 'field')).toBeNull();
});
