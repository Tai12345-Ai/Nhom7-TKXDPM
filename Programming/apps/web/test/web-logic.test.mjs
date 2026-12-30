// Unit test phần logic thuần của web (không dựng giao diện). esbuild có sẵn cùng Angular CLI.
import '@angular/compiler';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../src/app/', import.meta.url)).replaceAll('\\', '/');
const bundle = await build({
  stdin: { contents: `export { pageWindow } from '${app}ui/page-window'; export { splitNames } from '${app}ui/form-helpers'; export { formatVnd, formatDateTime } from '${app}core/format';
    export { errorMessage } from '${app}core/http-error'; export { classifyPayment, isReplaced } from '${app}customer/data/pay-order.client'; export { HttpErrorResponse } from '@angular/common/http';`, resolveDir: app, loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', external: ['@angular/*', 'rxjs', 'rxjs/*'], tsconfigRaw: { compilerOptions: { experimentalDecorators: true } },
});
const outfile = new URL('./.bundle.mjs', import.meta.url);
const { writeFile, rm } = await import('node:fs/promises');
await writeFile(outfile, bundle.outputFiles[0].text);
const web = await import(outfile.href).finally(() => rm(outfile));

test('WEB-01 page window stays short and always keeps the first, current and last page', () => {
  assert.deepEqual(web.pageWindow(1, 1), [1]);
  assert.deepEqual(web.pageWindow(3, 7), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(web.pageWindow(6, 20), [1, 2, null, 5, 6, 7, null, 19, 20]);
  assert.deepEqual(web.pageWindow(4, 20), [1, 2, 3, 4, 5, null, 19, 20]);
  for (let page = 1; page <= 50; page++) { const shown = web.pageWindow(page, 50); assert.ok(shown.includes(page) && shown[0] === 1 && shown.at(-1) === 50 && shown.length <= 9); }
});
test('WEB-02 money and date follow the screen standard', () => {
  assert.equal(web.formatVnd('1234567'), '1,234,567 VND');
  assert.equal(web.formatVnd(null), '0 VND');
  assert.equal(web.formatDateTime('2026-01-05'), '05/01/2026');
  assert.equal(web.formatDateTime(null), '—');
});
test('WEB-03 payment is successful only when the invoice is paid and the order exists', () => {
  const status = (invoiceStatus, finalizationState, state) => ({ invoiceStatus, finalizationState, attempt: state ? { state } : null });
  assert.equal(web.classifyPayment(status('PAID', 'COMPLETED', 'SUCCESS')), 'SUCCESS');
  assert.equal(web.classifyPayment(status('PAID', 'NEEDS_REVIEW', 'SUCCESS')), 'NEEDS_REVIEW');
  assert.equal(web.classifyPayment(status('PAID', 'QUEUED', 'SUCCESS')), 'WAITING');
  assert.equal(web.classifyPayment(status('PENDING', 'NOT_STARTED', 'EXPIRED')), 'FAILED');
  assert.equal(web.classifyPayment(status('PENDING', 'NOT_STARTED', 'SUPERSEDED')), 'NOT_STARTED');
  assert.equal(web.classifyPayment(status('PENDING', 'NOT_STARTED', 'UNKNOWN')), 'WAITING');
});
test('WEB-06 a QR screen notices when another payment attempt took over the invoice', () => {
  const status = paymentReference => ({ invoiceStatus: 'PENDING', finalizationState: 'NOT_STARTED', attempt: paymentReference ? { state: 'PENDING', paymentReference } : null });
  assert.equal(web.isReplaced('QR-1', status('QR-1')), false);
  assert.equal(web.isReplaced('QR-1', status('PP-2')), true);
  assert.equal(web.isReplaced('QR-1', status(null)), false);
  assert.equal(web.isReplaced(undefined, status('PP-2')), false);
});
test('WEB-04 server messages are shown; network errors get a Vietnamese sentence', () => {
  assert.equal(web.errorMessage(new web.HttpErrorResponse({ status: 400, error: { message: ['Sai email.', 'Thiếu tên.'] } })), 'Sai email. Thiếu tên.');
  assert.match(web.errorMessage(new web.HttpErrorResponse({ status: 0 })), /Không kết nối được máy chủ/);
  assert.match(web.errorMessage(new web.HttpErrorResponse({ status: 502, error: 'down' })), /Hệ thống đang bận/);
});
test('WEB-05 names are split by line or semicolon, trimmed and de-duplicated', () => {
  assert.deepEqual(web.splitNames(' An ;Bình\nAn\n\n'), ['An', 'Bình']);
});
