import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { CaseAction, CaseStatus, Page, ReconciliationCase } from '../../core/models';

/**
 * Proxy phía client của ReconciliationApi: các khoản tiền cần nhân viên quyết định.
 * Lab 11 - Cohesion Functional; Coupling Data (caseId, cách xử lý, ghi chú).
 */
@Injectable({ providedIn: 'root' })
export class ReconciliationClient {
  private readonly http = inject(HttpClient);
  listCases(status: CaseStatus, page: number) {
    return firstValueFrom(this.http.get<Page<ReconciliationCase>>('/api/staff/reconciliation', { params: { status, page } }));
  }
  resolve(caseId: number, action: CaseAction, note: string) {
    return firstValueFrom(this.http.post<{ caseId: number; status: 'RESOLVED' | 'PENDING'; orderId?: number }>(`/api/staff/reconciliation/${caseId}/resolve`, { action, note }));
  }
}
