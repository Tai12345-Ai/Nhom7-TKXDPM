// Browser/E2E checks for the customer journey S01 → S05 (UC01–UC08). Payment adapters are disabled in the isolated harness.
const { test, expect } = require('@playwright/test');

async function search(page, keyword) {
  await page.getByRole('searchbox', { name: 'Tìm sản phẩm theo tên hoặc loại' }).fill(keyword);
  await page.getByRole('button', { name: 'Tìm', exact: true }).click();
}

test('catalog → cart → delivery → persistent unpaid invoice', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByTestId('product-card')).toHaveCount(20);
  await page.screenshot({ path: 'test-results/catalog-desktop.png', fullPage: true });
  for (const title of ['Clean Code', 'The Economist']) {
    await search(page, title);
    await expect(page.getByTestId('product-card')).toHaveCount(1);
    await page.getByRole('button', { name: 'Thêm ' + title + ' vào giỏ', exact: true }).click();
    await expect(page.getByTestId('cart-count')).toHaveText(title === 'Clean Code' ? '1' : '2');
  }
  await page.getByRole('link', { name: 'Giỏ hàng', exact: true }).click();
  await expect(page.getByTestId('cart-line')).toHaveCount(2);
  await page.getByRole('button', { name: 'Đặt hàng', exact: true }).click();

  // S04A: submitting an empty form shows inline errors and focuses the first invalid field.
  await page.getByRole('button', { name: 'Xem hóa đơn', exact: true }).click();
  await expect(page.getByText('Nhập họ tên người nhận.')).toBeVisible();
  await expect(page.getByLabel('Họ và tên')).toBeFocused();

  await page.getByLabel('Họ và tên').fill('Nguyễn An');
  await page.getByLabel('Số điện thoại').fill('0901 234 567');
  await page.getByLabel('Email nhận hóa đơn').fill('an@example.com');
  await page.getByLabel('Tỉnh / thành phố').selectOption('Hà Nội');
  await page.getByLabel('Địa chỉ chi tiết').fill('12 Nguyễn Trãi, Thanh Xuân');
  await expect(page.locator('.totals__grand')).toContainText('225,500 VND');
  await page.screenshot({ path: 'test-results/delivery-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Xem hóa đơn', exact: true }).click();

  await expect(page).toHaveURL(/\/checkout\/invoices\/\d+$/);
  await expect(page.getByText('Chờ thanh toán', { exact: true })).toBeVisible();
  await expect(page.locator('.totals__grand')).toContainText('225,500 VND');
  await expect(page.getByRole('button', { name: /VietQR/ })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole('heading', { name: /Xem lại hóa đơn/ })).toBeVisible();

  // S10: exit confirmation keeps the checkout when the customer changes their mind.
  await page.getByRole('button', { name: 'Thoát đặt hàng' }).click();
  const exitDialog = page.getByRole('dialog', { name: 'Thoát đặt hàng?' });
  await expect(exitDialog).toBeVisible();
  await exitDialog.getByRole('button', { name: 'Tiếp tục đặt hàng' }).click();
  await expect(exitDialog).toBeHidden();
  await page.screenshot({ path: 'test-results/invoice-desktop.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('mobile catalog, details dialog and cart quantity changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('product-card')).toHaveCount(20);
  await page.screenshot({ path: 'test-results/catalog-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await search(page, 'Clean Code');
  await page.getByRole('button', { name: 'Xem chi tiết Clean Code', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Robert C. Martin', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Thêm vào giỏ', exact: true }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('1');
  await page.getByRole('link', { name: 'Giỏ hàng', exact: true }).click();
  await page.getByRole('button', { name: 'Tăng số lượng clean code' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('2');
  await page.getByRole('button', { name: 'Xóa', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Giỏ hàng đang trống' })).toBeVisible();
});
