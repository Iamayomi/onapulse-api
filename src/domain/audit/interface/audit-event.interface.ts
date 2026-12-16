import { AuditAction, AuditResourceType } from "@/common";

/**
 * Persistence-backed audit event fields. Mirrors `audit-event.entity.ts`.
 */
export interface AuditEventProps {
  id?: string;
  organization_id?: string | null;
  actor_user_id?: string | null;
  action: AuditAction | string;
  resource_type?: AuditResourceType | string | null;
  resource_id?: string | null;
  metadata?: Record<string, unknown>;
  request_id?: string | null;
  created_at: Date;
}

/**
 * Public audit event representation returned by the API.
 */
export interface AuditEventData {
  id: string;
  organizationId: string | null;
  actorUserId: string | null;
  action: AuditAction | string;
  resourceType: AuditResourceType | string | null;
  resourceId: string | null;
  metadata: Record<string, unknown>;
  requestId: string | null;
  createdAt: Date;
}

/**
 * Input accepted when recording an audit event. `metadata` is filtered through
 * an allow-list so secrets never reach the audit trail.
 */
export interface RecordAuditEventInput {
  organization_id?: string | null;
  actor_user_id?: string | null;
  action: AuditAction | string;
  resource_type?: AuditResourceType | string | null;
  resource_id?: string | null;
  metadata?: Record<string, unknown>;
  request_id?: string | null;
}
