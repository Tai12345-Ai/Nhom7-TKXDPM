import { Component, computed, input, output } from '@angular/core';

/**
 * Ô chọn số lượng có nút −/+ (dễ dùng hơn ô số trơn, nhất là trên điện thoại).
 * Giá trị luôn được kẹp trong [min, max]; chỉ phát sự kiện khi giá trị thực sự đổi.
 *
 * Lab 11 - Cohesion Functional. Coupling Data: nhận value/min/max, phát số lượng mới.
 */
@Component({
  selector: 'aims-quantity',
  template: `
    <div class="qty" role="group" [attr.aria-label]="label()">
      <button type="button" class="qty__btn" [disabled]="disabled() || value() <= min()" (click)="emit(value() - 1)"
              [attr.aria-label]="'Giảm ' + label().toLowerCase()">−</button>
      <input class="qty__input" type="number" inputmode="numeric" [min]="min()" [max]="ceiling()" [value]="value()"
             [disabled]="disabled()" [attr.aria-label]="label()" (change)="fromInput($event)">
      <button type="button" class="qty__btn" [disabled]="disabled() || value() >= ceiling()" (click)="emit(value() + 1)"
              [attr.aria-label]="'Tăng ' + label().toLowerCase()">+</button>
    </div>`,
})
export class QuantityStepper {
  readonly value = input.required<number>();
  readonly min = input(1);
  readonly max = input(99);
  readonly disabled = input(false);
  readonly label = input('Số lượng');
  readonly changed = output<number>();
  protected readonly ceiling = computed(() => Math.max(this.min(), this.max()));

  protected fromInput(event: Event) {
    const input = event.target as HTMLInputElement;
    const parsed = Math.trunc(Number(input.value));
    const next = Number.isFinite(parsed) ? Math.min(this.ceiling(), Math.max(this.min(), parsed)) : this.value();
    // Ô nhập luôn hiện số đang có hiệu lực: màn hình cha nhận số mới thì value() đổi theo, bị từ chối thì giữ số cũ.
    input.value = String(this.value());
    this.emit(next);
  }

  protected emit(next: number) {
    if (next !== this.value()) this.changed.emit(next);
  }
}
