import { Injectable, signal } from '@angular/core';

export type NoticeTone = 'success' | 'error' | 'info';
export interface Notice { id: number; text: string; tone: NoticeTone }

/**
 * Thông báo nổi (toast) dùng chung cho mọi màn hình.
 *
 * Lab 11 - Cohesion Functional: chỉ quản lý hàng đợi thông báo.
 * Lab 11 - Coupling Data: nhận văn bản + sắc thái; màn hình không biết toast được vẽ thế nào.
 * Design principle - SRP: tách khỏi service gọi API (trước đây Api.setNotice gộp chung).
 */
@Injectable({ providedIn: 'root' })
export class NoticeService {
  private next = 1;
  private readonly state = signal<Notice[]>([]);
  readonly notices = this.state.asReadonly();

  success(text: string) { this.push(text, 'success'); }
  error(text: string) { this.push(text, 'error'); }
  info(text: string) { this.push(text, 'info'); }

  dismiss(id: number) { this.state.update(list => list.filter(n => n.id !== id)); }

  private push(text: string, tone: NoticeTone) {
    const id = this.next++;
    this.state.update(list => [...list.slice(-2), { id, text, tone }]);
    setTimeout(() => this.dismiss(id), tone === 'error' ? 7000 : 4000);
  }
}
