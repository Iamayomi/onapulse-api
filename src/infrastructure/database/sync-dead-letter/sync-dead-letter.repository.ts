import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { TypeOrmBaseRepository } from "../base";
import { SyncDeadLetter } from "./sync-dead-letter.entity";

@Injectable()
export class SyncDeadLetterRepository extends TypeOrmBaseRepository<SyncDeadLetter> {
  constructor(@InjectRepository(SyncDeadLetter) private readonly repo: Repository<SyncDeadLetter>) { super(repo); }

  async record(row: Partial<SyncDeadLetter>): Promise<void> {
    await this.repo.save(this.repo.create(row));
  }

  async listForSource(orgId: string, dataSourceId: string, limit = 50): Promise<SyncDeadLetter[]> {
    return this.repo.find({ where: { organization_id: orgId, data_source_id: dataSourceId } as any, order: { created_at: "DESC" as any }, take: limit });
  }

  async findUnresolvedForSource(orgId: string, dataSourceId: string, limit = 100): Promise<SyncDeadLetter[]> {
    return this.repo.createQueryBuilder('dl')
      .where('dl.organization_id = :orgId', { orgId })
      .andWhere('dl.data_source_id = :dataSourceId', { dataSourceId })
      .andWhere('dl.resolved_at IS NULL')
      .orderBy('dl.created_at', 'ASC')
      .take(limit)
      .getMany();
  }

  async countUnresolvedForSource(orgId: string, dataSourceId: string): Promise<number> {
    return this.repo.createQueryBuilder('dl')
      .where('dl.organization_id = :orgId', { orgId })
      .andWhere('dl.data_source_id = :dataSourceId', { dataSourceId })
      .andWhere('dl.resolved_at IS NULL')
      .getCount();
  }

  async markReplayed(id: string): Promise<void> {
    await this.repo.createQueryBuilder()
      .update(SyncDeadLetter)
      .set({ replay_count: () => 'replay_count + 1', last_replay_at: new Date() } as any)
      .where('id = :id', { id })
      .execute();
  }

  async resolve(id: string, orgId: string, dataSourceId: string, note?: string): Promise<boolean> {
    const res = await this.repo.update({ id, organization_id: orgId, data_source_id: dataSourceId } as any, { resolved_at: new Date(), resolution_note: note ?? null } as any);
    return (res.affected ?? 0) > 0;
  }
}
