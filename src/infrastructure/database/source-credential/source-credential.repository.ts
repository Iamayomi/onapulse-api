import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { TypeOrmBaseRepository } from "../base";
import { SourceCredential } from "./source-credential.entity";

@Injectable()
export class SourceCredentialRepository extends TypeOrmBaseRepository<SourceCredential> {
  constructor(
    @InjectRepository(SourceCredential)
    private readonly repo: Repository<SourceCredential>,
  ) {
    super(repo);
  }

  async createAndSave(data: Partial<SourceCredential>): Promise<SourceCredential> {
    const entity = this.repo.create(data);
    return this.repo.save(entity);
  }

  async findActiveById(id: string, organizationId: string): Promise<SourceCredential | null> {
    return this.repo.findOne({ where: { id, organization_id: organizationId } });
  }
}
