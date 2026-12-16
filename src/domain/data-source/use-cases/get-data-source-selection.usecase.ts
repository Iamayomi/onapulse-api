import { Injectable } from '@nestjs/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { DataSourceSelectionRepository } from '@/infrastructure/database/data-source-selection/data-source-selection.repository';

@Injectable()
export class GetDataSourceSelectionUseCase {
  private readonly logger = new StructuredLogger(
    GetDataSourceSelectionUseCase.name,
  );
  constructor(
    private readonly dataSourceRepo: DataSourceRepository,
    private readonly selectionRepo: DataSourceSelectionRepository,
  ) {}

  async execute(
    organizationId: string,
    dataSourceId: string,
  ): Promise<IApiResponse<{ selection: unknown }>> {
    this.logger.entry('Executing GetDataSourceSelectionUseCase', { organizationId, dataSourceId });
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(
        dataSourceId,
        organizationId,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));
      const selection = await this.selectionRepo.findForSource(
        organizationId,
        source.id,
      );
      return ResponseBuilder.success(
        {
          selection: selection
            ? {
                discoveredSchema: selection.discovered_schema ?? [],
                selectedTables: selection.selected_tables ?? [],
                sensitiveFields: selection.sensitive_fields ?? [],
                configVersion: selection.config_version ?? 1,
                lastDiscoveredAt: selection.last_discovered_at ?? null,
                schemaHash: selection.schema_hash ?? null,
              }
            : {
                discoveredSchema: [],
                selectedTables: [],
                sensitiveFields: [],
                configVersion: 1,
                lastDiscoveredAt: null,
                schemaHash: null,
              },
        },
        'Data source selection retrieved',
      );
    } catch (error) {
      this.logger.error('Get data source selection failed', error);
      return ResponseBuilder.internalError(
        'Failed to get data source selection',
      );
    }
  }
}
