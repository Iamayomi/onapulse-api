import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { ConnectorStatus } from "@/common";
import { TypeOrmBaseRepository } from "../base";
import { ConnectorInstance } from "./connector-instance.entity";

@Injectable()
export class ConnectorInstanceRepository extends TypeOrmBaseRepository<ConnectorInstance> {
  constructor(
    @InjectRepository(ConnectorInstance)
    private readonly repo: Repository<ConnectorInstance>,
  ) {
    super(repo);
  }

  async createAndSave(data: Partial<ConnectorInstance>): Promise<ConnectorInstance> {
    return this.repo.save(this.repo.create(data));
  }

  async findByIdForOrg(id: string, organizationId: string): Promise<ConnectorInstance | null> {
    return this.repo.findOne({ where: { id, organization_id: organizationId } });
  }

  async findByCredentialRef(credentialRef: string): Promise<ConnectorInstance | null> {
    return this.repo.findOne({ where: { credential_ref: credentialRef } });
  }

  async touchHeartbeat(id: string, patch: Partial<ConnectorInstance>): Promise<void> {
    await this.repo.update({ id }, patch);
  }


  async listForSource(organizationId: string, dataSourceId: string): Promise<ConnectorInstance[]> {
    return this.repo.find({
      where: { organization_id: organizationId, data_source_id: dataSourceId },
      order: { created_at: "DESC" },
    });
  }

  async revoke(id: string, organizationId: string): Promise<void> {
    await this.repo.update(
      { id, organization_id: organizationId },
      { status: ConnectorStatus.REVOKED, revoked_at: new Date(), credential_ref: null },
    );
  }
}
