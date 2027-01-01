// Real Angular UI. Controlled responses let us finish requests in an order a live DB cannot guarantee.
const { test, expect } = require('@playwright/test');

function product(productId, currentPrice = 10_000 * productId) {
  return { productId, title: 'Book ' + productId, category: 'BOOK', currentPrice, status: 'AVAILABLE',
    description: 'Details ' + productId, stockQuantity: 10, availableStockQuantity: 10, barcode: 'BC' + productId,
    height: 20, width: 15, length: 3, weight: 0.5, authors: ['Writer ' + productId] };
}
function line(id, quantity, availableStockQuantity = 10, status = 'AVAILABLE') {
  const p = product(id);
  return { ...p, quantity, status, availableStockQuantity, available: status === 'AVAILABLE' && quantity <= availableStockQuantity,
    unitPriceExVAT: p.currentPrice, lineAmount: p.currentPrice * quantity };
}
function cart(...items) {
  return { items, totalQuantity: items.reduce((s, i) => s + i.quantity, 0),
    subtotalExVAT: items.reduce((s, i) => s + i.lineAmount, 0), hasStockIssue: items.some(i => !i.available) };
}
const order = page => page.getByRole('button', { name: 'Đặt hàng', exact: true });
const qty = (page, id) => page.getByRole('spinbutton', { name: 'Số lượng Book ' + id });
const open = (page, id) => page.getByRole('button', { name: 'Xem chi tiết Book ' + id }).click();
const dialog = page => page.getByRole('dialog');
const add = page => dialog(page).getByRole('button', { name: 'Thêm vào giỏ' });
const count = page => page.getByTestId('cart-count');
const rows = page => page.getByTestId('cart-line');

// Let Angular render the response before asserting that a late callback had no effect.
async function painted(page) {
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}
async function release(page, route, json, status = 200) {
  const finished = page.waitForEvent('requestfinished', r => r === route.request());
  await route.fulfill({ json, status });
  await finished;
  await painted(page);
}
async function hold(page, pattern) {
  const gate = Promise.withResolvers();
  await page.route(pattern, route => { gate.resolve(route); }, { times: 1 });
  return gate;
}
test.beforeEach(async ({ page }) => {
  await page.route('**/api/session', route => route.fulfill({ json: {} }));
  await page.route('**/api/cart', route => route.fulfill({ json: cart(line(1, 2), line(2, 1)) }));
  await page.route('**/api/products?*', route => route.fulfill({
    json: { items: [product(1), product(2)], page: 1, pageSize: 20, total: 2 },
  }));
  await page.route('**/api/products/*', route => route.fulfill({ json: product(Number(route.request().url().split('/').pop())) }));
});

