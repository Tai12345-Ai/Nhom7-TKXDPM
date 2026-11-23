import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Api, message, StaffUser } from './api';
import { Vnd } from './shared';
const subtypeFields: Record<string, { key: string; label: string; type?: string; required?: boolean; options?: string[] }[]> = {
  BOOK: [{ key: 'coverType', label: 'Loại bìa', required: true, options: ['paperback', 'hardcover'] }, { key: 'publisher', label: 'Nhà xuất bản', required: true }, { key: 'publicationDate', label: 'Ngày xuất bản', type: 'date', required: true }, { key: 'numberOfPages', label: 'Số trang', type: 'number' }, { key: 'language', label: 'Ngôn ngữ' }, { key: 'genre', label: 'Thể loại' }],
  CD: [{ key: 'recordLabel', label: 'Hãng thu âm', required: true }, { key: 'genre', label: 'Thể loại', required: true }, { key: 'releaseDate', label: 'Ngày phát hành', type: 'date' }],
  DVD: [{ key: 'discType', label: 'Loại đĩa', required: true, options: ['Blu-ray', 'HD-DVD'] }, { key: 'director', label: 'Đạo diễn', required: true }, { key: 'runtime', label: 'Thời lượng (phút)', type: 'number', required: true }, { key: 'studio', label: 'Hãng phim', required: true }, { key: 'language', label: 'Ngôn ngữ', required: true }, { key: 'subtitles', label: 'Phụ đề', required: true }, { key: 'releaseDate', label: 'Ngày phát hành', type: 'date' }, { key: 'genre', label: 'Thể loại' }],
  NEWSPAPER: [{ key: 'editorInChief', label: 'Tổng biên tập', required: true }, { key: 'publisher', label: 'Nhà xuất bản', required: true }, { key: 'publicationDate', label: 'Ngày xuất bản', type: 'date', required: true }, { key: 'issueNumber', label: 'Số kỳ' }, { key: 'publicationFrequency', label: 'Tần suất xuất bản' }, { key: 'ISSN', label: 'ISSN' }, { key: 'language', label: 'Ngôn ngữ' }],
};
const blankProduct = () => ({ title: '', category: 'BOOK', description: '', height: 0, width: 0, length: 0, weight: 0, barcode: '', originalValue: 0, currentPrice: 0, stockQuantity: 0, details: {} as Record<string, any>, authors: '', artists: '', sections: '', tracks: [{ title: '', length: 0 }] });
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. Api.staff(method,path,body) chọn endpoint theo action. OrderDecision.decision và vai
 *   trò từ API chọn quy trình hoặc nhánh hiển thị.
 * - Stamp. Nhận thực thể sản phẩm/đơn/tài khoản qua response rộng, một số luồng chỉ dùng một phần.
 * - Data. Gửi form, định danh và khối dữ liệu tương ứng qua Api.staff. Dùng message và Vnd để hiển
 *   thị.
 * - External. Dựa vào forms, route, template Angular và đường dẫn REST cho staff/admin.
 *
 * Cohesion - Logical. Gom đăng nhập/reset, quản lý sản phẩm, duyệt đơn và quản trị tài khoản. Role
 * hoặc route quyết định nhóm thao tác.
 */
