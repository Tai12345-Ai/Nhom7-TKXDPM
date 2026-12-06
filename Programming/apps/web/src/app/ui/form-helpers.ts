import { ElementRef } from '@angular/core';
import { AbstractControl } from '@angular/forms';

/**
 * Tiện ích biểu mẫu dùng chung (ScreenStandardization §6: "focus the first invalid field after submission").
 *
 * Lab 11 - Cohesion Functional; Coupling Data (nhận control/phần tử form).
 */
export function showError(control: AbstractControl | null | undefined): boolean {
  return !!control && control.invalid && (control.touched || control.dirty);
}

export function focusFirstInvalid(form: ElementRef<HTMLElement> | HTMLElement | undefined) {
  const root = form instanceof ElementRef ? form.nativeElement : form;
  setTimeout(() => root?.querySelector<HTMLElement>('.ng-invalid:not(form):not(fieldset):not([formgroupname])')?.focus());
}

/** Tách danh sách tên nhập bằng dấu chấm phẩy hoặc xuống dòng. */
export function splitNames(text: string): string[] {
  return [...new Set(text.split(/[;\n]/).map(name => name.trim()).filter(Boolean))];
}
