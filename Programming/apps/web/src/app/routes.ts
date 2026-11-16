import { Routes } from '@angular/router';
export const routes: Routes = [
  { path: '', loadComponent: () => import('./catalog.page').then(m => m.CatalogPage), title: 'Khám phá · AIMS' },
  { path: 'cart', loadComponent: () => import('./cart.page').then(m => m.CartPage), title: 'Giỏ hàng · AIMS' },
  { path: 'checkout', loadComponent: () => import('./delivery.page').then(m => m.DeliveryPage), title: 'Giao hàng · AIMS' },
  { path: 'invoices/:id', loadComponent: () => import('./invoice.page').then(m => m.InvoicePage), title: 'Hóa đơn · AIMS' },
  { path: '**', redirectTo: '' },
];
