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

for (const [decision, label] of [['APPROVED', 'Đã duyệt'], ['REJECTED', 'Đã từ chối']]) {
  test(`S09 updates to ${decision} even after the invoice email was sent`, async ({ page }) => {
    let orderStatus = 'PENDING';
    await page.clock.install();
    await page.route('**/api/checkout/invoices/42', route => route.fulfill({ status: 404 }));
    await page.route('**/api/payments/invoices/42/status', route => route.fulfill({ json: {
      state: 'SUCCESS', invoiceStatus: 'PAID', finalizationState: 'COMPLETED', emailState: 'SENT',
      order: { orderId: 42, status: orderStatus },
    } }));
    await page.goto('/checkout/invoices/42/complete');
    const message = page.locator('.success-hero strong');
    const orderBadge = page.locator('aims-status[scope="ORDER"]');
    await expect(message).toHaveText('Chờ xử lý (Pending Processing)');
    await expect(page.getByText('Đã gửi email hóa đơn và thông tin giao dịch')).toBeVisible();
    orderStatus = decision;
    await page.clock.fastForward(10_500);
    await expect(message).toHaveText(label);
    await expect(orderBadge).toHaveText(label);
  });
}

test('VietQR: leaving the QR screen cancels it, a new QR appears in the open manager queue, and the manager approves (UC08, UC09, UC14, UC16)', async ({ page }) => {
  const manager = await page.context().newPage();
  await loginManager(manager);
  await expect(manager.getByText(/^\u0110ang t\u1ea3i\u2026$/)).toHaveCount(0);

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
  const pending = await manager.request.get('/api/staff/orders?page=1&status=PENDING');
  expect(pending.ok()).toBe(true);
  expect((await pending.json()).items.some(item => String(item.orderId) === order)).toBe(true);
  const row = manager.getByRole('row').filter({ has: manager.getByText('#' + order, { exact: true }) });
  await expect(row).toBeVisible({ timeout: 12000 });
  await row.getByRole('link').click();
  await expect(manager.getByText('Số 2 Tạ Quang Bửu, Hà Nội')).toBeVisible();
  await manager.getByRole('button', { name: /Duyệt đơn/ }).click();
  await expect(manager.locator('.toast').filter({ hasText: 'Đã duyệt đơn' })).toBeVisible();
  await manager.getByRole('button', { name: 'Đã duyệt', exact: true }).click();
  await expect(manager.getByRole('row').filter({ hasText: '#' + order })).toBeVisible();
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
