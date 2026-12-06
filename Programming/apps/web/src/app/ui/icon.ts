import { Component, computed, input } from '@angular/core';

/** Bộ icon nét (24×24) dùng chung; thay cho emoji để hiển thị đồng nhất trên mọi hệ điều hành. */
const PATHS = {
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4.2-4.2',
  cart: 'M3 4h2.2l2.3 10.6a1.6 1.6 0 0 0 1.6 1.3h8.3a1.6 1.6 0 0 0 1.6-1.2L21 8H6.1M8.5 20a1 1 0 1 0 2 0a1 1 0 1 0-2 0M16.5 20a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
  truck: 'M2.5 6.5h11v9.5h-11zM13.5 9.5h4.3l3.2 3.4V16h-7.5M5 17.5a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M15.6 17.5a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM14 19.5h1.5M19.5 14v1.5',
  user: 'M12 12a4 4 0 1 0 0-8a4 4 0 1 0 0 8M4.5 20c.6-3.4 3.7-5.5 7.5-5.5s6.9 2.1 7.5 5.5',
  back: 'M14.5 6l-6 6l6 6',
  next: 'M9.5 6l6 6l-6 6',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M12 5.5v13M5.5 12h13',
  shield: 'M12 3.5l7 2.8v5.4c0 4.3-3 7.6-7 8.8c-4-1.2-7-4.5-7-8.8V6.3zM9 12l2.2 2.2L15.5 10',
} as const;
export type IconName = keyof typeof PATHS;

@Component({
  selector: 'aims-icon',
  host: { class: 'icon', 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 24 24" [attr.width]="size()" [attr.height]="size()" fill="none" stroke="currentColor"
         stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path [attr.d]="d()" /></svg>`,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(20);
  protected readonly d = computed(() => PATHS[this.name()]);
}
