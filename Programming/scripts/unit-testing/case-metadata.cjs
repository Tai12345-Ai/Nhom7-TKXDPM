// Test-plan descriptions of actual automated methods. This file contains no duplicate test implementation.
const fixed = {
  'CAT-01': ['query defaults; mocked repository returns 20 of 24 products; prices are decimal strings', '20 items; pageSize=20; total=24; currentPrice=100000 (number)', 'EP; Use Case', true],
  'CAT-02': ['q=" title "; category=BOOK; minPrice=maxPrice=100000', 'one product; search pattern %title%; inclusive equal-price interval', 'EP; BVA', true],
  'CAT-03': ['minPrice=2; maxPrice=1', 'BadRequestException before repository access', 'BVA', true],
  'CAT-04': ['q=absent; repository total=0 and rows=[]', 'items=[] without error', 'EP', true],
  'CAT-05': ['q=100%_done', 'literal % and _ are escaped in the repository search pattern', 'EP', false],
  'DET-01': ['productId=999; repository returns no active product', 'NotFoundException', 'EP', true],
  'DET-SEC': ['NEWSPAPER; sections=[Culture,Sports]', 'sections=[Culture,Sports]', 'EP; Use Case', false],
  'FX-01': ['amountVnd=225500; quote=undefined; now=1000', 'PAYMENT_CONFIG; no invented exchange rate', 'EP', false],
  'FX-02': ['225500 VND; synthetic rate=25000.00000000; source=SYNTHETIC_TEST_FIXTURE; quotedAt=500; expiry=2000; now=1000', 'providerAmount=9.02 USD; original source retained', 'EP; Use Case', false],
  'FX-03': ['rate=25000 (synthetic); expiry=1000; now=1000', 'expired quote rejected at expiry boundary', 'BVA', false],
  'DEL-O1': ['valid delivery fixture; shippingInstructions omitted', 'DTO validation returns no errors', 'EP', true],
  'DEL-S1': ['phone=0987.654-321; valid other fields; cart double records reads', 'BadRequestException; zero cart reads', 'EP; Use Case', false],
  'DEL-LOC': ['province=Singapore; valid other delivery fields', 'validation error for unsupported province', 'EP', false],
  'MONEY-01': ['lines=(120000,.7kg,1),(85000,.7kg,1); Hà Nội', 'subtotal=205000; VAT=20500; shipping=0; total=225500 VND', 'Use Case; EP', true],
  'MONEY-02': ['price=100000; metro weights=3,3.01,3.5kg; other weights=1.5,1.51kg', 'base fees=22500,26000,26000; 40000,43500 VND under inherited ceil policy', 'BVA', true],
  'MONEY-03': ['subtotal=200000,200001; VAT input=105', 'promotion=0 at 200000; cap=25000 above threshold; inherited VAT rounding gives 11', 'BVA', true],
  'MONEY-04': ['empty lines; negative/fractional/unsafe price; zero/NaN weight; zero quantity; money=9007199254740992', 'invalid/unsafe inputs rejected; money(225500)=225500', 'EP; BVA', true],
  'MONEY-OVERFLOW': ['weight=Number.MAX_VALUE, quantity=2; then unsafe integer quantity at zero price', 'reject non-finite aggregate or unsafe arithmetic; no Infinity totals', 'EP; Error', false],
  'MONEY-STORED': ['stored values="", " ", "0x10", "1e3"', 'all malformed stored values rejected', 'EP', false],
  'ORD-01': ['valid delivery; cart=[]', 'empty-cart error', 'EP; Use Case', true],
  'ORD-02': ['cart line available=false', 'stock ConflictException', 'Decision Table; Use Case', true],
  'ORD-03': ['price=100000; qty=1; weight=1kg; delivery changes Hà Nội to Đà Nẵng', 'fee changes from 22500 to 40000 VND', 'Use Case', true],
  'ORD-04': ['session=session; invoiceId=1; gateway omitted; mocked payment application', 'delegates (session,1,VIETQR); returns PENDING', 'Use Case', false],
  'ORD-05': ['gateway=PAYPAL; mocked application throws payment failed; cart has 1 line', 'error propagated; cart retains 1 line', 'Use Case; Error', false],
  'ORD-06': ['verified invoiceId=1; attemptId=2; one reserved item; mocked transaction client', 'orderId=10; invoice Paid; reservation consumed; INVOICE_EMAIL queued', 'Use Case; Decision Table', false],
  'ORD-07': ['valid delivery except email=""; cart read spy', 'reject before reading cart', 'EP; Use Case', false],
  'CALL-01': ['synthetic inbound Basic credentials; issued AIMS token', 'Bearer token issued; verifyBearer accepts it', 'EP; Use Case', false],
  'CALL-02': ['synthetic inbound username with wrong password', 'authentication rejected', 'EP', false],
  'CALL-03': ['Bearer provider-token, not issued by AIMS', 'authentication rejected', 'EP', false],
  'CALL-09': ['100 VND; AIMS1; account=123; content=canonical; TX1; port outcome=ALREADY_RECORDED', 'error=false; stable receipt reftransactionid=TX1', 'Decision Table; Use Case', false],
  'PP-01': ['USD 9.02; AIMS123; create-request; mock OAuth and CREATED order ORDER1', 'Sandbox-only OAuth/create; PENDING; ORDER1 and approval link; request ID retained', 'Use Case; EP', false],
  'PP-02': ['VND 225500, no conversion quote in provider request', 'UNSUPPORTED_CURRENCY before network I/O', 'EP', false],
  'PP-03': ['expected ORDER1; AIMS123; USD 9.02; MERCHANT1; completed CAPTURE1', 'transaction ID=CAPTURE1; providerOrderId=ORDER1', 'Use Case; Decision Table', false],
  'PP-04': ['capture status=PENDING; otherwise valid fixture', 'PAYMENT_PENDING; cannot return success', 'Decision Table', false],
  'PP-05': ['completed capture amount=9.03 USD; expected 9.02', 'PAYMENT_UNKNOWN; retain discrepancy for reconciliation', 'Decision Table; Error', false],
  'PP-06': ['completed capture payee=ATTACKER; expected MERCHANT1', 'PAYMENT_UNKNOWN; no verified success', 'Decision Table; Error', false],
  'PP-07': ['response order=OTHER; expected ORDER1', 'PAYMENT_UNKNOWN; no verified success', 'Decision Table; Error', false],
  'PP-08': ['CAPTURE1; original USD 9.02; refund-request', 'full refund body={}; capture refund URL; REFUND1', 'Use Case', false],
  'PP-09': ['provider HTTP 422; INSTRUMENT_DECLINED', 'PAYMENT_DECLINED; provider text not exposed', 'EP; Error', false],
  'PP-10': ['network timeout during capture', 'PAYMENT_UNKNOWN; no automatic new capture', 'Error; Use Case', false],
  'PP-11': ['refundId=REFUND1; original USD 9.02; completed refund response', 'GET refunds/REFUND1; state=SUCCESS', 'Use Case', false],
  'PP-12': ['provider HTTP 422; ORDER_ALREADY_CAPTURED', 'PAYMENT_UNKNOWN for read-only reconciliation', 'Decision Table; Error', false],
  'CUD-MISSING': ['valid product fixture except description=""', 'required-field rejection', 'EP', false],
  'CUD-DATE': ['publicationDate=2026-02-30', 'invalid calendar date rejected', 'EP; BVA', false],
  'CUD-AUTHORS': ['BOOK with authors=[]', 'mandatory author list rejected', 'EP', false],
  'CUD-WEIGHT': ['weight=0kg', 'nonpositive physical measure rejected', 'BVA', false],
  'CUD-BATCH': ['create input is [product] array', 'batch add rejected; one product per add/edit', 'EP', false],
  'CUD-DEL': ['IDs=[1,2]; stock quantities=[0,2]', 'deleted=[1]; deactivated=[2]; both operations recorded', 'Decision Table; Use Case', false],
  'CUD-L10': ['10 distinct zero-stock product IDs; quota unused', 'all 10 physically deleted', 'BVA', false],
  'CUD-L11': ['11 distinct product IDs', 'reject before repository I/O', 'BVA', false],
  'CUD-D20': ['usedToday=19; deleting 1 zero-stock product', 'twentieth deletion permitted', 'BVA', false],
  'CUD-D21': ['usedToday=20; deleting 1 product', 'rejected; no product delete issued', 'BVA', false],
  'CUD-STOCK': ['change=+2; reason=" "', 'blank reason rejected before I/O', 'EP', false],
  'CUD-HELD': ['stock=5; held=4; manual change=-2; reason=Damaged', 'conflict; cannot consume held stock', 'Decision Table; BVA', false],
  'CUD-EDIT': ['one existing zero-stock product; title changes Old title to New title; other subtype fields valid', 'productId=1; product updated; EDIT before/after history recorded', 'Use Case; EP', true],
  'CUD-HISTORY': ['productIdSnapshot=1; live productId=NULL; persisted DELETE history', 'historical operation returned after physical deletion', 'Use Case; EP', true],
  'CART-HELD': ['stock=5; availableStockQuantity=1; requested=2', 'available=false', 'Decision Table; Use Case', false],
  'REVIEW-01': ['PRODUCT_MANAGER; page=0', 'invalid page rejected', 'BVA', false],
  'REVIEW-02': ['decision=REJECTED; reason=" "', 'missing rejection reason rejected', 'EP', false],
  'ADMIN-01': ['actor role=PRODUCT_MANAGER; list accounts', 'ForbiddenException', 'Decision Table', false],
  'ADMIN-02': ['actor role=ADMIN; mocked account repository', 'only public account fields selected; no passwordHash', 'Use Case; EP', false],
  'EMAIL-01': ['invoice=1; order=2; 132000 VND; TX1; email=test@example.com; email sender stub', 'invoice and transaction content sent to test@example.com via stub', 'Use Case', false],
  'EMAIL-02': ['PASSWORD_RESET event; synthetic token; user@example.com; email sender stub', 'reset link routed to affected user via stub', 'Use Case', false],
  'EMAIL-REFUND': ['pending full refund; CAPTURE1; USD 9.02; provider stub', 'durable UNKNOWN claim precedes external call, then result saved', 'Use Case; Error', false],
  'AUTH-01': ['same synthetic password hashed twice; correct and incorrect verify inputs', 'distinct salted hashes; correct=true; incorrect=false', 'EP; Use Case', false],
  'AUTH-02': ['stored hash=legacy-invalid-hash', 'verify=false, fail closed', 'EP; Error', false],
  'AUTH-03': ['new password=""', 'policy validation error', 'BVA; EP', false],
  'AUTH-04': ['account BLOCKED; correct-password verification stub', 'login rejected; no session writes', 'Decision Table', false],
  'AUTH-05': ['PRODUCT_MANAGER requests ADMIN permission', 'ForbiddenException', 'Decision Table', false],
  'VQR-01': ['225500 VND; AIMS123; valid token; canonical content=VQR AIMS123; empty creation transactionId', 'PENDING; QR ref=qr-ref; no success transaction ID; qrType=0', 'Use Case; EP', false],
  'VQR-11': ['transport throws network error', 'PAYMENT_UNKNOWN', 'Error', false],
  'VQR-12': ['invoiceId=1; session=session; local record port PENDING', 'local PENDING; zero outbound provider calls', 'Use Case', false],
  'VQR-13': ['token HTTP 401 with sensitive raw provider text', 'PAYMENT_AUTH; no raw secret in error message', 'EP; Error', false],
};
const files = { CAT: 'catalog', DET: 'catalog', FX: 'currency', DEL: 'delivery', MONEY: 'money', ORD: 'place-order', CALL: 'payment-record', PP: 'paypal', CUD: 'product-cud', CART: 'cart', REVIEW: 'order-review', ADMIN: 'order-review', EMAIL: 'outbox', AUTH: 'staff', VQR: 'vietqr' };
function classify(id) {
  if (id.startsWith('CAT-')) return ['ProductSearch', id === 'CAT-01' ? ['UC01'] : id === 'CAT-02' ? ['UC02', 'UC03'] : id === 'CAT-03' ? ['UC03'] : ['UC02'], 0, 'Catalog.list'];
  if (id.startsWith('DET-')) return ['ProductDetail', ['UC04'], 0, 'Catalog.details'];
  if (id.startsWith('CUD-')) return ['ProductCUD', id === 'CUD-HISTORY' ? ['UC13'] : id.includes('STOCK') || id.includes('HELD') ? ['UC12'] : ['UC11'], 1, id === 'CUD-HISTORY' ? 'ProductManager.historyOf' : id === 'CUD-EDIT' ? 'ProductManager.edit' : id.includes('STOCK') || id.includes('HELD') ? 'ProductManager.adjustStock' : id.includes('DEL') || /CUD-(L|D)\d/.test(id) ? 'ProductManager.deleteMany' : 'ProductManager.create'];
  if (id.startsWith('VQR-') || id.startsWith('CALL-')) return ['VietQR', ['UC09'], 2, id === 'VQR-12' ? 'VietQRPaymentService.checkPaymentStatus' : id.startsWith('VQR-') ? 'VietQRPaymentService.generateQRCode' : ['CALL-01', 'CALL-02', 'CALL-03'].includes(id) ? 'VietQRInboundAuth' : 'VietQRCallbackService.transactionSync'];
  if (id.startsWith('PP-') || id.startsWith('FX-')) return ['PayPal', ['PP-08', 'PP-11'].includes(id) ? ['UC18'] : ['UC10'], 3, id.startsWith('FX-') ? 'usdQuote' : ['PP-01', 'PP-02'].includes(id) ? 'PayPalPaymentService.createPayment' : id === 'PP-08' ? 'PayPalPaymentService.refundPayment' : id === 'PP-11' ? 'PayPalPaymentService.readRefundPayment' : 'PayPalPaymentService.capturePayment'];
  if (/^(DEL|MONEY|ORD)-/.test(id)) return ['PlaceOrder', ['UC08'], 4, id.startsWith('DEL-') ? id === 'DEL-S1' ? 'Checkout.quote' : 'DeliveryInput validation' : id.startsWith('MONEY-') ? id === 'MONEY-STORED' ? 'money' : 'calculateTotals' : id === 'ORD-06' ? 'OrderFinalizer.finalizePayment' : ['ORD-04', 'ORD-05'].includes(id) ? 'Checkout.pay' : 'Checkout.quote'];
  if (id.startsWith('CART-')) return ['Cart', id === 'CART-HELD' ? ['UC06'] : ['UC05'], 4, id === 'CART-HELD' ? 'Cart.lines' : 'Cart.set'];
  if (id.startsWith('AUTH-')) return ['StaffAccess', id === 'AUTH-03' ? ['UC23'] : ['UC22'], null, id === 'AUTH-04' ? 'StaffAuth.login' : id === 'AUTH-05' ? 'requireRole' : 'Passwords'];
  if (id.startsWith('ADMIN-')) return ['Administration', ['UC19'], null, 'Administrator.list'];
  if (id.startsWith('REVIEW-')) return ['OrderReview', id === 'REVIEW-01' ? ['UC14'] : ['UC17'], null, id === 'REVIEW-01' ? 'OrderReview.pending' : 'OrderReview.decide'];
  if (id.startsWith('EMAIL-')) return ['Notifications', id === 'EMAIL-02' ? ['UC21'] : id === 'EMAIL-REFUND' ? ['UC18'] : ['UC08'], null, 'OutboxDispatcher.deliver'];
  throw new Error('Unclassified actual test: ' + id);
}
function metadata(result, team) {
  const id = result.id; let entry = fixed[id];
  if (!entry && /^DET-(BOOK|CD|DVD|NEWSPAPER)$/.test(id)) entry = [`category=${id.slice(4)}; subtype/credit repository doubles`, 'subtype fields and all supplied credit names returned; money normalized', 'EP; Use Case', true];
  if (!entry && /^DEL-V/.test(id)) entry = ['phone=' + result.name.split(' accepts ')[1] + '; other delivery fields valid', 'DTO errors=[]', 'EP; BVA', id !== 'DEL-V5'];
  if (!entry && /^DEL-I/.test(id)) entry = ['phone=' + result.name.split(' rejects ')[1] + '; other fields valid', 'phoneNumber validation error', 'EP; BVA', true];
  if (!entry && id.startsWith('DEL-R-')) entry = [id.slice(6) + '="  "; other delivery fields valid', 'required-field error after trimming', 'EP; BVA', true];
  if (!entry && /^CUD-(BOOK|CD|DVD|NEWSPAPER)$/.test(id)) entry = ['valid minimal ' + id.slice(4) + ' fixture; optional subtype fields omitted; multiple authors/artists when relevant', 'created productId=100 and ProductHistory ADD record', 'EP; Use Case', false];
  if (!entry && /^CUD-P/.test(id)) { const price = result.name.match(/price (\d+)/)[1]; entry = [`originalValue=100000; currentPrice=${price}; other product fields valid`, ['59999', '120001'].includes(price) ? 'price rejected before I/O' : 'price accepted', 'BVA', false]; }
  if (!entry && /^CART-/.test(id)) entry = [`id=1; quantity=${id.slice(5)}; increment=true`, 'BadRequestException; zero repository calls', 'EP; BVA', false];
  if (!entry && /^CALL-0[4-8]$/.test(id)) entry = ['valid callback fixture with patch ' + result.name.slice(result.name.indexOf('{')), 'callback rejected; recordSuccessIfNew not called', 'Decision Table', false];
  if (!entry && /^VQR-/.test(id)) entry = ['valid QR fixture with patch ' + result.name.slice(result.name.indexOf('{')), Number(id.slice(4)) < 7 ? 'INVALID_PAYMENT before outbound I/O' : 'INVALID_PAYMENT; mismatching/incomplete provider response rejected', 'EP; BVA; Decision Table', false];
  if (!entry) throw new Error('Missing test-plan fields for actual test ' + id);
  const [suite, useCases, member, unit] = classify(id);
  return { id, name: result.name.slice(id.length + 1), description: 'Kiểm tra hành vi quan sát được của ' + unit + ' theo ' + useCases.join(', ') + '.', unit, input: entry[0], expected: entry[1], actual: result.pass ? 'PASS: các assertions xác nhận ' + entry[1] : 'FAIL: xem Programming/tests/evidence/unit.tap', pass: result.pass ? 'Pass' : 'Fail', technique: entry[2], characterization: entry[3], suite, useCases, owner: member === null ? 'Shared team units' : team[member].name + ' - ' + team[member].studentId, source: 'Programming/apps/api/test/' + files[id.split('-')[0]] + '.test.cjs', durationMs: result.durationMs ?? null };
}
module.exports = { metadata, classify };
