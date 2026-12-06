import { Component, computed, input } from '@angular/core';
import { CategoryPipe } from '../core/format';
import { MediaCategory } from '../core/models';

export type CoverSize = 'xs' | 'sm' | 'md' | 'lg' | 'bare';

/**
 * Bìa sản phẩm vẽ bằng CSS theo hình dạng thật của từng loại media (CSDL không lưu ảnh):
 * sách có gáy và mép giấy, CD là hộp nhựa với đĩa ló ra, DVD là hộp phim, báo có măng-sét và cột chữ.
 * Màu bìa được chọn ổn định theo tiêu đề nên mỗi sản phẩm có diện mạo riêng.
 *
 * - md / lg: có "bục trưng bày" phía sau như ảnh sản phẩm của trang thương mại điện tử.
 * - sm / xs: chỉ có vật thể, dùng trong giỏ hàng và danh sách.
 * - bare: chỉ có vật thể, kích thước do phần tử cha quyết định (kệ trưng bày trên trang chủ).
 *
 * Lab 11 - Cohesion Functional: chỉ hiển thị bìa. Coupling Data: nhận title, category, size.
 */
@Component({
  selector: 'aims-cover',
  imports: [CategoryPipe],
  template: `
    <div [class]="'cover cover--' + size()" [attr.data-category]="category()" [attr.data-tone]="tone()" [attr.data-long]="isLong() || null" aria-hidden="true">
      @switch (category()) {
        @case ('CD') {
          <div class="media media--cd">
            <span class="media__disc"></span>
            <span class="media__art"><span class="media__title">{{ title() }}</span></span>
          </div>
        }
        @case ('DVD') {
          <div class="media media--dvd">
            <span class="media__band">DVD</span>
            <span class="media__title">{{ title() }}</span>
          </div>
        }
        @case ('NEWSPAPER') {
          <div class="media media--news">
            <span class="media__mast">{{ title() }}</span>
            <span class="media__cols"></span>
          </div>
        }
        @default {
          <div class="media media--book">
            <span class="media__title">{{ title() }}</span>
            <span class="media__kind">{{ category() | category }}</span>
          </div>
        }
      }
    </div>`,
})
export class ProductCover {
  readonly title = input.required<string>();
  readonly category = input.required<MediaCategory>();
  readonly size = input<CoverSize>('md');
  /** Tiêu đề dài (hoặc có từ dài) dùng cỡ chữ nhỏ hơn để không phải ngắt giữa từ. */
  protected readonly isLong = computed(() => this.title().length > 22 || this.title().split(/\s+/).some(w => w.length > 9));
  /** 0–4: chọn bảng màu bìa ổn định theo tiêu đề. */
  protected readonly tone = computed(() => [...this.title()].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 5);
}
