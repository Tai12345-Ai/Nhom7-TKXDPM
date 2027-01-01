import { Component, DestroyRef, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DateTimePipe, VndPipe } from '../../core/format';
import { isUnauthorized } from '../../core/http-error';
import { OrderStatus, OrderSummary } from '../../core/models';
import { Pager } from '../../ui/pager';
import { StatusBadge } from '../../ui/status-badge';
import { PendingOrderClient } from '../data/pending-order.client';
import { StaffErrors } from '../staff-access';

const PAGE_SIZE = 30;
const REFRESH_INTERVAL_MS = 5000;
type Filter = OrderStatus | 'ALL';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'PENDING', label: 'Chờ xử lý' }, { key: 'APPROVED', label: 'Đã duyệt' }, { key: 'REJECTED', label: 'Đã từ chối' }, { key: 'ALL', label: 'Tất cả' },
];

/**
 * PendingOrderListScreen (UC14 View Pending Orders): showPage – 30 đơn mỗi trang; mở sẵn đơn chờ xử lý,
 * có thể xem lại đơn đã duyệt hoặc đã từ chối.
 * Lab 11 - Cohesion Functional; Coupling Data (số trang, trạng thái → PendingOrderClient, orderId → route chi tiết).
 */
@Component({
  selector: 'aims-pending-orders',
  host: { '(window:focus)': 'refreshCurrentPage()' },
  imports: [RouterLink, Pager, StatusBadge, VndPipe, DateTimePipe],
  template: `
    <header class="page-head page-head--row">
      <div>
        <h1>{{ filter() === 'PENDING' ? 'Đơn hàng chờ xử lý' : 'Đơn hàng' }}</h1>
        <p class="muted">Đơn đã thanh toán. Mở đơn để kiểm tra, duyệt hoặc từ chối, và xem lại đơn đã xử lý.</p>
      </div>
      <button type="button" class="btn btn--ghost" (click)="showPage(page())" [disabled]="loading()">↻ Tải lại</button>
    </header>
    <div class="card">
      <div class="table-toolbar">
        <div class="chips" role="group" aria-label="Lọc theo trạng thái">
          @for (f of filters; track f.key) {
            <button type="button" class="chip" [class.is-on]="filter() === f.key" [attr.aria-pressed]="filter() === f.key" (click)="applyFilter(f.key)">{{ f.label }}</button>
          }
        </div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Đơn</th><th>Ngày đặt</th><th>Người nhận</th><th>Tỉnh/thành</th><th class="num">Tổng tiền</th><th>Trạng thái</th><th></th></tr></thead>
          <tbody>
            @if (loading()) { <tr><td colspan="7" class="table__empty">Đang tải…</td></tr> }
            @for (o of orders(); track o.orderId) {
              <tr class="is-clickable" [routerLink]="['/staff/orders', o.orderId]">
                <td class="mono">#{{ o.orderId }}</td>
                <td>{{ o.createdAt | dateTime }}</td>
                <td>{{ o.receiverName }}</td>
                <td>{{ o.province }}</td>
                <td class="num">{{ o.totalAmount | vnd }}</td>
                <td><aims-status [status]="o.status" scope="ORDER" /></td>
                <td class="col-actions"><a class="btn btn--secondary btn--sm" [routerLink]="['/staff/orders', o.orderId]">{{ o.status === 'PENDING' ? 'Xem & xử lý →' : 'Xem →' }}</a></td>
              </tr>
            } @empty {
              @if (!loading()) { <tr><td colspan="7" class="table__empty">{{ filter() === 'PENDING' ? 'Không còn đơn nào chờ xử lý.' : 'Chưa có đơn nào ở trạng thái này.' }}</td></tr> }
            }
          </tbody>
        </table>
      </div>
      <aims-pager [page]="page()" [total]="total()" [pageSize]="pageSize" [busy]="loading()" unit="đơn" (go)="showPage($event)" />
    </div>`,
})
export class PendingOrderListScreen {
  private readonly client = inject(PendingOrderClient);
  private readonly errors = inject(StaffErrors);
  private readonly destroyRef = inject(DestroyRef);
  private requestId = 0;
  private requestPending = false;
  protected readonly pageSize = PAGE_SIZE;
  protected readonly orders = signal<OrderSummary[]>([]);
  protected readonly filters = FILTERS;
  protected readonly filter = signal<Filter>('PENDING');
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly loading = signal(true);

  constructor() {
    void this.showPage(1);
    const timer = setInterval(() => this.refreshCurrentPage(), REFRESH_INTERVAL_MS);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  protected refreshCurrentPage(): void {
    if (!this.requestPending) void this.showPage(this.page(), true);
  }

  applyFilter(filter: Filter) { this.filter.set(filter); this.orders.set([]); void this.showPage(1); }

  async showPage(page: number, background = false): Promise<void> {
    const request = ++this.requestId;
    const filter = this.filter();
    this.requestPending = true;
    if (!background) this.loading.set(true);
    try {
      const result = await this.client.listOrders(page, filter);
      if (request !== this.requestId || this.destroyRef.destroyed) return;
      const total = result.total ?? result.items.length;
      const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
      if (result.total !== undefined && page > lastPage) return this.showPage(lastPage, background);
      this.page.set(page);
      this.orders.set(result.items);
      this.total.set(total);
    } catch (error) {
      if (request === this.requestId && !this.destroyRef.destroyed && (!background || isUnauthorized(error))) {
        this.errors.handle(error);
      }
    } finally {
      if (request === this.requestId && !this.destroyRef.destroyed) {
        this.requestPending = false;
        this.loading.set(false);
      }
    }
  }
}
