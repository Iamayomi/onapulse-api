import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { AuditEventRepository } from "@/infrastructure/database/audit-event/audit-event.repository";
import { AuditEvent } from "../entities/audit-event.entity";
import { RecordAuditEventInput } from "../interface/audit-event.interface";

@Injectable()
export class RecordAuditEventUseCase {
  private readonly logger = new StructuredLogger(RecordAuditEventUseCase.name);

  private static readonly SENSITIVE_KEY =
    /(pass(word)?|secret|token|credential|connection|api[-_]?key|authorization)/i;
  private static readonly MAX_VALUE_LENGTH = 500;

  constructor(private readonly auditEventRepository: AuditEventRepository) {}

  async execute(input: RecordAuditEventInput): Promise<void> {
    this.logger.entry("Executing RecordAuditEventUseCase", {
      action: input.action,
      resourceType: input.resource_type ?? null,
      organizationId: input.organization_id ?? null,
      actorUserId: input.actor_user_id ?? null,
    });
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

  private sanitize(
    metadata?: Record<string, unknown>,
  ): Record<string, unknown> {
    if (!metadata) return {};

    const safe: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(metadata)) {
      if (RecordAuditEventUseCase.SENSITIVE_KEY.test(key)) continue;
      safe[key] =
        typeof value === "string"
          ? value.slice(0, RecordAuditEventUseCase.MAX_VALUE_LENGTH)
          : value;
    }
    return safe;
  }
}
