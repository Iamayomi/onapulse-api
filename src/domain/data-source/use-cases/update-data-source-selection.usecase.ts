import { Injectable } from "@nestjs/common";
import { IApiResponse } from "@/common/interface/response.interface";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { ResponseBuilder, createNotFoundError } from "@/common/responses";
import { RecordAuditEventService } from "@/domain/audit/record-audit-event.service";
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
  action: "exclude" | "mask";
}

@Injectable()
export class UpdateDataSourceSelectionUseCase {
  private readonly logger = new StructuredLogger(UpdateDataSourceSelectionUseCase.name);

  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly selectionRepo: DataSourceSelectionRepository,
    private readonly audit: RecordAuditEventService,
  ) {}

  async execute(input: {
    organizationId: string;
    dataSourceId: string;
    actorUserId: string;
    selectedTables: SelectionTableInput[];
    sensitiveFields?: SensitiveFieldRuleInput[];
    requestId?: string;
  }): Promise<IApiResponse<{ selection: { selectedTables: unknown[]; sensitiveFields: unknown[]; configVersion: number } }>> {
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
        action: r.action === "mask" ? "mask" : "exclude",
      }));

      const existing = await this.selectionRepo.findForSource(input.organizationId, source.id);
      const nextVersion = (existing?.config_version ?? 0) + 1;
      const saved = await this.selectionRepo.upsertForSource(input.organizationId, source.id, {
        selected_tables: selectedTables as unknown[],
        sensitive_fields: sensitiveFields as unknown[],
        config_version: nextVersion,
      });

      await this.audit.record({
        organization_id: input.organizationId,
        actor_user_id: input.actorUserId,
        action: "data_source.selection_updated",
        resource_type: "data_source",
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
