import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { AuditEventRepository } from "@/infrastructure/database/audit-event/audit-event.repository";
import { AuditEvent } from "./entities/audit-event.entity";
import { RecordAuditEventInput } from "./interface/audit-event.interface";

/**
 * RecordAuditEventService
 * Writes allow-listed audit events for security-sensitive operations.
 *
 * Failure policy: a failed audit write is logged and swallowed so it cannot
 * break the user-facing operation. In production this log should be alerted on,
 * because a gap in the audit trail is a compliance incident.
 */
@Injectable()
export class RecordAuditEventService {
  private readonly logger = new StructuredLogger(RecordAuditEventService.name);

  /** Keys that must never reach the audit trail. */
  private static readonly SENSITIVE_KEY =
    /(pass(word)?|secret|token|credential|connection|api[-_]?key|authorization)/i;

  /** Maximum length kept for a single metadata string value. */
  private static readonly MAX_VALUE_LENGTH = 500;

  constructor(private readonly auditEventRepository: AuditEventRepository) {}

  async record(input: RecordAuditEventInput): Promise<void> {
    try {
      const event = AuditEvent.create({
        organization_id: input.organization_id ?? null,
        actor_user_id: input.actor_user_id ?? null,
        action: input.action,
        resource_type: input.resource_type ?? null,
        resource_id: input.resource_id ?? null,
        metadata: this.sanitize(input.metadata),
        request_id: input.request_id ?? null,
      });

      await this.auditEventRepository.record(event);
    } catch (error) {
      this.logger.error("Failed to record audit event", error, {
        action: input.action,
        organization_id: input.organization_id,
      });
    }
  }

  /**
   * Drop secret-looking keys and truncate long values.
   */
  private sanitize(
    metadata?: Record<string, unknown>,
  ): Record<string, unknown> {
    if (!metadata) return {};

    const safe: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(metadata)) {
      if (RecordAuditEventService.SENSITIVE_KEY.test(key)) continue;
      safe[key] =
        typeof value === "string"
          ? value.slice(0, RecordAuditEventService.MAX_VALUE_LENGTH)
          : value;
    }
    return safe;
  }
}
