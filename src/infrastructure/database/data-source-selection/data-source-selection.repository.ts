import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { TypeOrmBaseRepository } from "../base";
import { DataSourceSelection } from "./data-source-selection.entity";

@Injectable()
export class DataSourceSelectionRepository extends TypeOrmBaseRepository<DataSourceSelection> {
  constructor(
    @InjectRepository(DataSourceSelection)
    private readonly repo: Repository<DataSourceSelection>,
  ) {
    super(repo);
  }

  async findForSource(organizationId: string, dataSourceId: string): Promise<DataSourceSelection | null> {
    return this.repo.findOne({ where: { organization_id: organizationId, data_source_id: dataSourceId } });
  }

  async upsertForSource(
    organizationId: string,
    dataSourceId: string,
    patch: Partial<
      Pick<
        DataSourceSelection,
        "discovered_schema" | "selected_tables" | "sensitive_fields" | "config_version" | "last_discovered_at" | "schema_hash"
      >
    >,
  ): Promise<DataSourceSelection> {
    const existing = await this.findForSource(organizationId, dataSourceId);
    if (existing) {
      await this.repo.update({ id: existing.id }, patch);
      return (await this.findForSource(organizationId, dataSourceId)) as DataSourceSelection;
    }
    return this.repo.save(
      this.repo.create({
        organization_id: organizationId,
        data_source_id: dataSourceId,
        discovered_schema: [],
        selected_tables: [],
        sensitive_fields: [],
        config_version: 1,
        last_discovered_at: null,
        ...patch,
      }),
    );
  }
}
