import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

/** Tên trường hiển thị cho người dùng; trường không có trong bảng dùng cách gọi chung. */
const LABELS: Record<string, string> = {
  q: 'Từ khóa', category: 'Loại sản phẩm', minPrice: 'Giá từ', maxPrice: 'Giá đến', sort: 'Cách sắp xếp', page: 'Trang', sample: 'Mã trộn danh mục',
  productId: 'Mã sản phẩm', quantity: 'Số lượng', receiverName: 'Họ và tên người nhận', phoneNumber: 'Số điện thoại', province: 'Tỉnh/thành phố',
  address: 'Địa chỉ', email: 'Email', shippingInstructions: 'Ghi chú giao hàng', password: 'Mật khẩu', oldPassword: 'Mật khẩu hiện tại',
  newPassword: 'Mật khẩu mới', token: 'Mã đặt lại mật khẩu', roleName: 'Vai trò', ids: 'Danh sách sản phẩm', change: 'Số lượng điều chỉnh',
  reason: 'Lý do', note: 'Ghi chú', action: 'Cách xử lý', providerOrderId: 'Mã giao dịch PayPal', state: 'Mã xác nhận PayPal',
};
const TEXTS: Record<string, (label: string) => string> = {
  isEmail: l => `${l} không đúng định dạng.`, isInt: l => `${l} phải là số nguyên.`, isIn: l => `${l} không nằm trong các giá trị cho phép.`,
  isString: l => `${l} không hợp lệ.`, isArray: l => `${l} phải là một danh sách.`, arrayUnique: l => `${l} không được trùng nhau.`,
  arrayMinSize: l => `${l} chưa có mục nào.`, whitelistValidation: () => 'Yêu cầu có trường dữ liệu không được hỗ trợ.',
};

/** Giữ các câu tiếng Việt viết sẵn trong DTO; câu mặc định tiếng Anh của class-validator được dịch theo loại ràng buộc và giới hạn số trong câu. */
export function validationMessages(errors: ValidationError[]): string[] {
  return [...new Set(errors.flatMap(error => {
    const label = LABELS[error.property] ?? 'Dữ liệu';
    const entries = Object.entries(error.constraints ?? {});
    // Sai kiểu thì các ràng buộc còn lại (độ dài, khoảng) không còn ý nghĩa.
    const typed = entries.filter(([rule]) => ['isInt', 'isString', 'isEmail', 'whitelistValidation'].includes(rule));
    const own = (typed.length ? typed.slice(0, 1) : entries).map(([rule, message]) => {
      if (!/^(property |each value in )?[A-Za-z]+ (must|should|has)/.test(message) && !message.startsWith('property ')) return message;
      if (TEXTS[rule]) return TEXTS[rule](label);
      const limits = message.match(/\d+/g);
      if (rule === 'min') return `${label} không được nhỏ hơn ${limits?.[0]}.`;
      if (rule === 'max') return `${label} không được lớn hơn ${limits?.[0]}.`;
      if (rule === 'arrayMaxSize') return `${label} tối đa ${limits?.[0]} mục.`;
      if (rule === 'maxLength') return `${label} tối đa ${limits?.[0]} ký tự.`;
      if (rule === 'isLength') return error.value === '' || error.value === undefined ? `${label} không được để trống.` : `${label} có độ dài không hợp lệ.`;
      return `${label} không hợp lệ.`;
    });
    return [...own, ...validationMessages(error.children ?? [])];
  }))];
}
export const validationException = (errors: ValidationError[]) => new BadRequestException({ statusCode: 400, message: validationMessages(errors) });
