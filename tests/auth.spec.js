const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.APP_URL || 'http://localhost:3000';

test.describe('C1 - Registo, Autenticação e Conta', () => {
  test('Alternar entre Login e Registo no index.html', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    await expect(page.locator('#view-login')).toBeVisible();
    await page.getByRole('button', { name: /criar nova conta/i }).click();

    await expect(page.locator('#view-register')).toBeVisible();
    await expect(page.locator('#reg-email')).toBeVisible();
    await expect(page.locator('#reg-pass')).toBeVisible();
    await expect(page.locator('#reg-pass-confirm')).toBeVisible();

    await page.getByRole('button', { name: /já tenho uma conta/i }).click();
    await expect(page.locator('#view-login')).toBeVisible();
  });

  test('TI-02: Preencher e submeter login com credenciais válidas', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    await page.fill('#login-email', 'exemplo@empresa.com');
    await page.fill('#login-password', 'SenhaValida123!');
    await page.click('#view-login button[type="submit"]');

    // Verifica que não houve erro de validação nativa do browser
    const emailInvalid = await page.$eval('#login-email', (el) => !el.validity.valid);
    const passInvalid = await page.$eval('#login-password', (el) => !el.validity.valid);
    expect(emailInvalid).toBeFalsy();
    expect(passInvalid).toBeFalsy();
  });

  test('TI-04: Bloqueio de submissão com campos vazios no login', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    await page.click('#view-login button[type="submit"]');

    // Como os inputs têm `required`, o formulário não deve avançar e #login-email continua inválido
    await expect(page.locator('#view-login')).toBeVisible();
    const emailInvalid = await page.$eval('#login-email', (el) => !el.validity.valid);
    expect(emailInvalid).toBeTruthy();
  });

  test('TI-01: Preencher formulário de registo com dados válidos', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);
    await page.getByRole('button', { name: /criar nova conta/i }).click();

    await page.fill('#reg-email', 'novo.utilizador@empresa.com');
    await page.fill('#reg-pass', 'SenhaForte123!');
    await page.fill('#reg-pass-confirm', 'SenhaForte123!');
    await page.click('#view-register button[type="submit"]');

    await expect(page.locator('#reg-email')).toBeVisible();
  });
});
