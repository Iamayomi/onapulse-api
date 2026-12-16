import { Injectable } from '@nestjs/common';
import { IApiResponse } from '@/common/interface/response.interface';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { ResponseBuilder, createNotFoundError } from '@/common/responses';
import { DataSourceRepository } from '@/infrastructure/database/data-source/data-source.repository';
import { toSafeDataSourceView } from '../data-source.mapper';
import { DataSourceSafeView } from '../interface/data-source.interface';

@Injectable()
export class GetDataSourceUseCase {
  private readonly logger = new StructuredLogger(GetDataSourceUseCase.name);
  constructor(private readonly dataSourceRepo: DataSourceRepository) {}

  async execute(
    organizationId: string,
    dataSourceId: string,
  ): Promise<IApiResponse<{ source: DataSourceSafeView }>> {
    this.logger.entry('Executing GetDataSourceUseCase', { organizationId, dataSourceId });
    try {
      const source = await this.dataSourceRepo.findByIdForOrg(
        dataSourceId,
        organizationId,
      );
      if (!source)
        return ResponseBuilder.error(createNotFoundError('Data source', 'id'));
      return ResponseBuilder.success(
        { source: toSafeDataSourceView(source) },
        'Data source retrieved',
      );
    } catch (error) {
      this.logger.error('Get data source failed', error);
      return ResponseBuilder.internalError('Failed to get data source');
    }
  }
}
