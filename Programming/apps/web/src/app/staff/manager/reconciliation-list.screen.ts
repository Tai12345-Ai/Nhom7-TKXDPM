import { Component, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DateTimePipe, VndPipe } from '../../core/format';
import { CaseAction, CaseStatus, ReconciliationCase } from '../../core/models';
import { NoticeService } from '../../core/notice.service';
import { Modal } from '../../ui/modal';
import { Pager } from '../../ui/pager';
import { StatusBadge } from '../../ui/status-badge';
import { ReconciliationClient } from '../data/reconciliation.client';
import { StaffErrors } from '../staff-access';

/** Lý do mở hồ sơ → điều nhân viên cần biết. */
const REASONS: Record<string, string | undefined> = {
  FINALIZATION_FAILED: 'Đã nhận tiền nhưng không đủ hàng để tạo đơn',
  BANK_REFUND_REQUIRED: 'Đơn VietQR bị từ chối, cần chuyển khoản hoàn tiền',
  REFUND_FAILED: 'PayPal từ chối hoàn tiền', REFUND_UNKNOWN: 'Chưa rõ PayPal đã hoàn tiền hay chưa',
  UNRESOLVED_CAPTURE: 'Sau 24 giờ vẫn chưa rõ PayPal đã thu tiền hay chưa',
  UNVERIFIED_PROVIDER_RESPONSE: 'Kết quả PayPal trả về không khớp giao dịch',
  UNKNOWN_REFERENCE: 'Có tiền vào nhưng không tìm thấy giao dịch tương ứng',
  CONFLICTING_PAYMENT: 'Hóa đơn đã trả rồi lại nhận thêm một khoản nữa',
  INVALID_OR_LATE_PAYMENT: 'Tiền về muộn, sai số tiền hoặc sai thông tin', CALLBACK_MISMATCH: 'Thông báo từ VietQR không khớp giao dịch',
};
const ACTIONS: Record<CaseAction, { label: string; help: string; note: string }> = {
  CREATE_ORDER: { label: 'Tạo đơn hàng', help: 'Trừ tồn kho và tạo đơn chờ xử lý như bình thường. Chỉ làm được khi kho đã đủ hàng.', note: 'Ghi chú (không bắt buộc)' },
  REFUND_PAYPAL: { label: 'Hoàn tiền PayPal', help: 'Hệ thống gửi lệnh hoàn toàn bộ số tiền qua PayPal và tự thử lại nếu PayPal đang bận.', note: 'Ghi chú (không bắt buộc)' },
  MANUAL_REFUND: { label: 'Ghi nhận đã hoàn tiền', help: 'Dùng sau khi bạn đã tự chuyển tiền trả khách. Hệ thống không chuyển tiền thay bạn, chỉ ghi nhận, gửi email cho khách và ngừng hoàn qua PayPal.', note: 'Mã giao dịch chuyển khoản hoàn tiền' },
  NO_ACTION: { label: 'Khép hồ sơ', help: 'Không trả tiền, không tạo đơn. Dùng khi đã kiểm tra và không có khoản tiền nào cần xử lý.', note: 'Lý do khép hồ sơ' },
};
const RESOLUTIONS: Record<string, string | undefined> = {
  ORDER_CREATED: 'Đã tạo đơn hàng', PAYPAL_REFUNDED: 'Đã hoàn tiền PayPal', MANUAL_REFUND: 'Đã hoàn tiền thủ công', NO_ACTION: 'Khép, không xử lý thêm',
};

/**
 * ReconciliationListScreen: các khoản tiền hệ thống không tự kết luận được (BR hoàn tiền/đối soát của UC09, UC10, UC18).
 * Product Manager xem bằng chứng rồi tạo đơn, hoàn tiền hoặc khép hồ sơ; máy chủ quyết định cách nào còn hợp lệ.
 *
 * Lab 11 - Cohesion Communicational: mọi thao tác trên cùng danh sách hồ sơ đối soát.
 * Lab 11 - Coupling Data: caseId, cách xử lý và ghi chú → ReconciliationClient.
 */
