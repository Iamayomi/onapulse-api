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
}
