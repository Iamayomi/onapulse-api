import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { TypeOrmBaseRepository } from "../base";
import { CurrentStateRecord } from "./current-state-record.entity";

@Injectable()
export class CurrentStateRecordRepository extends TypeOrmBaseRepository<CurrentStateRecord> {
  constructor(@InjectRepository(CurrentStateRecord) private readonly repo: Repository<CurrentStateRecord>) { super(repo); }

  async upsertState(row: Partial<CurrentStateRecord> & { organization_id: string; data_source_id: string; table_name: string; record_key: string }): Promise<void> {
    await this.repo.createQueryBuilder()
      .insert()
      .into(CurrentStateRecord)
      .values(row)
      .orUpdate(
        ["payload", "schema_version", "source_event_time", "last_event_id", "is_deleted", "updated_at"],
        ["organization_id", "data_source_id", "table_name", "record_key"],
      )
      .execute();
  }

  async listForSource(orgId: string, dataSourceId: string, afterId?: string, limit = 500): Promise<CurrentStateRecord[]> {
    const qb = this.repo.createQueryBuilder('r')
      .where('r.organization_id = :orgId', { orgId })
      .andWhere('r.data_source_id = :dataSourceId', { dataSourceId })
      .orderBy('r.id', 'ASC')
      .take(limit);
    if (afterId) qb.andWhere('r.id > :afterId', { afterId });
    return qb.getMany();
  }
}
