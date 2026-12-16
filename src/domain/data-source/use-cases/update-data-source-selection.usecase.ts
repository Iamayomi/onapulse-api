import { Injectable } from "@nestjs/common";
import { IApiResponse } from "@/common/interface/response.interface";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { ResponseBuilder, createNotFoundError } from "@/common/responses";
import { AuditAction, AuditResourceType, SensitiveFieldAction } from "@/common";
import { RecordAuditEventUseCase } from "@/domain/audit/use-cases/record-audit-event.usecase";
import { DataSourceRepository } from "@/infrastructure/database/data-source/data-source.repository";
import { DataSourceSelectionRepository } from "@/infrastructure/database/data-source-selection/data-source-selection.repository";

export interface SelectionTableInput {
  schema?: string;
  name: string;
  columns?: string[]; // if omitted/empty => all (subject to sensitive rules)
}

export interface SensitiveFieldRuleInput {
  table: string;
  field: string;
  action: SensitiveFieldAction;
}

@Injectable()
export class UpdateDataSourceSelectionUseCase {
  private readonly logger = new StructuredLogger(UpdateDataSourceSelectionUseCase.name);

  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly selectionRepo: DataSourceSelectionRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    selectedTables: SelectionTableInput[];
    sensitiveFields?: SensitiveFieldRuleInput[];
    requestId?: string;
  }): Promise<IApiResponse<{ selection: { selectedTables: unknown[]; sensitiveFields: unknown[]; configVersion: number } }>> {
    this.logger.entry('Executing UpdateDataSourceSelectionUseCase', { organizationId: input?.organizationId, dataSourceId: input?.dataSourceId, actorUserId: input?.actorUserId, requestId: input?.requestId });
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(input.dataSourceId, input.organizationId);
      if (!source) return ResponseBuilder.error(createNotFoundError("Data source", "id"));

      const selectedTables = (input.selectedTables ?? []).map((t) => ({
        schema: t.schema ?? "public",
        name: String(t.name),
        columns: Array.isArray(t.columns) ? t.columns.map(String) : [],
      }));
      const sensitiveFields = (input.sensitiveFields ?? []).map((r) => ({
        table: String(r.table),
        field: String(r.field),
        action: r.action === SensitiveFieldAction.MASK ? SensitiveFieldAction.MASK : SensitiveFieldAction.EXCLUDE,
      }));

      const existing = await this.selectionRepo.findForSource(input.organizationId, source.id);
      const nextVersion = (existing?.config_version ?? 0) + 1;
      const saved = await this.selectionRepo.upsertForSource(input.organizationId, source.id, {
        selected_tables: selectedTables as unknown[],
        sensitive_fields: sensitiveFields as unknown[],
        config_version: nextVersion,
      });

      await this.recordAuditEvent.execute({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: AuditAction.DATA_SOURCE_SELECTION_UPDATED,
        resource_type: AuditResourceType.DATA_SOURCE,
        resource_id: source.id,
        metadata: {
          selectedTableCount: selectedTables.length,
          sensitiveFieldCount: sensitiveFields.length,
        },
        request_id: input.requestId,
      });

      return ResponseBuilder.success(
        {
          selection: {
            selectedTables: saved.selected_tables ?? selectedTables,
            sensitiveFields: saved.sensitive_fields ?? sensitiveFields,
            configVersion: saved.config_version ?? 1,
          },
        },
        "Data source selection updated",
      );
    } catch (error) {
      this.logger.error("Update data source selection failed", error);
      return ResponseBuilder.internalError("Failed to update data source selection");
    }
  }
}
