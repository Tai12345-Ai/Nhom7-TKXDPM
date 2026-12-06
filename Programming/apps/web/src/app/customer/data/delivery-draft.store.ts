import { Injectable } from '@angular/core';
import { DeliveryInfo } from '../../core/models';

const KEY = 'aims.deliveryDraft';

/**
 * Giữ thông tin giao hàng khách đã nhập khi quay lại sửa giỏ/sửa giao hàng (USA-06, §6 "Back navigation").
 * Lưu sessionStorage nên tải lại trang không mất dữ liệu, đóng tab thì xóa.
 *
 * Lab 11 - Cohesion Functional. Coupling Data: đọc/ghi bản sao DeliveryInfo.
 */
@Injectable({ providedIn: 'root' })
export class DeliveryDraftStore {
  read(): Partial<DeliveryInfo> {
    try { return JSON.parse(sessionStorage.getItem(KEY) ?? '{}'); } catch { return {}; }
  }
  save(info: DeliveryInfo) { sessionStorage.setItem(KEY, JSON.stringify(info)); }
}
