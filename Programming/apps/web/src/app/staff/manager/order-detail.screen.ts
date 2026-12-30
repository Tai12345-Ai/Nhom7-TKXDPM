import { Component, inject, signal, viewChild } from '@angular/core';
import { Icon } from '../../ui/icon';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DateTimePipe, VndPipe } from '../../core/format';
import { EmailState, OrderDetails } from '../../core/models';
import { NoticeService } from '../../core/notice.service';
import { Modal } from '../../ui/modal';
import { StatusBadge } from '../../ui/status-badge';
import { PendingOrderClient } from '../data/pending-order.client';
import { StaffErrors } from '../staff-access';

const REJECT_REASONS = ['Hết hàng trong lúc khách thanh toán', 'Không giao được tới địa chỉ', 'Thông tin người nhận không hợp lệ'];

/**
 * OrderDetailScreen (UC15 View Order Details, UC16 Approve, UC17 Reject; UC18 Refund được kích hoạt tự động
 * khi từ chối đơn đã trả bằng PayPal): requestApprove / requestReject(reason).
 * Khách hàng nhận email thông báo quyết định.
 *
 * Lab 11 - Cohesion Functional: xem và ra quyết định cho một đơn. Coupling Data: orderId, reason.
 */
@Component({
  selector: 'aims-order-detail',
  imports: [Icon, RouterLink, FormsModule, Modal, StatusBadge, VndPipe, DateTimePipe],
  template: `
    <a routerLink="/staff/orders" class="back-link"><aims-icon name="back" [size]="18" /> Danh sách đơn hàng</a>
    @if (loading()) {
      <div class="card skeleton-block" role="status">Đang tải đơn hàng…</div>
    } @else if (order(); as o) {
      <header class="page-head page-head--row">
        <div>
          <h1>Đơn hàng <span class="mono">#{{ o.orderId }}</span></h1>
          <p class="muted">Đặt lúc {{ o.createdAt | dateTime }} · hóa đơn #{{ o.invoiceId }}</p>
        </div>
        <aims-status [status]="o.status" scope="ORDER" />
      </header>

      @if (o.status === 'REJECTED') {
        <div class="callout callout--danger">Đã từ chối lúc {{ o.reviewedAt | dateTime }}. Lý do: {{ o.rejectionReason }}
          @if (o.refund) {
            <div style="margin-top: 0.5rem;">Hoàn tiền PayPal: <aims-status [status]="o.refund.status" scope="REFUND" />
              @if ((o.refund.status === 'FAILED' || o.refund.status === 'UNKNOWN') && o.bankRefund?.resolution !== 'MANUAL_REFUND') {
                <button type="button" class="btn btn--secondary btn--sm" style="margin-left: 0.75rem;" [disabled]="busy()" (click)="requestRetryRefund()">Thử hoàn tiền lại</button>
              }
            </div>
          }
          @if (o.bankRefund; as refund) {
            <div style="margin-top: 0.5rem;">
              @if (refund.status === 'OPEN') {
                <strong>Chưa hoàn tiền cho khách.</strong> Đơn trả bằng VietQR nên bạn cần chuyển khoản lại rồi ghi mã giao dịch ở
                <a routerLink="/staff/reconciliation">Đối soát thanh toán</a> (hồ sơ #{{ refund.caseId }}).
              } @else if (refund.resolution === 'MANUAL_REFUND') { Đã chuyển khoản hoàn tiền: {{ refund.resolutionNote }} }
              @else { Hồ sơ hoàn tiền đã khép, không chuyển khoản: {{ refund.resolutionNote }} }
            </div>
          }
          <div style="margin-top: 0.5rem;">{{ emailLabel(o.decisionEmailState) }}</div>
        </div>
      }
      @if (o.status === 'APPROVED') { <div class="callout callout--success">Đã duyệt lúc {{ o.reviewedAt | dateTime }}. {{ emailLabel(o.decisionEmailState) }}</div> }

      <div class="split">
        <div class="stack">
          <section class="card">
            <h2>Sản phẩm</h2>
            <table class="table">
              <thead><tr><th>Sản phẩm</th><th class="num">Đơn giá</th><th class="num">SL</th><th class="num">Thành tiền</th></tr></thead>
              <tbody>
                @for (item of o.items; track item.invoiceItemId) {
                  <tr><td>{{ item.productTitleSnapshot }} <span class="caption mono">#{{ item.productIdSnapshot }}</span></td>
                    <td class="num">{{ item.unitPriceExVAT | vnd }}</td><td class="num">{{ item.quantity }}</td><td class="num">{{ item.lineAmount | vnd }}</td></tr>
                }
              </tbody>
            </table>
          </section>
          <section class="card">
            <h2>Giao hàng</h2>
            <dl class="spec-list">
              <div><dt>Người nhận</dt><dd>{{ o.delivery.receiverName }}</dd></div>
              <div><dt>Điện thoại</dt><dd class="mono">{{ o.delivery.phoneNumber }}</dd></div>
              <div><dt>Email</dt><dd>{{ o.delivery.email }}</dd></div>
              <div><dt>Địa chỉ</dt><dd>{{ o.delivery.address }}, {{ o.delivery.province }}</dd></div>
              @if (o.delivery.shippingInstructions) { <div><dt>Ghi chú</dt><dd>{{ o.delivery.shippingInstructions }}</dd></div> }
            </dl>
          </section>
        </div>
        <aside class="card summary">
          <h2>Thanh toán</h2>
          <dl class="spec-list">
            <div><dt>Tổng tiền</dt><dd><strong>{{ o.totalAmount | vnd }}</strong></dd></div>
            @if (o.payment; as p) {
              <div><dt>Phương thức</dt><dd>{{ p.gateway === 'PAYPAL' ? 'PayPal' : 'VietQR' }}</dd></div>
              <div><dt>Mã giao dịch</dt><dd class="mono">{{ p.providerTransactionId }}</dd></div>
              @if (p.currency === 'USD') { <div><dt>Số tiền PayPal</dt><dd>{{ p.providerAmount }} USD</dd></div> }
            }
          </dl>
          @if (o.status === 'PENDING') {
            <div class="decision">
              <button type="button" class="btn btn--primary btn--block" [disabled]="busy()" (click)="requestApprove()"><aims-icon name="check" [size]="18" /> Duyệt đơn</button>
              <button type="button" class="btn btn--danger-outline btn--block" [disabled]="busy()" (click)="rejectDialog().open()"><aims-icon name="close" [size]="18" /> Từ chối đơn…</button>
              <p class="caption">Khách hàng sẽ nhận email về quyết định.
                @if (o.payment?.gateway === 'PAYPAL') { Từ chối đơn PayPal sẽ <strong>hoàn tiền toàn bộ</strong> tự động. }
                @else { Từ chối đơn VietQR sẽ mở một hồ sơ Đối soát để bạn chuyển khoản hoàn tiền cho khách. }
              </p>
            </div>
          }
        </aside>
      </div>

      <aims-modal heading="Từ chối đơn hàng" [eyebrow]="'ĐƠN #' + o.orderId" size="sm" [dirty]="!!reason.trim()">
        <form id="reject-form" class="form" (ngSubmit)="requestReject(reason)">
          <div class="field">
            <label for="reject-reason">Lý do từ chối <span class="req">*</span></label>
            <textarea id="reject-reason" name="reason" rows="3" maxlength="255" [(ngModel)]="reason" required placeholder="Lý do sẽ được gửi cho khách hàng"></textarea>
          </div>
          <div class="chips">@for (r of reasons; track r) { <button type="button" class="chip" (click)="reason = r">{{ r }}</button> }</div>
          @if (o.payment?.gateway === 'PAYPAL') { <p class="callout callout--warning">Hệ thống sẽ hoàn {{ o.payment?.providerAmount }} USD qua PayPal.</p> }
        </form>
        <div modal-actions>
          <button type="button" class="btn btn--ghost" (click)="rejectDialog().requestClose()">Hủy</button>
          <button type="submit" form="reject-form" class="btn btn--danger" [disabled]="busy() || !reason.trim()">Xác nhận từ chối</button>
        </div>
      </aims-modal>
    }`,
})
export class OrderDetailScreen {
  private readonly client = inject(PendingOrderClient);
  private readonly errors = inject(StaffErrors);
  private readonly notices = inject(NoticeService);
  private readonly router = inject(Router);
  protected readonly rejectDialog = viewChild.required(Modal);
  private readonly orderId = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));
  protected readonly reasons = REJECT_REASONS;
  protected readonly order = signal<OrderDetails | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected reason = '';

  constructor() { void this.load(); }

  /** Trạng thái thật của email báo quyết định cho khách, không giả định đã gửi. */
  protected emailLabel(state: EmailState) {
    return { SENT: 'Khách hàng đã được báo qua email.', FAILED: 'Email báo khách chưa gửi được, hệ thống sẽ tự gửi lại.',
      ABANDONED: 'Không gửi được email cho khách. Hãy gọi điện báo khách.' }[state as string] ?? 'Email báo khách đang chờ gửi.';
  }

  async requestApprove() {
    await this.decide(() => this.client.approveOrder(this.orderId), `Đã duyệt đơn #${this.orderId}.`);
  }

  async requestReject(reason: string) {
    if (!reason.trim()) return;
    await this.decide(() => this.client.rejectOrder(this.orderId, reason.trim()), `Đã từ chối đơn #${this.orderId}.`);
    this.rejectDialog().close();
  }

  async requestRetryRefund() {
    this.busy.set(true);
    try {
      const { status } = await this.client.retryRefund(this.orderId);
      if (status === 'SUCCESS') this.notices.success(`Đã hoàn tiền thành công cho đơn #${this.orderId}.`);
      else this.notices.info('PayPal đang xử lý hoàn tiền. Hệ thống tự kiểm tra lại, bạn tải lại trang sau ít phút.');
    } catch (error) {
      this.errors.handle(error);
    } finally {
      await this.load();
      this.busy.set(false);
    }
  }

  private async decide(action: () => Promise<unknown>, success: string) {
    this.busy.set(true);
    try {
      await action();
      this.notices.success(success + ' Khách hàng sẽ nhận email thông báo.');
      void this.router.navigate(['/staff/orders']);
    } catch (error) {
      this.errors.handle(error);
      await this.load();
    } finally {
      this.busy.set(false);
    }
  }

  private async load() {
    try { this.order.set(await this.client.viewOrderDetails(this.orderId)); }
    catch (error) { this.errors.handle(error); }
    finally { this.loading.set(false); }
  }
}
