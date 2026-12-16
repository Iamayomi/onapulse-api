import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { TypeOrmBaseRepository } from "../base";
import { DataSource } from "./data-source.entity";

export type DataSourcePatch = Partial<
  Pick<
    DataSource,
    | "name"
    | "status"
    | "host"
    | "port"
    | "database_name"
    | "tls_mode"
    | "credential_secret_ref"
    | "source_config"
    | "connector_id"
    | "last_tested_at"
    | "last_connected_at"
    | "last_sync_at"
    | "clickhouse_events_cursor"
    | "clickhouse_state_cursor"
    | "safe_error_code"
  >
>;

@Injectable()
export class DataSourceRepository extends TypeOrmBaseRepository<DataSource> {
  constructor(
    @InjectRepository(DataSource)
    private readonly repo: Repository<DataSource>,
  ) {
    super(repo);
  }

  async createAndSave(data: Partial<DataSource>): Promise<DataSource> {
    return this.repo.save(this.repo.create(data));
  }

  async findByIdForOrg(id: string, organizationId: string): Promise<DataSource | null> {
    return this.repo.findOne({ where: { id, organization_id: organizationId } });
  }

  async listForOrg(organizationId: string): Promise<DataSource[]> {
    return this.repo.find({
      where: { organization_id: organizationId },
      order: { created_at: "DESC" },
    });
  }

  async existsActiveName(organizationId: string, name: string): Promise<boolean> {
    const count = await this.repo.count({ where: { organization_id: organizationId, name } });
    return count > 0;
  }

  async listActive(limit = 200): Promise<DataSource[]> {
    return this.repo.createQueryBuilder('ds')
      .where('ds.status IN (:...statuses)', { statuses: ['pending', 'testing', 'connected', 'degraded'] })
      .orderBy('ds.updated_at', 'DESC')
      .take(limit)
      .getMany();
  }

  async markStatus(
    id: string,
    organizationId: string,
    patch: DataSourcePatch,
  ): Promise<DataSource | null> {
    await this.repo.update({ id, organization_id: organizationId }, patch);
    return this.findByIdForOrg(id, organizationId);
  }
}
