import { Routes } from '@angular/router';
import { requireRole, staffHome } from './staff/staff-access';

/**
 * Bảng định tuyến theo ScreenTransitionDiagram (S01–S10) và các boundary nhân viên trong PackageBoundaries.
 * Hộp thoại (S02, S08, S10, *Dialog) không phải route – chúng là trạng thái của màn hình cha (§2 "State rule").
 * Mỗi màn hình được tải lười (lazy) để trang khách hàng không phải tải mã của khu nhân viên.
 */
export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./customer/customer-layout').then(m => m.CustomerLayout),
    children: [
      { path: '', title: 'Sản phẩm · AIMS', loadComponent: () => import('./customer/customer-home.page').then(m => m.CustomerHomePage) },
      { path: 'cart', title: 'Giỏ hàng · AIMS', loadComponent: () => import('./customer/checkout/cart.screen').then(m => m.CartScreen) },
      { path: 'checkout/delivery', title: 'Giao hàng · AIMS', loadComponent: () => import('./customer/checkout/delivery-info.form').then(m => m.DeliveryInfoForm) },
      { path: 'checkout/invoices/:id', title: 'Hóa đơn · AIMS', loadComponent: () => import('./customer/checkout/invoice.screen').then(m => m.InvoiceScreen) },
      { path: 'checkout/invoices/:id/vietqr', title: 'Thanh toán VietQR · AIMS', loadComponent: () => import('./customer/payment/qr-payment.screen').then(m => m.QRPaymentScreen) },
      { path: 'checkout/invoices/:id/paypal', title: 'Thanh toán PayPal · AIMS', loadComponent: () => import('./customer/payment/paypal-redirect.screen').then(m => m.PayPalRedirectScreen) },
      { path: 'checkout/invoices/:id/complete', title: 'Đặt hàng thành công · AIMS', loadComponent: () => import('./customer/payment/successful-order.screen').then(m => m.SuccessfulOrderScreen) },
      { path: 'payment-return', title: 'Xác nhận PayPal · AIMS', loadComponent: () => import('./customer/payment/paypal-redirect.screen').then(m => m.PayPalReturnScreen) },
      // Đường dẫn cũ vẫn hoạt động.
      { path: 'checkout', pathMatch: 'full', redirectTo: 'checkout/delivery' },
      { path: 'invoices/:id', redirectTo: 'checkout/invoices/:id' },
    ],
  },
  { path: 'staff/login', title: 'Đăng nhập nhân viên · AIMS', loadComponent: () => import('./staff/login.screen').then(m => m.LoginScreen) },
  { path: 'staff/reset-password', title: 'Đặt lại mật khẩu · AIMS', loadComponent: () => import('./staff/login.screen').then(m => m.ResetPasswordScreen) },
  { path: 'staff/change-password', title: 'Đổi mật khẩu ban đầu · AIMS', loadComponent: () => import('./staff/staff-notice.screens').then(m => m.TemporaryPasswordScreen) },
  { path: 'staff/unavailable', title: 'Mất kết nối · AIMS', loadComponent: () => import('./staff/staff-notice.screens').then(m => m.StaffUnavailableScreen) },
  {
    path: 'staff',
    loadComponent: () => import('./staff/staff-shell').then(m => m.StaffShell),
    children: [
      { path: '', pathMatch: 'full', canActivate: [staffHome], children: [] },
      { path: 'orders', title: 'Đơn hàng · AIMS', canActivate: [requireRole('PRODUCT_MANAGER')], loadComponent: () => import('./staff/manager/pending-order-list.screen').then(m => m.PendingOrderListScreen) },
      { path: 'orders/:id', title: 'Chi tiết đơn · AIMS', canActivate: [requireRole('PRODUCT_MANAGER')], loadComponent: () => import('./staff/manager/order-detail.screen').then(m => m.OrderDetailScreen) },
      { path: 'reconciliation', title: 'Đối soát thanh toán · AIMS', canActivate: [requireRole('PRODUCT_MANAGER')], loadComponent: () => import('./staff/manager/reconciliation-list.screen').then(m => m.ReconciliationListScreen) },
      { path: 'products', title: 'Sản phẩm · AIMS', canActivate: [requireRole('PRODUCT_MANAGER')], loadComponent: () => import('./staff/manager/product-list.screen').then(m => m.ProductListScreen) },
      { path: 'history', title: 'Lịch sử sản phẩm · AIMS', canActivate: [requireRole('PRODUCT_MANAGER')], loadComponent: () => import('./staff/manager/product-history.screen').then(m => m.ProductHistoryScreen) },
      { path: 'accounts', title: 'Tài khoản · AIMS', canActivate: [requireRole('ADMIN')], loadComponent: () => import('./staff/admin/user-list.screen').then(m => m.UserListScreen) },
      { path: 'audit-log', title: 'Nhật ký thao tác · AIMS', canActivate: [requireRole('ADMIN')], loadComponent: () => import('./staff/admin/audit-log.screen').then(m => m.AuditLogScreen) },
    ],
  },
  { path: '**', redirectTo: '' },
];