test('F09 • distinguish reduced, zero, temporarily out of stock and discontinued', async ({ page }) => {
  await page.route('**/api/cart', route => route.fulfill({ json: cart(
    line(1, 5, 3), line(2, 2, 0), line(3, 2, 0, 'OUT_OF_STOCK'), line(4, 2, 7, 'DEACTIVATED')) }));
  await page.goto('/cart');
  await expect(rows(page)).toHaveCount(4);
  for (const [i, available, chosen] of [[0, 3, 5], [1, 0, 2], [2, 0, 2]]) {
    const warning = rows(page).nth(i).getByRole('alert');
    await expect(warning).toContainText(new RegExp('còn ' + available, 'i'));
    await expect(warning).toContainText('chọn ' + chosen);
    await expect(warning).toContainText(/thiếu 2/i);
    await expect(warning).not.toContainText(/xóa|khách khác/i);
  }
  await expect(rows(page).last().getByRole('alert')).toContainText(/xóa/i);
  await expect(page.getByRole('button', { name: /Đặt về/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Đặt về 3' })).toBeVisible();
  await expect(order(page)).toBeDisabled();
});

test('F04 • keep the four public URL keys and apply inclusive VND bounds', async ({ page }) => {
  const prices = [99999, 100000, 300000, 500000, 500001];
  await page.route('**/api/products?*', route => {
    const q = new URL(route.request().url()).searchParams;
    const min = Number(q.get('minPrice') ?? 0), max = Number(q.get('maxPrice') ?? Infinity);
    const items = prices.map((n, i) => product(i + 1, n)).filter(x => min <= x.currentPrice && x.currentPrice <= max);
    return route.fulfill({ json: { items, page: 1, pageSize: 20, total: items.length } });
  });
  await page.goto('/');
  const titles = page.getByTestId('product-card').locator('h3');
  await expect(titles).toHaveCount(5);
  await expect(page.locator('input[name=price]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Tìm', exact: true }).click();
  await expect(page).toHaveURL(/\?mode=search$/);
  for (const [i, key, ids] of [[1, '0-100000', [1]], [2, '100000-300000', [2, 3]], [3, '300000-500000', [3, 4]], [4, '500000-', [5]]]) {
    await page.locator('input[name=price]').nth(i).check();
    await expect(page).toHaveURL(new RegExp('price=' + key + '$'));
    await expect(titles).toHaveText(ids.map(id => 'Book ' + id));
  }
});

test('S01 • browse and paginate before search, then unlock filters on the search response', async ({ page }) => {
  const second = await hold(page, url => url.pathname === '/api/products' && url.searchParams.get('page') === '2');
  await page.route('**/api/products?*', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has('q') || params.get('page') === '2') return route.fallback();
    return route.fulfill({ json: { items: [product(1)], page: 1, pageSize: 20, total: 25 } });
  });
  const filters = page.getByRole('complementary', { name: 'Bộ lọc' });
  const searchField = page.getByRole('searchbox');
  await page.goto('/');
  await expect(page.getByTestId('product-card')).toHaveCount(1);
  await expect(filters).toHaveCount(0);
  await page.getByRole('button', { name: /Sau/ }).click();
  const pageTwo = await second.promise;
  expect(new URL(pageTwo.request().url()).searchParams.has('q')).toBe(false);
  await release(page, pageTwo, { items: [product(21)], page: 2, pageSize: 20, total: 25 });
  await expect(page).toHaveURL(/\?page=2$/);
  await expect(filters).toHaveCount(0);

  await searchField.fill('Book');
  await expect(filters).toHaveCount(0);
  const search = await hold(page, url => url.pathname === '/api/products' && url.searchParams.get('q') === 'Book');
  await page.getByRole('button', { name: 'Tìm', exact: true }).click();
  const pending = await search.promise;
  await expect(page).toHaveURL(/mode=search.*q=Book/);
  await expect(filters).toHaveCount(0);
  await release(page, pending, { items: [product(1)], page: 1, pageSize: 20, total: 1 });
  await expect(filters).toBeVisible();
  await expect(page.getByTestId('product-card')).toHaveCount(1);
});

test('S01 • apply and remove filters within the search, and restore a result URL', async ({ page }) => {
  await page.route('**/api/products?*', route => {
    const params = new URL(route.request().url()).searchParams;
    const filtered = params.has('category') || params.has('minPrice') || params.has('maxPrice');
    const items = filtered ? [] : [product(1)];
    return route.fulfill({ json: { items, page: Number(params.get('page')), pageSize: 20, total: filtered ? 0 : 25 } });
  });
  const filters = page.getByRole('complementary', { name: 'Bộ lọc' });
  const searchField = page.getByRole('searchbox');
  await page.goto('/?mode=search&q=Book&sort=price-asc&page=2');
  await filters.getByRole('button', { name: 'Sách', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Không tìm thấy sản phẩm phù hợp' })).toBeVisible();
  const priceRequest = page.waitForRequest(req => req.url().includes('/api/products?') && new URL(req.url()).searchParams.has('maxPrice'));
  await filters.getByRole('radio', { name: /Dưới/ }).check();
  const query = new URL((await priceRequest).url()).searchParams;
  expect(Object.fromEntries(query)).toMatchObject({ q: 'Book', page: '1', sort: 'price-asc', category: 'BOOK', maxPrice: '99999' });
  await page.getByRole('button', { name: 'Bỏ lọc Sách' }).click();
  await expect(page).toHaveURL(/price=0-100000/);
  await expect(page).not.toHaveURL(/category=/);
  await filters.getByRole('button', { name: 'Bỏ lọc', exact: true }).click();
  await expect(page).toHaveURL(/mode=search.*q=Book.*sort=price-asc$/);
  await expect(page.getByTestId('product-card')).toHaveCount(1);
  await filters.getByRole('button', { name: 'Sách', exact: true }).click();
  await expect(page).toHaveURL(/category=BOOK/);
  await searchField.fill('Writer');
  await page.getByRole('button', { name: 'Tìm', exact: true }).click();
  await expect(page).toHaveURL(/mode=search.*q=Writer$/);
  await page.goBack();
  await page.reload();
  await expect(searchField).toHaveValue('Book');
  await expect(filters.getByRole('button', { name: 'Sách', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('S01 • a mobile deep link cannot filter without a search, and shortcuts start UC02', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const initial = page.waitForRequest('**/api/products?*');
  await page.goto('/?category=BOOK&price=0-100000');
  const params = new URL((await initial).url()).searchParams;
  for (const key of ['q', 'category', 'minPrice', 'maxPrice']) expect(params.has(key)).toBe(false);
  const toggle = page.getByRole('button', { name: 'Bộ lọc', exact: true });
  await expect(toggle).toHaveCount(0);
  await page.getByRole('button', { name: 'Tìm sách', exact: true }).click();
  await expect(page).toHaveURL(/mode=search/);
  await expect(page.getByRole('searchbox')).toHaveValue('Sách');
  await expect(page).not.toHaveURL(/category=|price=/);
  await toggle.click();
  await expect(page.getByRole('complementary', { name: 'Bộ lọc' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Danh mục ở chân trang' }).getByRole('link', { name: 'CD', exact: true }).click();
  await expect(page).toHaveURL(/mode=search.*q=CD$/);
  await expect(page.getByRole('searchbox')).toHaveValue('CD');
});

test('F03 • reject invalid cart edits locally, defer in-range stock checks to API', async ({ page }) => {
  const sent = [];
  await page.route('**/api/cart/items/1', route => {
    const q = route.request().postDataJSON().quantity;
    sent.push(q);
    return q > 10 ? route.fulfill({ status: 409, json: { message: 'Chỉ còn 10 sản phẩm.' } })
      : route.fulfill({ json: cart(line(1, q), line(2, 1)) });
  });
  await page.goto('/cart');
  const input = qty(page, 1);
  for (const value of ['100', '0', '-1', '1.5', '']) {
    await input.fill(value);
    await input.press('Tab');
    await painted(page);
    expect(sent).toEqual([]);
    await expect(input).toHaveValue('2');
    await expect(page.locator('.toast--error').last()).toContainText(/1.*10/);
  }
  await input.fill('50');
  await input.press('Tab');
  await expect(page.getByText('Chỉ còn 10 sản phẩm.')).toBeVisible();
  await expect(input).toHaveValue('2');
  await input.fill('3');
  await input.press('Tab');
  await expect(input).toHaveValue('3');
  expect(sent).toEqual([50, 3]);
});

test('F03 • S01 and S02 still clamp to available stock', async ({ page }) => {
  await page.goto('/');
  const field = qty(page, 1);
  await field.fill('100');
  await field.press('Tab');
  await expect(field).toHaveValue('10');
  await open(page, 1);
  const detailQty = dialog(page).getByRole('spinbutton');
  await detailQty.fill('100');
  await detailQty.press('Tab');
  await expect(detailQty).toHaveValue('10');
});

for (const status of [200, 404]) {
  test('F01 • stale detail ' + status + ' cannot replace or close the next dialog', async ({ page }) => {
    const first = await hold(page, '**/api/products/1');
    const added = [];
    await page.route('**/api/cart/items', route => {
      added.push(route.request().postDataJSON());
      return route.fulfill({ json: cart(line(2, 1)) });
    });
    await page.goto('/');
    await open(page, 1);
    const route = await first.promise;
    if (status === 200) await page.keyboard.press('Escape'); else await page.mouse.click(4, 4);
    await expect(dialog(page)).toBeHidden();
    await open(page, 2);
    await expect(dialog(page)).toContainText('Details 2');
    await release(page, route, status === 200 ? product(1) : { message: 'Stale 404' }, status);
    await expect(dialog(page)).toContainText('Details 2', { timeout: 1200 });
    await expect(page.getByText('Stale 404')).toHaveCount(0);
    await add(page).click();
    await expect(dialog(page)).toBeHidden();
    expect(added).toEqual([{ productId: 2, quantity: 1 }]);
  });
}

test('F01 • closing a pending detail suppresses its error even without reopening', async ({ page }) => {
  const first = await hold(page, '**/api/products/1');
  await page.goto('/');
  await open(page, 1);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await release(page, await first.promise, { message: 'Stale 404' }, 404);
  await expect(page.getByText('Stale 404')).toHaveCount(0);
});

test('F01 • late add updates the badge without closing the next product', async ({ page }) => {
  const first = await hold(page, '**/api/cart/items');
  await page.goto('/');
  await open(page, 1);
  await add(page).click();
  const route = await first.promise;
  await dialog(page).getByRole('button', { name: 'Đóng' }).click();
  await open(page, 2);
  await expect(dialog(page)).toContainText('Details 2');
  await release(page, route, cart(line(1, 3), line(2, 1)), 201);
  await expect(count(page)).toHaveText('4');
  await expect(dialog(page)).toBeVisible({ timeout: 1200 });
  await expect(add(page)).toBeEnabled();
});

for (const second of ['PATCH', 'DELETE', 'PATCH after error']) {
  test('F02 • queue writes across rows, including ' + second, async ({ page }) => {
    const fails = second.endsWith('error'), removes = second === 'DELETE';
    const first = await hold(page, '**/api/cart/items/1');
    const next = await hold(page, '**/api/cart/items/2');
    const sent = [];
    const a = line(1, fails ? 2 : 1);
    const result = removes ? cart(a) : cart(a, line(2, 2));
    page.on('request', r => { if (r.url().includes('/cart/items/')) sent.push(r.method()); });
    await page.goto('/cart');
    await rows(page).first().getByRole('button', { name: /Giảm/ }).click();
    const one = await first.promise;
    expect(one.request().postDataJSON()).toEqual({ quantity: 1 });
    await rows(page).last().getByRole('button', { name: removes ? 'Xóa' : /Tăng/ }).click();
    await painted(page);
    await expect(order(page)).toBeDisabled();
    expect(sent).toEqual(['PATCH']);
    // A failure triggers an authoritative refresh after the second request, not before it.
    if (fails) await page.route('**/api/cart', r => r.fulfill({ json: result }));
    await release(page, one, fails ? { message: 'Edit failed' } : cart(a, line(2, 1)), fails ? 409 : 200);
    const two = await next.promise;
    expect(two.request().method()).toBe(removes ? 'DELETE' : 'PATCH');
    if (!removes) expect(two.request().postDataJSON()).toEqual({ quantity: 2 });
    await expect(order(page)).toBeDisabled();
    await release(page, two, result);
    await expect(order(page)).toBeEnabled();
    await expect(qty(page, 1)).toHaveValue(String(a.quantity));
    if (removes) await expect(rows(page)).toHaveCount(1); else await expect(qty(page, 2)).toHaveValue('2');
    await expect(count(page)).toHaveText(String(result.totalQuantity));
    await expect(page.locator('.totals__grand')).toContainText(result.subtotalExVAT.toLocaleString('en-US') + ' VND');
    if (fails) await expect(page.getByText('Edit failed')).toBeVisible();
  });
}

test('F02 + F08 • GET before POST cannot satisfy the next cart refresh', async ({ page }) => {
  const calls = [];
  page.on('request', r => { if (/\/api\/cart(\/items)?$/.test(r.url())) calls.push(r.method()); });
  const first = await hold(page, '**/api/cart');
  const addRequest = await hold(page, '**/api/cart/items');
  await page.goto('/');
  const old = await first.promise;
  await page.getByRole('button', { name: 'Thêm Book 1 vào giỏ' }).click();
  await page.getByRole('link', { name: 'Giỏ hàng', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Giỏ hàng', exact: true })).toBeVisible();
  expect(calls).toEqual(['GET']);
  await page.route('**/api/cart', r => r.fulfill({ json: cart(line(1, 3)) }));
  await release(page, old, cart(line(1, 2)));
  const post = await addRequest.promise;
  await expect(order(page)).toBeDisabled();
  await release(page, post, cart(line(1, 3)), 201);
  await expect(order(page)).toBeEnabled();
  await expect.poll(() => calls).toEqual(['GET', 'POST', 'GET']);
  await expect(qty(page, 1)).toHaveValue('3');
});

test('F08 • an initial 503 shows one error, retry loads the cart, a real empty cart stays empty', async ({ page }) => {
  let reads = 0;
  await page.route('**/api/cart', r => {
    ++reads;
    return r.fulfill(reads === 1 ? { status: 503, json: { message: 'Cart unavailable' } } : { json: cart(line(1, 2)) });
  });
  await page.goto('/cart');
  const empty = page.getByRole('heading', { name: 'Giỏ hàng đang trống' });
  await expect(page.getByText('Cart unavailable')).toHaveCount(1);
  await painted(page);
  expect(reads).toBe(1);
  await expect(empty).toHaveCount(0);
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await expect(qty(page, 1)).toHaveValue('2');
  expect(reads).toBe(2);
  await page.route('**/api/cart', r => r.fulfill({ json: cart() }));
  await page.reload();
  await expect(empty).toBeVisible();
  await expect(page.getByRole('button', { name: 'Thử lại' })).toHaveCount(0);
});

for (const status of [201, 409]) {
  for (const reopen of [false, true]) {
    test('UC05 • add returns ' + status + ' after Esc' + (reopen ? ' while adding another product' : ''), async ({ page }) => {
      const first = await hold(page, '**/api/cart/items');
      await page.goto('/');
      await expect(count(page)).toHaveText('3');
      await open(page, 1);
      await dialog(page).getByRole('button', { name: /^Tăng / }).click();
      await expect(dialog(page).getByRole('spinbutton')).toHaveValue('2');
      await add(page).click();
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toBeHidden();
      const request = await first.promise;
      expect(request.request().postDataJSON()).toEqual({ productId: 1, quantity: 2 });

      if (reopen) {
        await open(page, 2);
        await add(page).click();
        await expect(dialog(page).getByRole('button', { name: 'Đang thêm…' })).toBeDisabled();
      }
      const next = reopen && await hold(page, '**/api/cart/items');
      const ok = status === 201, message = 'Sản phẩm chỉ còn 2 đơn vị có thể mua.';
      await release(page, request, ok ? cart(line(1, 4), line(2, 1)) : { message }, status);
      const toast = page.locator(ok ? '.toast--success' : '.toast--error');
      await expect(toast).toBeVisible();
      await expect(toast.locator('span')).toHaveText(ok ? 'Đã thêm 2 × “Book 1” vào giỏ.' : message);
      await expect(page.locator('.toast')).toHaveCount(1);
      await expect(count(page)).toHaveText(ok ? '5' : '3');
      if (reopen) {
        await expect(dialog(page)).toContainText('Details 2');
        await expect(dialog(page).getByRole('button', { name: 'Đang thêm…' })).toBeDisabled();
        const second = await next.promise;
        expect(second.request().postDataJSON()).toEqual({ productId: 2, quantity: 1 });
        await release(page, second, cart(line(1, ok ? 4 : 2), line(2, 2)), 201);
        await expect(page.getByText('Đã thêm 1 × “Book 2” vào giỏ.')).toBeVisible();
      }
      await expect(dialog(page)).toBeHidden();
    });
  }
}

test('UC05 • typing a quantity then clicking Add without Tab submits and reports the typed quantity', async ({ page }) => {
  const post = await hold(page, '**/api/cart/items');
  await page.goto('/');
  await open(page, 1);
  const input = dialog(page).getByRole('spinbutton');
  await input.click();
  await input.press('Control+a');
  await input.press('2');
  await expect(input).toHaveValue('2');
  await add(page).click();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  const route = await post.promise;
  expect(route.request().postDataJSON()).toEqual({ productId: 1, quantity: 2 });
  await release(page, route, cart(line(1, 4), line(2, 1)), 201);
  await expect(page.locator('.toast--success span')).toHaveText('Đã thêm 2 × “Book 1” vào giỏ.');
  await expect(count(page)).toHaveText('5');
});
