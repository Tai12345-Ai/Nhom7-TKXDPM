// Luồng trả tiền và duyệt đơn trên trình duyệt với hai sandbox local. Chạy: npm run test:ui:payments
const { test, expect } = require('@playwright/test');
test.skip(!process.env.AIMS_QA_PAYMENTS, 'Cần chạy qua npm run test:ui:payments.');

async function toInvoice(page, title) {
  await page.goto('/?q=' + encodeURIComponent(title));
  await page.getByRole('button', { name: 'Thêm ' + title + ' vào giỏ', exact: true }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('1');
  await page.goto('/checkout/delivery');
  await page.getByLabel('Họ và tên').fill('Nguyễn An');
  await page.getByLabel('Số điện thoại').fill('0901234567');
  await page.getByLabel('Email nhận hóa đơn').fill('an@example.com');
  await page.getByLabel('Tỉnh / thành phố').selectOption('Hà Nội');
  await page.getByLabel('Địa chỉ chi tiết').fill('Số 1 Đại Cồ Việt');
  await page.getByRole('button', { name: 'Xem hóa đơn', exact: true }).click();
  await expect(page).toHaveURL(/invoices\/\d+$/);
}
async function orderNumber(page) {
  await expect(page).toHaveURL(/complete$/, { timeout: 20000 });
  await expect(page.getByRole('heading', { name: /đã được ghi nhận/ })).toBeVisible();
  return (await page.locator('h1 .mono').innerText()).replace('#', '');
}
async function loginManager(page) {
  await page.goto('/staff/login');
  await page.getByLabel('Email', { exact: true }).fill('qa-manager@example.com');
  await page.getByLabel('Mật khẩu', { exact: true }).fill(process.env.AIMS_QA_STAFF_PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Đơn hàng chờ xử lý' })).toBeVisible();
}

test('VietQR: leaving the QR screen cancels it, a new QR is paid, the manager approves the order (UC08, UC09, UC16)', async ({ page }) => {
  await toInvoice(page, 'Dune');
  await page.getByRole('button', { name: /VietQR/ }).click();
  await expect(page.getByAltText('Mã QR thanh toán VietQR')).toBeVisible();
  await expect(page.getByTestId('qr-countdown')).toHaveText(/^1[45]:\d\d$/);
  await page.getByRole('button', { name: /Về hóa đơn/ }).click();
  await page.getByRole('button', { name: 'Sửa giao hàng' }).click();
  await page.getByLabel('Địa chỉ chi tiết').fill('Số 2 Tạ Quang Bửu');
  await page.getByRole('button', { name: 'Xem hóa đơn', exact: true }).click();
  await page.getByRole('button', { name: /VietQR/ }).click();
  await page.getByRole('button', { name: /Giả lập thanh toán/ }).click();
  const order = await orderNumber(page);
  await loginManager(page);
  await page.goto('/staff/orders/' + order);
  await expect(page.getByText('Số 2 Tạ Quang Bửu, Hà Nội')).toBeVisible();
  await page.getByRole('button', { name: /Duyệt đơn/ }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Đã duyệt đơn' })).toBeVisible();
  await page.getByRole('button', { name: 'Đã duyệt', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: '#' + order })).toBeVisible();
});

test('Choosing PayPal in a second tab hides the QR code of the first tab (UC09, UC10)', async ({ page }) => {
  await toInvoice(page, 'Refactoring');
  await page.getByRole('button', { name: /VietQR/ }).click();
  await expect(page.getByAltText('Mã QR thanh toán VietQR')).toBeVisible();
  const other = await page.context().newPage();
  await other.goto(page.url().replace('/vietqr', '/paypal'));
  await expect(other.getByRole('button', { name: /tiếp tục với PayPal/ })).toBeVisible();
  await expect(page.getByText('đã được thay bằng một lần thanh toán khác')).toBeVisible({ timeout: 15000 });
  await expect(page.getByAltText('Mã QR thanh toán VietQR')).toHaveCount(0);
  await page.getByRole('button', { name: 'Tạo mã mới' }).click();
  await expect(page.getByAltText('Mã QR thanh toán VietQR')).toBeVisible();
  await page.getByRole('button', { name: /Giả lập thanh toán/ }).click();
  await orderNumber(page);
});

test('PayPal: cancel, pay again, the manager rejects and the money is refunded (UC10, UC17, UC18)', async ({ page }) => {
  await toInvoice(page, 'Inception');
  await page.getByRole('button', { name: /PayPal/ }).click();
  await page.getByRole('button', { name: /tiếp tục với PayPal/ }).click();
  await page.getByRole('button', { name: 'Cancel & Return' }).click();
  await expect(page.getByRole('heading', { name: 'Bạn đã hủy thanh toán PayPal' })).toBeVisible();
  await page.getByRole('link', { name: /Về hóa đơn/ }).click();
  await page.getByRole('button', { name: /PayPal/ }).click();
  await page.getByRole('button', { name: /tiếp tục với PayPal/ }).click();
  await page.getByRole('button', { name: 'Approve & Pay Now' }).click();
  const order = await orderNumber(page);
  await loginManager(page);
  await page.goto('/staff/orders/' + order);
  await page.getByRole('button', { name: /Từ chối đơn/ }).click();
  await page.getByLabel(/Lý do từ chối/).fill('Hết hàng');
  await page.getByRole('button', { name: 'Xác nhận từ chối' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Đã từ chối đơn' })).toBeVisible();
  await page.goto('/staff/orders/' + order);
  await expect(page.getByText('Đã hoàn tiền', { exact: true })).toBeVisible();
});
