// Browser/E2E checks, not unit tests. Run only with the isolated QA harness and synthetic accounts.
const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');

async function login(page, email) {
  await page.goto('/staff');
  await expect(page).toHaveURL(/\/staff\/login/);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(process.env.AIMS_QA_STAFF_PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
}

async function findRow(page, text) {
  const row = page.getByRole('row').filter({ hasText: text });
  for (let i = 0; i < 10 && !(await row.count()); i++) {
    await page.getByRole('button', { name: 'Sau ›' }).click();
    await page.waitForTimeout(300);
  }
  await expect(row).toBeVisible();
  return row;
}

test('Product Manager: add, edit, adjust stock, deactivate a book and query its history (UC11–UC14)', async ({ page }) => {
  test.skip(!process.env.AIMS_QA_STAFF_PASSWORD, 'Requires disposable-schema harness; never use real staff accounts.');
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await login(page, 'qa-manager@example.com');
  await expect(page.getByRole('heading', { name: 'Đơn hàng chờ xử lý' })).toBeVisible();
  await expect(page.getByText(/Không còn đơn nào chờ xử lý/)).toBeVisible();

  await page.getByRole('link', { name: /Sản phẩm & tồn kho/ }).click();
  await page.getByRole('button', { name: '+ Thêm sản phẩm' }).click();
  const form = page.getByRole('dialog', { name: 'Thêm sản phẩm mới' });
  const title = 'QA Book ' + randomUUID().slice(0, 8);
  await form.getByLabel('Tên sản phẩm').fill(title);
  await form.getByLabel('Mã vạch').fill('QA-' + randomUUID());
  await form.getByLabel('Mô tả').fill('Synthetic QA book');
  await form.getByLabel('Giá trị gốc').fill('100000');
  await form.getByLabel('Giá bán hiện tại').fill('130000');
  await expect(form.getByText('Giá phải từ 60% đến 120% giá trị gốc.')).toBeVisible();
  await form.getByLabel('Giá bán hiện tại').fill('60000');
  await form.getByLabel('Cao (cm)').fill('20');
  await form.getByLabel('Rộng (cm)').fill('15');
  await form.getByLabel('Dài (cm)').fill('2');
  await form.getByLabel('Khối lượng (kg)').fill('0.5');
  await form.getByLabel('Loại bìa').selectOption('paperback');
  await form.getByLabel('Nhà xuất bản').fill('QA Publisher');
  await form.getByLabel('Ngày xuất bản').fill('2026-01-01');
  await form.getByLabel('Tác giả').fill('QA Author One\nQA Author Two');
  await form.getByRole('button', { name: 'Thêm sản phẩm', exact: true }).click();
  await expect(page.locator('.toast').filter({ hasText: /Đã thêm sản phẩm #\d+/ })).toBeVisible();

  const row = await findRow(page, title);
  await row.getByRole('button', { name: 'Sửa', exact: true }).click();
  const edit = page.getByRole('dialog', { name: /Sửa sản phẩm #/ });
  await expect(edit.getByLabel('Nhà xuất bản')).toHaveValue('QA Publisher');
  await edit.getByLabel('Giá bán hiện tại').fill('120000');
  await edit.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(row).toContainText('120,000 VND');

  await row.getByRole('button', { name: 'Tồn kho', exact: true }).click();
  const stock = page.getByRole('dialog', { name: 'Điều chỉnh tồn kho' });
  await stock.getByLabel('Số lượng').fill('5');
  await stock.getByLabel('Lý do').fill('Nhập thêm hàng');
  await stock.getByRole('button', { name: 'Ghi điều chỉnh' }).click();
  await expect(row.locator('td.num').nth(1)).toHaveText('5');

  await row.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Xóa / ngừng bán' }).click();
  await page.getByRole('dialog', { name: 'Xóa / ngừng bán sản phẩm?' }).getByRole('button', { name: 'Xác nhận' }).click();
  await expect(row).toContainText('Ngừng bán');

  await row.getByRole('button', { name: 'Lịch sử', exact: true }).click();
  await expect(page).toHaveURL(/\/staff\/history\?id=\d+/);
  await expect(page.getByText(/Thêm sản phẩm –/)).toBeVisible();
  await expect(page.getByText(/Sửa 1 trường/)).toBeVisible();
  await expect(page.locator('.timeline').getByText('Ngừng bán', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/staff-history.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('Administrator: create account, queue password reset, block and change role (UC19–UC21)', async ({ page }) => {
  test.skip(!process.env.AIMS_QA_STAFF_PASSWORD, 'Requires disposable-schema harness.');
  await login(page, 'qa-admin@example.com');
  await expect(page.getByRole('heading', { name: 'Tài khoản & vai trò' })).toBeVisible();
  // Least privilege: an administrator cannot open product-manager screens.
  await page.goto('/staff/products');
  await expect(page).toHaveURL(/\/staff\/accounts$/);

  const email = 'qa-' + randomUUID().slice(0, 8) + '@example.com';
  await page.getByRole('button', { name: '+ Tạo tài khoản' }).click();
  const form = page.getByRole('dialog', { name: 'Tạo tài khoản nhân viên' });
  await form.getByLabel('Email').fill(email);
  await form.getByLabel('Mật khẩu ban đầu').fill('Synthetic-QA-Password-2026');
  await form.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: email });
  await expect(row).toBeVisible();

  await row.getByRole('button', { name: 'Đặt lại MK' }).click();
  await page.getByRole('button', { name: 'Gửi liên kết' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Đã xếp lịch gửi email đặt lại mật khẩu' })).toBeVisible();

  await row.getByRole('button', { name: 'Vai trò', exact: true }).click();
  const roleDialog = page.getByRole('dialog', { name: 'Phân vai trò' });
  await roleDialog.getByLabel(/Quản trị viên/).check();
  await roleDialog.getByRole('button', { name: 'Lưu vai trò' }).click();
  await expect(row).toContainText('Quản trị viên');

  await row.getByRole('button', { name: 'Khóa', exact: true }).click();
  await page.getByRole('button', { name: 'Khóa tài khoản' }).click();
  await expect(row).toContainText('Bị khóa');
  await page.screenshot({ path: 'test-results/staff-accounts.png', fullPage: true });
});
