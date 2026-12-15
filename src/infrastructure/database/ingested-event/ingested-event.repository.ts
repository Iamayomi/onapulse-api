import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { TypeOrmBaseRepository } from "../base";
import { IngestedEvent } from "./ingested-event.entity";

@Injectable()
export class IngestedEventRepository extends TypeOrmBaseRepository<IngestedEvent> {
  constructor(@InjectRepository(IngestedEvent) private readonly repo: Repository<IngestedEvent>) { super(repo); }

  async existsEvent(orgId: string, dataSourceId: string, eventId: string): Promise<boolean> {
    const count = await this.repo.count({ where: { organization_id: orgId, data_source_id: dataSourceId, event_id: eventId } });
    return count > 0;
  }

  async insertIfNew(row: Partial<IngestedEvent>): Promise<boolean> {
    const res = await this.repo.createQueryBuilder()
      .insert().into(IngestedEvent).values(row)
      .orIgnore()
      .execute();
    return (res.identifiers?.length ?? 0) > 0 || (res.raw?.length ?? 0) > 0;
  }

  async listForSource(orgId: string, dataSourceId: string, afterId?: string, limit = 500): Promise<IngestedEvent[]> {
    const qb = this.repo.createQueryBuilder('e')
      .where('e.organization_id = :orgId', { orgId })
      .andWhere('e.data_source_id = :dataSourceId', { dataSourceId })
      .orderBy('e.id', 'ASC')
      .take(limit);
    if (afterId) qb.andWhere('e.id > :afterId', { afterId });
    return qb.getMany();
  }
}
