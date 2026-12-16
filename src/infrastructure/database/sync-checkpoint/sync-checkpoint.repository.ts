import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { TypeOrmBaseRepository } from "../base";
import { SyncCheckpoint } from "./sync-checkpoint.entity";

@Injectable()
export class SyncCheckpointRepository extends TypeOrmBaseRepository<SyncCheckpoint> {
  constructor(@InjectRepository(SyncCheckpoint) private readonly repo: Repository<SyncCheckpoint>) { super(repo); }

  async getOrCreate(orgId: string, dataSourceId: string, streamKey = "default"): Promise<SyncCheckpoint> {
    const existing = await this.repo.findOne({ where: { organization_id: orgId, data_source_id: dataSourceId, stream_key: streamKey } });
    if (existing) return existing;
    return this.repo.save(this.repo.create({ organization_id: orgId, data_source_id: dataSourceId, stream_key: streamKey, checkpoint: {}, status: "idle" }));
  }

  async findForSource(orgId: string, dataSourceId: string): Promise<SyncCheckpoint[]> {
    return this.repo.find({ where: { organization_id: orgId, data_source_id: dataSourceId }, order: { updated_at: "DESC" } });
  }

  async clearForSource(orgId: string, dataSourceId: string): Promise<void> {
    await this.repo.softDelete({ organization_id: orgId, data_source_id: dataSourceId } as any);
  }

  async upsertCheckpoint(input: { orgId: string; dataSourceId: string; connectorId: string | null; streamKey: string; checkpoint: Record<string, unknown>; status: string; lastEventAt?: Date | null; safeErrorCode?: string | null; schemaHash?: string | null; }): Promise<SyncCheckpoint> {
    const row = await this.getOrCreate(input.orgId, input.dataSourceId, input.streamKey);
    await this.repo.update({ id: row.id }, {
      connector_id: input.connectorId,
      checkpoint: input.checkpoint,
      status: input.status,
      last_event_at: input.lastEventAt ?? row.last_event_at,
      last_accepted_at: new Date(),
      safe_error_code: input.safeErrorCode ?? null,
      schema_hash: input.schemaHash ?? (row as any).schema_hash ?? null,
    } as any);
    return (await this.repo.findOne({ where: { id: row.id } })) as SyncCheckpoint;
  }
}