@Component({ standalone: true, imports: [FormsModule, DatePipe, Vnd], template: `
  <h1>Khu vực nhân viên</h1>
  @if (error()) { <p role="alert" class="alert">{{ error() }}</p> } @if (notice()) { <p role="status" class="panel">{{ notice() }}</p> }
  @if (resetMode) { <form class="panel delivery-form" (ngSubmit)="resetPassword()"><h2>Đặt lại mật khẩu</h2><label>Mật khẩu mới<input type="password" name="resetPassword" [(ngModel)]="newPassword" minlength="12" maxlength="128" required autocomplete="new-password"></label><button [disabled]="busy()">Lưu mật khẩu mới</button></form> }
  @else if (!user()) {
    <form class="panel delivery-form" (ngSubmit)="login()"><h2>Đăng nhập</h2><label>Email<input type="email" name="email" [(ngModel)]="email" required autocomplete="username"></label><label>Mật khẩu<input type="password" name="password" [(ngModel)]="password" required autocomplete="current-password"></label><button [disabled]="busy()">Đăng nhập nhân viên</button></form>
  } @else {
    <section class="panel"><p>{{ user()?.email }} · {{ user()?.roleName }}</p><button class="button secondary" (click)="logout()" [disabled]="busy()">Đăng xuất</button>
      <details><summary>Đổi mật khẩu</summary><form class="delivery-form" (ngSubmit)="changePassword()"><label>Mật khẩu hiện tại<input type="password" name="oldPassword" [(ngModel)]="password" required autocomplete="current-password"></label><label>Mật khẩu mới (12–128 ký tự)<input type="password" name="newPassword" [(ngModel)]="newPassword" required minlength="12" maxlength="128" autocomplete="new-password"></label><button [disabled]="busy()">Đổi mật khẩu</button></form></details>
    </section>
    @if (user()?.roleName === 'PRODUCT_MANAGER') {
      <section class="panel"><h2>Sản phẩm</h2><p>Thêm/sửa một sản phẩm mỗi lần. Xóa tối đa 10 sản phẩm mỗi yêu cầu và 20 sản phẩm/ngày; sản phẩm còn hàng sẽ được ngừng bán.</p>
        <div class="staff-table"><table><thead><tr><th>Chọn</th><th>Mã</th><th>Tên</th><th>Giá</th><th>Tồn kho</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>@for (p of products(); track p.productId) { <tr><td><input type="checkbox" [checked]="selected.has(p.productId)" (change)="select(p.productId, $event)" [attr.aria-label]="'Chọn sản phẩm '+p.productId"></td><td>{{ p.productId }}</td><td>{{ p.title }}</td><td>{{ p.currentPrice | vnd }}</td><td>{{ p.stockQuantity }}</td><td>{{ p.status }}</td><td><button class="text-button" (click)="edit(p.productId)" [disabled]="busy()">Chi tiết / sửa</button><button class="text-button" (click)="history(p.productId)">Lịch sử</button></td></tr> }</tbody></table></div>
        <div class="form-actions"><button class="button secondary" [disabled]="productPage === 1 || busy()" (click)="pageProducts(-1)">Trang trước</button><span>Trang {{ productPage }}</span><button class="button secondary" [disabled]="products().length < 20 || busy()" (click)="pageProducts(1)">Trang sau</button><button [disabled]="!selected.size || selected.size > 10 || busy()" (click)="deleteProducts()">Xóa / ngừng bán đã chọn</button><button class="button secondary" (click)="newProduct()">Thêm sản phẩm mới</button></div>
      </section>
      <form class="panel delivery-form" (ngSubmit)="saveProduct()"><h2>{{ editId ? 'Sửa sản phẩm #'+editId : 'Thêm một sản phẩm' }}</h2><div class="field-grid">
        <label>Tên sản phẩm *<input name="title" [(ngModel)]="draft.title" required maxlength="255"></label><label>Loại media *<select name="category" [(ngModel)]="draft.category" (ngModelChange)="draft.details = {}"><option value="BOOK">Book</option><option value="CD">CD</option><option value="DVD">DVD</option><option value="NEWSPAPER">Newspaper</option></select></label>
        <label>Barcode *<input name="barcode" [(ngModel)]="draft.barcode" required maxlength="50"></label><label>Giá trị gốc chưa VAT *<input type="number" name="originalValue" [(ngModel)]="draft.originalValue" min="1" required></label><label>Giá hiện tại chưa VAT *<input type="number" name="currentPrice" [(ngModel)]="draft.currentPrice" min="0" required></label><label>Tồn kho ban đầu *<input type="number" name="stockQuantity" [(ngModel)]="draft.stockQuantity" min="0" required [readonly]="!!editId"></label>
        <label>Cao (cm) *<input type="number" name="height" [(ngModel)]="draft.height" min="0.001" step="any" required></label><label>Rộng (cm) *<input type="number" name="width" [(ngModel)]="draft.width" min="0.001" step="any" required></label><label>Dài (cm) *<input type="number" name="length" [(ngModel)]="draft.length" min="0.001" step="any" required></label><label>Khối lượng (kg) *<input type="number" name="weight" [(ngModel)]="draft.weight" min="0.001" step="any" required></label></div>
        <label>Mô tả chung *<textarea name="description" [(ngModel)]="draft.description" required></textarea></label><div class="field-grid">
        @for (field of fields(); track field.key) { <label>{{ field.label }} {{ field.required ? '*' : '(tùy chọn)' }}@if (field.options) { <select [attr.aria-label]="field.label + (field.required ? ' *' : ' (tùy chọn)')" [name]="field.key" [(ngModel)]="draft.details[field.key]" [required]="!!field.required"><option value="">Chọn</option>@for (option of field.options; track option) { <option [value]="option">{{ option }}</option> }</select> } @else { <input [name]="field.key" [type]="field.type || 'text'" [(ngModel)]="draft.details[field.key]" [required]="!!field.required" [attr.min]="field.type === 'number' ? 1 : null"> }</label> }</div>
        @if (draft.category === 'BOOK') { <label>Tác giả * (nhiều tên cách nhau bằng dấu chấm phẩy)<input name="authors" [(ngModel)]="draft.authors" required></label> }
        @if (draft.category === 'CD') { <label>Nghệ sĩ * (nhiều tên cách nhau bằng dấu chấm phẩy)<input name="artists" [(ngModel)]="draft.artists" required></label><h3>Danh sách track *</h3>@for (track of draft.tracks; track $index) { <div class="field-grid"><label>Tên track<input [name]="'track-title-'+$index" [(ngModel)]="track.title" required></label><label>Thời lượng (giây)<input type="number" [name]="'track-length-'+$index" [(ngModel)]="track.length" required min="1"></label><button type="button" class="text-button" (click)="draft.tracks.splice($index, 1)">Xóa track</button></div> }<button type="button" class="button secondary" (click)="draft.tracks.push({title:'',length:1})">Thêm track</button> }
        @if (draft.category === 'NEWSPAPER') { <label>Mục báo (tùy chọn, cách nhau bằng dấu chấm phẩy)<input name="sections" [(ngModel)]="draft.sections"></label> }
        <p class="hint">Giá hiện tại phải trong khoảng 60%–120% giá trị gốc. Điều chỉnh tồn kho sau khi tạo cần ghi lý do.</p><button [disabled]="busy()">{{ editId ? 'Lưu chỉnh sửa' : 'Thêm sản phẩm' }}</button>
      </form>
      @if (editId) { <form class="panel delivery-form" (ngSubmit)="adjustStock()"><h2>Điều chỉnh tồn kho #{{ editId }}</h2><label>Số lượng thay đổi (âm để giảm)<input type="number" name="stockChange" [(ngModel)]="stockChange" required></label><label>Lý do *<input name="stockReason" [(ngModel)]="stockReason" required maxlength="255"></label><button [disabled]="busy()">Ghi điều chỉnh</button></form> }
      <section class="panel"><h2>Lịch sử sản phẩm</h2><form class="form-actions" (ngSubmit)="history(historyId)"><label>Mã sản phẩm<input type="number" name="historyId" [(ngModel)]="historyId" min="1" required></label><button [disabled]="busy()">Tra cứu</button></form><p class="hint">Có thể tra cứu mã của sản phẩm đã xóa.</p>@for (row of histories(); track row.historyId) { <p>#{{ row.historyId }} · {{ row.operationType }} · {{ row.changedAt | date:'dd/MM/yyyy HH:mm' }} · Nhân viên #{{ row.userId }}</p> }</section>
      <section class="panel"><h2>Đơn hàng chờ xử lý</h2><button class="button secondary" (click)="loadOrders()">Tải lại</button>@for (order of orders(); track order.orderId) { <p><button class="text-button" (click)="viewOrder(order.orderId)">Đơn #{{ order.orderId }} · {{ order.receiverName }} · {{ order.totalAmount | vnd }}</button></p> }<div class="form-actions"><button class="button secondary" [disabled]="orderPage === 1" (click)="pageOrders(-1)">Trang trước</button><span>Trang {{ orderPage }} · tối đa 30 đơn</span><button class="button secondary" [disabled]="orders().length < 30" (click)="pageOrders(1)">Trang sau</button></div>
        @if (currentOrder(); as order) { <h3>Đơn #{{ order.orderId }} · {{ order.status }}</h3><p>{{ order.delivery.receiverName }} · {{ order.delivery.phoneNumber }} · {{ order.delivery.address }}, {{ order.delivery.province }}</p>@for (item of order.items; track item.invoiceItemId) { <p>{{ item.productTitleSnapshot }} × {{ item.quantity }}</p> }<p>Tổng: {{ order.totalAmount | vnd }} · Giao dịch: {{ order.payment?.providerTransactionId }}</p><label>Lý do từ chối<input [(ngModel)]="rejectionReason" maxlength="255"></label><div class="form-actions"><button [disabled]="busy() || order.status !== 'PENDING'" (click)="decide('APPROVED')">Duyệt đơn</button><button class="button secondary" [disabled]="busy() || order.status !== 'PENDING' || !rejectionReason.trim()" (click)="decide('REJECTED')">Từ chối đơn</button></div> }
      </section>
    } @else {
      <section class="panel"><h2>Tài khoản nhân viên</h2><div class="staff-table"><table><thead><tr><th>Mã</th><th>Email</th><th>Vai trò</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>@for (account of accounts(); track account.userId) { <tr><td>{{ account.userId }}</td><td>{{ account.email }}</td><td>{{ account.roleName }}</td><td>{{ account.status }}</td><td><button class="text-button" (click)="accountDraft = {...account}">Chỉnh sửa</button><button class="text-button" [disabled]="busy()" (click)="triggerReset(account.userId)">Gửi liên kết đặt lại mật khẩu</button></td></tr> }</tbody></table></div></section>
      <form class="panel delivery-form" (ngSubmit)="saveAccount()"><h2>{{ accountDraft.userId ? 'Sửa tài khoản #'+accountDraft.userId : 'Tạo tài khoản' }}</h2><label>Email<input type="email" name="accountEmail" [(ngModel)]="accountDraft.email" required></label>@if (!accountDraft.userId) { <label>Mật khẩu ban đầu (12–128 ký tự)<input type="password" name="accountPassword" [(ngModel)]="accountDraft.password" required minlength="12" maxlength="128" autocomplete="new-password"></label> }<label>Vai trò<select name="accountRole" [(ngModel)]="accountDraft.roleName"><option value="PRODUCT_MANAGER">Product Manager</option><option value="ADMIN">Administrator</option></select></label>@if (accountDraft.userId) { <label>Trạng thái<select name="accountStatus" [(ngModel)]="accountDraft.status"><option value="ACTIVE">Hoạt động / mở khóa</option><option value="BLOCKED">Bị khóa</option><option value="DEACTIVATED">Ngừng hoạt động</option></select></label> }<div class="form-actions"><button [disabled]="busy()">Lưu tài khoản</button><button class="button secondary" type="button" (click)="newAccount()">Tạo tài khoản khác</button></div></form>
    }
  }
` })
export class StaffPage {
  private api = inject(Api); private route = inject(ActivatedRoute);
  user = signal<StaffUser | null>(null); error = signal(''); notice = signal(''); busy = signal(false);
  email = ''; password = ''; newPassword = ''; resetMode = this.route.snapshot.routeConfig?.path === 'staff/reset-password';
  products = signal<any[]>([]); orders = signal<any[]>([]); histories = signal<any[]>([]); accounts = signal<any[]>([]); currentOrder = signal<any>(null);
  selected = new Set<number>(); draft = blankProduct(); editId: number | null = null; stockChange = 1; stockReason = ''; historyId = 1; productPage = 1; orderPage = 1; rejectionReason = '';
  accountDraft: any = { email: '', password: '', roleName: 'PRODUCT_MANAGER', status: 'ACTIVE' };
  constructor() { if (!this.resetMode) void this.api.staff<StaffUser>('GET', 'staff/me').then(user => { this.user.set(user); return this.load(); }).catch(() => {}); }
  fields() { return subtypeFields[this.draft.category]; }
  private async action(work: () => Promise<void>) { if (this.busy()) return; this.busy.set(true); this.error.set(''); this.notice.set(''); try { await work(); } catch (e) { this.error.set(message(e)); } finally { this.busy.set(false); } }
  login() { return this.action(async () => { const user = await this.api.staff<StaffUser>('POST', 'staff/login', { email: this.email, password: this.password }); this.password = ''; this.user.set(user); await this.load(); }); }
  logout() { return this.action(async () => { await this.api.staff('POST', 'staff/logout', {}); this.user.set(null); this.password = ''; }); }
  changePassword() { return this.action(async () => { await this.api.staff('POST', 'staff/change-password', { oldPassword: this.password, newPassword: this.newPassword }); this.password = ''; this.newPassword = ''; this.user.set(null); this.notice.set('Đã đổi mật khẩu. Đăng nhập lại để tiếp tục.'); }); }
  resetPassword() { return this.action(async () => { await this.api.staff('POST', 'staff/reset-password', { token: this.route.snapshot.queryParamMap.get('token'), newPassword: this.newPassword }); this.newPassword = ''; this.notice.set('Đã đặt lại mật khẩu. Bạn có thể đăng nhập tại /staff.'); }); }
  private async load() { if (this.user()?.roleName === 'PRODUCT_MANAGER') await Promise.all([this.loadProducts(), this.loadOrders()]); else await this.loadAccounts(); }
  private async loadProducts() { const result = await this.api.staff<any>('GET', 'staff/products?page=' + this.productPage); this.products.set(result.items); }
  async loadOrders() { try { this.orders.set((await this.api.staff<any>('GET', 'staff/orders?page=' + this.orderPage)).items); } catch (e) { this.error.set(message(e)); } }
  private async loadAccounts() { this.accounts.set(await this.api.staff<any[]>('GET', 'admin/accounts')); }
  pageProducts(delta: number) { this.productPage += delta; return this.action(() => this.loadProducts()); }
  pageOrders(delta: number) { this.orderPage += delta; return this.loadOrders(); }
  select(id: number, event: Event) { if ((event.target as HTMLInputElement).checked) this.selected.add(id); else this.selected.delete(id); }
  newProduct() { this.editId = null; this.draft = blankProduct(); }
  edit(id: number) { return this.action(async () => { const product = await this.api.staff<any>('GET', 'staff/products/' + id); this.editId = id; this.draft = { ...blankProduct(), ...product, details: { ...product.details }, authors: product.authors.join('; '), artists: product.artists.join('; '), sections: product.sections.join('; ') }; }); }
  saveProduct() { return this.action(async () => {
    const split = (s: string) => s.split(';').map(x => x.trim()).filter(Boolean);
    // Public detail responses include read-only identity fields; submit only editable subtype attributes.
    const allowed = new Set(this.fields().map(f => f.key));
    const details = Object.fromEntries(Object.entries(this.draft.details).filter(([key, v]) => allowed.has(key) && v !== '' && v !== null && v !== undefined));
    const body = { ...this.draft, details, authors: split(this.draft.authors), artists: split(this.draft.artists), sections: split(this.draft.sections) };
    await this.api.staff(this.editId ? 'PUT' : 'POST', 'staff/products' + (this.editId ? '/' + this.editId : ''), body); this.notice.set('Đã lưu sản phẩm.'); await this.loadProducts();
  }); }
  deleteProducts() { return this.action(async () => { await this.api.staff('DELETE', 'staff/products', { ids: [...this.selected] }); this.selected.clear(); this.notice.set('Đã xử lý yêu cầu xóa/ngừng bán.'); await this.loadProducts(); }); }
  adjustStock() { return this.action(async () => { await this.api.staff('PATCH', `staff/products/${this.editId}/stock`, { change: this.stockChange, reason: this.stockReason }); this.stockReason = ''; await this.loadProducts(); this.notice.set('Đã ghi điều chỉnh tồn kho. Tải lại chi tiết trước khi sửa sản phẩm.'); }); }
  history(id: number) { return this.action(async () => { this.historyId = id; this.histories.set(await this.api.staff<any[]>('GET', `staff/products/${id}/history`)); }); }
  viewOrder(id: number) { return this.action(async () => { this.currentOrder.set(await this.api.staff('GET', 'staff/orders/' + id)); this.rejectionReason = ''; }); }
  decide(decision: string) { return this.action(async () => { const id = this.currentOrder().orderId; await this.api.staff('POST', `staff/orders/${id}/decision`, { decision, reason: this.rejectionReason }); this.currentOrder.set(await this.api.staff('GET', 'staff/orders/' + id)); await this.loadOrders(); this.notice.set('Đã ghi quyết định; thông báo và hoàn tiền PayPal (nếu cần) được đưa vào hàng đợi xử lý.'); }); }
  newAccount() { this.accountDraft = { email: '', password: '', roleName: 'PRODUCT_MANAGER', status: 'ACTIVE' }; }
  saveAccount() { return this.action(async () => { const a = this.accountDraft; await this.api.staff(a.userId ? 'PATCH' : 'POST', 'admin/accounts' + (a.userId ? '/' + a.userId : ''), a.userId ? { email: a.email, roleName: a.roleName, status: a.status } : { email: a.email, password: a.password, roleName: a.roleName }); this.newAccount(); await this.loadAccounts(); this.notice.set('Đã lưu tài khoản.'); }); }
  triggerReset(id: number) { return this.action(async () => { await this.api.staff('POST', `admin/accounts/${id}/reset-password`, {}); this.notice.set('Đã xếp lịch gửi liên kết đặt lại mật khẩu cho người dùng.'); }); }
}
