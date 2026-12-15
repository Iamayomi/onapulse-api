import { Injectable } from "@nestjs/common";
import { IApiResponse } from "@/common/interface/response.interface";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { ResponseBuilder, createNotFoundError } from "@/common/responses";
import { RecordAuditEventService } from "@/domain/audit/record-audit-event.service";
import { DataSourceRepository } from "@/infrastructure/database/data-source/data-source.repository";
import { SyncDeadLetterRepository } from "@/infrastructure/database/sync-dead-letter/sync-dead-letter.repository";

@Injectable()
export class ResolveSyncDeadLetterUseCase {
  private readonly logger = new StructuredLogger(ResolveSyncDeadLetterUseCase.name);
  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly deadLetterRepo: SyncDeadLetterRepository,
    private readonly audit: RecordAuditEventService,
  ) {}

  async execute(input: { organizationId: string; dataSourceId: string; deadLetterId: string; actorUserId: string; note?: string; requestId?: string }): Promise<IApiResponse<{ resolved: boolean }>> {
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(input.dataSourceId, input.organizationId);
      if (!source) return ResponseBuilder.error(createNotFoundError("Data source", "id"));
      const resolved = await this.deadLetterRepo.resolve(input.deadLetterId, input.organizationId, input.dataSourceId, input.note);
      if (!resolved) return ResponseBuilder.error(createNotFoundError("Dead letter", "id"));
      await this.audit.record({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: "data_source.dead_letter_resolved",
        resource_type: "data_source",
        resource_id: source.id,
        metadata: { deadLetterId: input.deadLetterId },
        request_id: input.requestId,
      });
      return ResponseBuilder.success({ resolved: true }, "Dead letter resolved");
    } catch (error) {
      this.logger.error("Resolve dead letter failed", error);
      return ResponseBuilder.internalError("Failed to resolve dead letter");
    }
  }
}
