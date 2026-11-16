import { Transform, Type } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
export class CatalogQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['BOOK', 'CD', 'DVD', 'NEWSPAPER']) category?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000_000) minPrice?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000_000) maxPrice?: number;
  @IsOptional() @IsIn(['random', 'price-asc', 'price-desc', 'title']) sort: string = 'random';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10000) page: number = 1;
  @IsOptional() @IsString() @Length(1, 64) sample: string = 'aims';
}
export class AddItem { @IsInt() @Min(1) productId!: number; @IsInt() @Min(1) @Max(99) quantity!: number; }
export class UpdateItem { @IsInt() @Min(1) @Max(99) quantity!: number; }
export class DeliveryInput {
  @Transform(trim) @IsString() @Length(1, 100) receiverName!: string;
  @Transform(trim) @IsString() @Matches(/^0\d{9}$|^0\d{1,3}([ .-])\d+(?:\1\d+)*$/, { message: 'Số điện thoại không đúng định dạng.' }) @MaxLength(20) phoneNumber!: string;
  @Transform(trim) @IsString() @Length(1, 100) province!: string;
  @Transform(trim) @IsString() @Length(1, 255) address!: string;
  @Transform(trim) @IsEmail() @MaxLength(254) email!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) shippingInstructions?: string;
}
