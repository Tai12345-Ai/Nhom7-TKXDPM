import { InvalidInputException } from '../../exceptions/aims.exceptions';
import { Queryable } from '../../infrastructure/database';
import { ProductInput } from '../product-validation';
import { BookHandler, CDHandler, DVDHandler, MediaTypeHandler, NewspaperHandler } from './media-type-handlers';

/**
 * Design Pattern - Factory Method · vai trò Creator.
 * Quy trình chung (kiểm tra rồi lưu chi tiết) viết một lần ở đây; lớp con chỉ quyết định tạo
 * handler nào qua factory method createHandler().
 */
export abstract class MediaProductCreator {
  /** Factory method. */
  protected abstract createHandler(): MediaTypeHandler;

  validate(input: ProductInput): void {
    this.createHandler().validate(input);
  }
  async save(tx: Queryable, productId: number, input: ProductInput): Promise<void> {
    await this.createHandler().insertDetails(tx, productId, input);
  }
  async remove(tx: Queryable, productId: number): Promise<void> {
    await this.createHandler().deleteDetails(tx, productId);
  }
}

// ConcreteCreator: mỗi loại media một lớp.
export class BookCreator extends MediaProductCreator { protected createHandler() { return new BookHandler(); } }
export class CDCreator extends MediaProductCreator { protected createHandler() { return new CDHandler(); } }
export class DVDCreator extends MediaProductCreator { protected createHandler() { return new DVDHandler(); } }
export class NewspaperCreator extends MediaProductCreator { protected createHandler() { return new NewspaperHandler(); } }

/** Thêm loại media: viết Handler + Creator mới và đăng ký một dòng ở đây; thiếu dòng thì TypeScript báo lỗi. */
const CREATORS: Record<ProductInput['category'], MediaProductCreator> = {
  BOOK: new BookCreator(), CD: new CDCreator(), DVD: new DVDCreator(), NEWSPAPER: new NewspaperCreator(),
};
export function mediaCreatorFor(category: ProductInput['category']): MediaProductCreator {
  // Factory registry boundary: inherited Object keys are not registered ConcreteCreators.
  // Fail with the application error contract instead of returning undefined or a prototype member.
  if (!Object.hasOwn(CREATORS, category)) throw new InvalidInputException('Loại media chưa được đăng ký.');
  return CREATORS[category];
}
