import type { OKRDocument } from '@clarityokr/contracts';

/**
 * Repository interface for OKR document persistence operations
 */
export interface OKRRepository {
  save(okr: OKRDocument): Promise<void>;
  findById(okrId: string): Promise<OKRDocument | null>;
  findBySessionId(sessionId: string): Promise<OKRDocument[]>;
  getLatestForSession(sessionId: string): Promise<OKRDocument | null>;
}
