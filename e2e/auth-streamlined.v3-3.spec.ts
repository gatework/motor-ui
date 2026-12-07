import { expect, type Page, test } from '@playwright/test';

const currentRoute = (page: Page) =>
  new URL(new URL(page.url()).hash.slice(1), 'http://motor.local');

async function expectCompactForm(page: Page) {
  const panel = page.getByRole('region', { name: '账户访问', exact: true });
  await expect(panel).toBeVisible();
  const layout = await panel.evaluate((element) => ({
    panelWidth: element.getBoundingClientRect().width,
    pageWidth: document.documentElement.scrollWidth,
    viewportWidth: innerWidth,
  }));
  expect(layout.panelWidth).toBeLessThanOrEqual(440);
  expect(layout.pageWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  await expect(
    page.getByRole('region', { name: 'Motor 平台介绍', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText('统一身份认证 · 安全访问运维资源')).toHaveCount(
    0,
  );
}

test('AUTH-33-01 窄屏单卡片保留验证码刷新与正常 MFA 登录链路', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/user/login');
  await expectCompactForm(page);
  await page.getByLabel('用户名', { exact: true }).fill('admin');
  await page.getByLabel('密码', { exact: true }).fill('Motor@2026');
  const captcha = page.getByRole('button', {
    name: /^验证码 \d{4}，点击刷新$/u,
  });
  const previous = await captcha.getAttribute('aria-label');
  await captcha.click();
  await expect(captcha).not.toHaveAttribute('aria-label', previous ?? '');
  const code = (await captcha.getAttribute('aria-label'))?.match(/\d{4}/u)?.[0];
  expect(code).toBeTruthy();
  await page.getByLabel('图形验证码', { exact: true }).fill(code as string);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect.poll(() => currentRoute(page).pathname).toBe('/user/mfa');
  await expect(page.getByRole('heading', { name: '二次验证' })).toBeVisible();
  await expectCompactForm(page);
  expect(currentRoute(page).searchParams.get('preview')).toBeNull();
  await page.getByRole('button', { name: '演示说明', exact: true }).click();
  await page
    .getByRole('button', { name: '填入演示验证码', exact: true })
    .click();
  await page.getByRole('button', { name: '验证并登录', exact: true }).click();
  await expect.poll(() => currentRoute(page).pathname).toBe('/workbench');
  await expect(page.getByText('林辰，你好', { exact: true })).toBeVisible();
});

test('AUTH-33-02 精简找回与重置表单保留冷却、校验和返回登录', async ({
  page,
}) => {
  await page.goto('/#/user/forgot-password');
  await expectCompactForm(page);
  await expect(page.getByRole('heading', { name: '找回密码' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: '返回登录', exact: true }),
  ).toHaveCount(1);
  await page.getByRole('button', { name: '演示说明', exact: true }).click();
  await page
    .getByRole('button', { name: '预览自助找回流程', exact: true })
    .click();
  await page.getByLabel('账户邮箱', { exact: true }).fill('admin@example.com');
  await page.getByRole('button', { name: '发送重置说明', exact: true }).click();
  await expect(page.getByText('请检查你的邮箱', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^\d+ 秒后可重新发送$/u }),
  ).toBeDisabled();
  await page.getByRole('button', { name: '演示说明', exact: true }).click();
  await page
    .getByRole('button', { name: '预览重置密码页面', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: '设置新密码' })).toBeVisible();
  await expectCompactForm(page);
  await page.getByLabel('新密码', { exact: true }).fill('  Next@2026  ');
  await page.getByLabel('确认新密码', { exact: true }).fill('Next@2026');
  await page.getByRole('button', { name: '确认重置密码', exact: true }).click();
  await expect(
    page.getByText('两次输入的密码不一致', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('确认新密码', { exact: true }).fill('  Next@2026  ');
  await page.getByRole('button', { name: '确认重置密码', exact: true }).click();
  await expect(page.getByText('密码重置成功', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: '返回登录', exact: true }),
  ).toHaveCount(1);
  await page.getByRole('button', { name: '返回登录', exact: true }).click();
  await expect.poll(() => currentRoute(page).pathname).toBe('/user/login');
  await expect(
    page.getByText('密码已重置，请使用新密码登录', { exact: true }),
  ).toBeVisible();
});
