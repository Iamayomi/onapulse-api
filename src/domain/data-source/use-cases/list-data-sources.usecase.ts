import { Injectable } from '@nestjs/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder } from '@/common/responses';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { toSafeDataSourceView } from '../data-source.mapper';
import { DataSourceSafeView } from '../interface/data-source.interface';

@Injectable()
export class ListDataSourcesUseCase {
  private readonly logger = new StructuredLogger(ListDataSourcesUseCase.name);
  constructor(private readonly dataSourceRepo: DataSourceRepository) {}

  async execute(
    organizationId: string,
  ): Promise<IApiResponse<{ sources: DataSourceSafeView[] }>> {
    this.logger.entry('Executing ListDataSourcesUseCase', { organizationId });
    try {
      const rows = await this.dataSourceRepo.listForOrg(organizationId);
      return ResponseBuilder.success(
        { sources: rows.map(toSafeDataSourceView) },
        'Data sources retrieved',
      );
    } catch (error) {
      this.logger.error('List data sources failed', error);
      return ResponseBuilder.internalError('Failed to list data sources');
    }
  }
}
