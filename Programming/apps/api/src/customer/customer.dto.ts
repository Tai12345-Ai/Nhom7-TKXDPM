import { Transform, Type } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { DELIVERY_LOCATIONS } from '../entities/delivery-locations';
import type { CatalogCriteria } from './product-catalog.controller';
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
// SRS UC08 Table 7: exactly ten digits, leading zero, at most one separator type.
export const PHONE_PATTERN = /^(?=(?:[ .-]*\d){10}$)0\d*(?:([ .-])\d+(?:\1\d+)*)?$/;
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. sort là khóa tra bảng SORTS trong ProductCatalogController (không rẽ nhánh luồng xử lý).
 * - Data. ProductCatalogApi nhận DTO và ProductCatalogController dùng bộ lọc, trang, sort và sample tương ứng.
 * - External. NestJS dùng class-validator/class-transformer để kiểm tra và chuyển kiểu tham số.
 *
 * Cohesion - Functional. Ràng buộc duy nhất cho yêu cầu tìm và phân trang danh mục.
 */
export class CatalogQuery implements CatalogCriteria {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['BOOK', 'CD', 'DVD', 'NEWSPAPER']) category?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000_000) minPrice?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000_000) maxPrice?: number;
  @IsOptional() @IsIn(['random', 'price-asc', 'price-desc', 'title']) sort: string = 'random';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10000) page: number = 1;
  @IsOptional() @IsString() @Length(1, 64) sample: string = 'aims';
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. CartApi lấy đủ productId và quantity từ DTO.
 * - External. class-validator thực thi ràng buộc số nguyên và khoảng.
 *
 * Cohesion - Functional. Ràng buộc productId và số lượng của yêu cầu thêm hàng.
 */
export class AddItem { @IsInt() @Min(1) productId!: number; @IsInt() @Min(1) @Max(99) quantity!: number; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. CartApi lấy quantity. Mã sản phẩm đến từ route.
 * - External. class-validator thực thi ràng buộc số nguyên và khoảng.
 *
 * Cohesion - Functional. Ràng buộc số lượng mới khi cập nhật dòng giỏ.
 */
export class UpdateItem { @IsInt() @Min(1) @Max(99) quantity!: number; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. CheckoutApi và PlaceOrderController dùng các trường giao hàng. Quy tắc PHONE_PATTERN, trim và
 *   DELIVERY_LOCATIONS giới hạn giá trị.
 * - External. Các decorator dựa trên class-validator và class-transformer.
 *
 * Cohesion - Functional. Kiểm tra và chuẩn hóa dữ liệu đầu vào của biểu mẫu giao hàng.
 */
export class DeliveryInput {
  @Transform(trim) @IsString() @Length(1, 100) receiverName!: string;
  @Transform(trim) @IsString() @Matches(PHONE_PATTERN, { message: 'Số điện thoại không đúng định dạng.' }) @MaxLength(20) phoneNumber!: string;
  @Transform(trim) @IsString() @IsIn(DELIVERY_LOCATIONS, { message: 'Tỉnh/thành phải thuộc danh sách giao hàng được hỗ trợ.' }) province!: string;
  @Transform(trim) @IsString() @Length(1, 255) address!: string;
  @Transform(trim) @IsEmail() @MaxLength(254) email!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) shippingInstructions?: string;
}
/** Lab 11 - Coupling Data / Cohesion Functional: tỉnh/thành để tính phí giao khi biểu mẫu chưa điền xong. */
export class DeliveryFeeQuery {
  @Transform(trim) @IsString() @IsIn(DELIVERY_LOCATIONS, { message: 'Tỉnh/thành phải thuộc danh sách giao hàng được hỗ trợ.' }) province!: string;
}
