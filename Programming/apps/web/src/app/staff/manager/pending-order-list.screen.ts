import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DateTimePipe, VndPipe } from '../../core/format';
import { OrderSummary } from '../../core/models';
import { PendingOrderClient } from '../data/pending-order.client';
import { StaffErrors } from '../staff-access';

const PAGE_SIZE = 30;

/**
 * PendingOrderListScreen (UC14 View Pending Orders): showPage – 30 đơn mỗi trang, cũ nhất trước.
 * Lab 11 - Cohesion Functional; Coupling Data (số trang → PendingOrderClient, orderId → route chi tiết).
 */
@Component({
  selector: 'aims-pending-orders',
  imports: [RouterLink, VndPipe, DateTimePipe],
  template: `
    <header class="page-head page-head--row">
      <div>
        <h1>Đơn hàng chờ xử lý</h1>
        <p class="muted">Đơn đã thanh toán, đang chờ duyệt. Mở đơn để kiểm tra rồi duyệt hoặc từ chối.</p>
      </div>
      <button type="button" class="btn btn--ghost" (click)="showPage(page())" [disabled]="loading()">↻ Tải lại</button>
    </header>
    <div class="card">
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Đơn</th><th>Ngày đặt</th><th>Người nhận</th><th>Tỉnh/thành</th><th class="num">Tổng tiền</th><th></th></tr></thead>
          <tbody>
            @if (loading()) { <tr><td colspan="6" class="table__empty">Đang tải…</td></tr> }
            @for (o of orders(); track o.orderId) {
              <tr class="is-clickable" [routerLink]="['/staff/orders', o.orderId]">
                <td class="mono">#{{ o.orderId }}</td>
                <td>{{ o.createdAt | dateTime }}</td>
                <td>{{ o.receiverName }}</td>
                <td>{{ o.province }}</td>
                <td class="num">{{ o.totalAmount | vnd }}</td>
                <td class="col-actions"><a class="btn btn--secondary btn--sm" [routerLink]="['/staff/orders', o.orderId]">Xem &amp; xử lý →</a></td>
              </tr>
            } @empty {
              @if (!loading()) { <tr><td colspan="6" class="table__empty">🎉 Không còn đơn nào chờ xử lý.</td></tr> }
            }
          </tbody>
        </table>
      </div>
      <nav class="pager" aria-label="Phân trang đơn hàng">
        <button type="button" class="btn btn--ghost btn--sm" [disabled]="page() === 1 || loading()" (click)="showPage(page() - 1)">‹ Trước</button>
        <span>Trang {{ page() }} · tối đa {{ pageSize }} đơn/trang</span>
        <button type="button" class="btn btn--ghost btn--sm" [disabled]="orders().length < pageSize || loading()" (click)="showPage(page() + 1)">Sau ›</button>
      </nav>
    </div>`,
})
export class PendingOrderListScreen {
  private readonly client = inject(PendingOrderClient);
  private readonly errors = inject(StaffErrors);
  protected readonly pageSize = PAGE_SIZE;
  protected readonly orders = signal<OrderSummary[]>([]);
  protected readonly page = signal(1);
  protected readonly loading = signal(true);

  constructor() { void this.showPage(1); }

  async showPage(page: number) {
    this.loading.set(true);
    try {
      const result = await this.client.listPendingOrders(page);
      this.page.set(page);
      this.orders.set(result.items);
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.loading.set(false);
    }
  }
}
