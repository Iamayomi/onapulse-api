import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { AuditEvent as DomainAuditEvent } from "@/domain/audit/entities/audit-event.entity";
import { AuditEventData } from "@/domain/audit/interface/audit-event.interface";
import { TypeOrmBaseRepository } from "../base";
import { AuditEvent } from "./audit-event.entity";

/**
 * AuditEventRepository
 * Append-only access to the `audit_events` table. There are deliberately no
 * update or delete methods: an audit trail that can be edited is not an audit
 * trail.
 */
@Injectable()
export class AuditEventRepository extends TypeOrmBaseRepository<AuditEvent> {
  constructor(
    @InjectRepository(AuditEvent)
    private readonly auditEventRepository: Repository<AuditEvent>,
  ) {
    super(auditEventRepository);
  }

  /**
   * Insert one audit event.
   */
  async record(event: DomainAuditEvent): Promise<void> {
    const props = event.snapshot();
    await this.auditEventRepository.insert({
      organization_id: props.organization_id ?? null,
      actor_user_id: props.actor_user_id ?? null,
      action: props.action,
      resource_type: props.resource_type ?? null,
      resource_id: props.resource_id ?? null,
      metadata: props.metadata ?? {},
      request_id: props.request_id ?? null,
    });
  }

  /**
   * Audit history for an organization, newest first.
   */
  async listForOrganization(
    organizationId: string,
    page: number,
    limit: number,
  ): Promise<{ events: AuditEventData[]; total: number }> {
    const [entities, total] = await this.auditEventRepository.findAndCount({
      where: { organization_id: organizationId },
      order: { created_at: "DESC" },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      events: entities.map(entity => this.toDomain(entity).toJSON()),
      total,
    };
  }

  /**
   * Audit history for one resource inside an organization.
   */
  async listForResource(
    organizationId: string,
    resourceType: string,
    resourceId: string,
  ): Promise<AuditEventData[]> {
    const entities = await this.auditEventRepository.find({
      where: {
        organization_id: organizationId,
        resource_type: resourceType,
        resource_id: resourceId,
      },
      order: { created_at: "DESC" },
    });

    return entities.map(entity => this.toDomain(entity).toJSON());
  }

  toDomain(entity: AuditEvent): DomainAuditEvent {
    return DomainAuditEvent.fromPersistence({
      id: entity.id,
      organization_id: entity.organization_id,
      actor_user_id: entity.actor_user_id,
      action: entity.action,
      resource_type: entity.resource_type,
      resource_id: entity.resource_id,
      metadata: entity.metadata,
      request_id: entity.request_id,
      created_at: entity.created_at,
    });
  }
}