@Component({
  selector: 'aims-reconciliation-list',
  imports: [FormsModule, RouterLink, Modal, Pager, StatusBadge, VndPipe, DateTimePipe],
  template: `
    <header class="page-head page-head--row">
      <div>
        <h1>Đối soát thanh toán</h1>
        <p class="muted">Những khoản tiền cần bạn quyết định: đã nhận tiền mà thiếu hàng, hoàn tiền lỗi, tiền về sai hoặc về muộn.</p>
      </div>
      <button type="button" class="btn btn--ghost" [disabled]="loading()" (click)="showPage(page())">↻ Tải lại</button>
    </header>
    <div class="card">
      <div class="table-toolbar"><div class="chips" role="group" aria-label="Lọc hồ sơ">
        <button type="button" class="chip" [class.is-on]="status() === 'OPEN'" [attr.aria-pressed]="status() === 'OPEN'" (click)="applyStatus('OPEN')">Chưa xử lý</button>
        <button type="button" class="chip" [class.is-on]="status() === 'RESOLVED'" [attr.aria-pressed]="status() === 'RESOLVED'" (click)="applyStatus('RESOLVED')">Đã xử lý</button>
      </div></div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Hồ sơ</th><th>Vấn đề</th><th>Khách hàng</th><th class="num">Số tiền</th><th>{{ status() === 'OPEN' ? '' : 'Kết quả' }}</th></tr></thead>
          <tbody>
            @for (c of cases(); track c.caseId) {
              <tr>
                <td><span class="mono">#{{ c.caseId }}</span><br><span class="caption">{{ c.createdAt | dateTime }}</span></td>
                <td><strong>{{ reasons[c.reason] ?? c.reason }}</strong><br>
                  <span class="caption">{{ c.gateway === 'PAYPAL' ? 'PayPal' : 'VietQR' }}
                    @if (c.invoiceId) { · hóa đơn #{{ c.invoiceId }} }
                    @if (c.orderId) { · <a [routerLink]="['/staff/orders', c.orderId]">đơn #{{ c.orderId }}</a> }
                    @if (c.paymentReference) { · <span class="mono">{{ c.paymentReference }}</span> }</span></td>
                <td>@if (c.receiverName) { {{ c.receiverName }}<br><span class="caption">{{ c.phoneNumber }} · {{ c.email }}</span> } @else { <span class="muted">Chưa xác định</span> }</td>
                <td class="num">@if (c.amountVnd !== null) { {{ c.amountVnd | vnd }} } @else { — }
                  @if (c.currency === 'USD') { <br><span class="caption">{{ c.providerAmount }} USD</span> }</td>
                @if (c.status === 'OPEN') {
                  <td class="col-actions">
                    @if (c.refundStatus === 'PENDING') { <aims-status status="PENDING" scope="REFUND" /> }
                    <button type="button" class="btn btn--secondary btn--sm" (click)="open(c)">Xử lý…</button>
                  </td>
                } @else {
                  <td>{{ resolutions[c.resolution ?? ''] ?? 'Hệ thống tự khép' }}<br>
                    <span class="caption">{{ c.resolvedAt | dateTime }}@if (c.resolvedBy) { · {{ c.resolvedBy }} }@if (c.resolutionNote) { · {{ c.resolutionNote }} }</span></td>
                }
              </tr>
            } @empty { <tr><td colspan="5" class="table__empty">{{ loading() ? 'Đang tải…' : status() === 'OPEN' ? 'Không có khoản tiền nào cần xử lý.' : 'Chưa có hồ sơ đã xử lý.' }}</td></tr> }
          </tbody>
        </table>
      </div>
      <aims-pager [page]="page()" [total]="total()" [pageSize]="20" [busy]="loading()" unit="hồ sơ" (go)="showPage($event)" />
    </div>

    <aims-modal [heading]="'Xử lý hồ sơ #' + (selected()?.caseId ?? '')" eyebrow="ĐỐI SOÁT" size="md" [dirty]="!!note.trim()">
      @if (selected(); as c) {
        <p><strong>{{ reasons[c.reason] ?? c.reason }}</strong></p>
        <form id="case-form" class="form" (ngSubmit)="submit()">
          <fieldset class="field">
            <legend>Cách xử lý</legend>
            @for (a of c.actions; track a) {
              <label class="radio-card"><input type="radio" name="action" [value]="a" [ngModel]="action()" (ngModelChange)="action.set($event)">
                <span><strong>{{ actions[a].label }}</strong><br><span class="caption">{{ actions[a].help }}</span></span></label>
            }
          </fieldset>
          @if (c.refundStatus === 'UNKNOWN' && c.actions.includes('REFUND_PAYPAL') && !c.actions.includes('MANUAL_REFUND')) {
            <p class="callout callout--warning">PayPal chưa cho biết đã hoàn tiền hay chưa, nên chưa thể ghi nhận hoàn thủ công. Hãy chọn Hoàn tiền PayPal để hỏi lại; PayPal không hoàn hai lần cho cùng một lệnh.</p>
          }
          @if (action(); as a) {
            <div class="field">
              <label for="case-note">{{ actions[a].note }} @if (noteRequired()) { <span class="req">*</span> }</label>
              <input id="case-note" name="note" maxlength="255" [(ngModel)]="note" autocomplete="off">
            </div>
          }
        </form>
        <details>
          <summary>Dữ liệu cổng thanh toán gửi về</summary>
          <pre class="evidence">{{ evidence(c) }}</pre>
        </details>
      }
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="dialog().requestClose()">Hủy</button>
        <button type="submit" form="case-form" class="btn btn--primary" [disabled]="busy() || !action() || (noteRequired() && !note.trim())">{{ busy() ? 'Đang xử lý…' : 'Xác nhận' }}</button>
      </div>
    </aims-modal>`,
})
export class ReconciliationListScreen {
  private readonly client = inject(ReconciliationClient);
  private readonly errors = inject(StaffErrors);
  private readonly notices = inject(NoticeService);
  protected readonly dialog = viewChild.required(Modal);
  protected readonly reasons = REASONS;
  protected readonly actions = ACTIONS;
  protected readonly resolutions = RESOLUTIONS;
  protected readonly cases = signal<ReconciliationCase[]>([]);
  protected readonly status = signal<CaseStatus>('OPEN');
  protected readonly page = signal(1);
  protected readonly total = signal(0);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly selected = signal<ReconciliationCase | null>(null);
  protected readonly action = signal<CaseAction | null>(null);
  protected note = '';

