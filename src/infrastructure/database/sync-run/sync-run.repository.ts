import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TypeOrmBaseRepository } from '../base';
import { SyncRun } from './sync-run.entity';

@Injectable()
export class SyncRunRepository extends TypeOrmBaseRepository<SyncRun> {
  constructor(
    @InjectRepository(SyncRun) private readonly repo: Repository<SyncRun>,
  ) {
    super(repo);
  }

  async createRun(data: Partial<SyncRun>): Promise<SyncRun> {
    return this.repo.save(this.repo.create(data));
  }

  async finish(id: string, patch: Partial<SyncRun>): Promise<void> {
    await this.repo.update(
      { id },
      { ...patch, finished_at: patch.finished_at ?? new Date() },
    );
  }

  async latestForSource(
    orgId: string,
    dataSourceId: string,
  ): Promise<SyncRun | null> {
    return this.repo.findOne({
      where: { organization_id: orgId, data_source_id: dataSourceId },
      order: { started_at: 'DESC' },
    });
  }
}