  constructor() { void this.showPage(1); }

  protected noteRequired() { return this.action() === 'MANUAL_REFUND' || this.action() === 'NO_ACTION'; }
  protected evidence(c: ReconciliationCase) { return JSON.stringify(c.financialEvidence, null, 2); }
  applyStatus(status: CaseStatus) { this.status.set(status); this.cases.set([]); void this.showPage(1); }

  open(item: ReconciliationCase) {
    this.selected.set(item);
    this.action.set(null);
    this.note = '';
    this.dialog().open();
  }

  async showPage(page: number) {
    const status = this.status();
    this.loading.set(true);
    try {
      const result = await this.client.listCases(status, page);
      if (status !== this.status()) return;
      this.page.set(page);
      this.cases.set(result.items);
      this.total.set(result.total ?? result.items.length);
    } catch (error) {
      this.errors.handle(error);
    } finally {
      if (status === this.status()) this.loading.set(false);
    }
  }

  async submit() {
    const item = this.selected(), action = this.action();
    if (!item || !action || this.busy() || (this.noteRequired() && !this.note.trim())) return;
    this.busy.set(true);
    try {
      const result = await this.client.resolve(item.caseId, action, this.note.trim());
      if (result.status === 'PENDING') this.notices.info('PayPal đang xử lý hoàn tiền. Hồ sơ tự khép khi hoàn xong.');
      else this.notices.success(result.orderId ? `Đã tạo đơn #${result.orderId}.` : `Đã xử lý hồ sơ #${item.caseId}.`);
      this.dialog().close();
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.busy.set(false);
      await this.showPage(this.page());
    }
  }
}
