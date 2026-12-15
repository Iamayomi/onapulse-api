import {
  AuditEventData,
  AuditEventProps,
} from "../interface/audit-event.interface";

/**
 * AuditEvent domain entity. Append-only: it exposes no update helpers, mirroring
 * the write-once `audit_events` table.
 */
export class AuditEvent {
  private constructor(private readonly props: AuditEventProps) {}

  static create(
    props: Omit<AuditEventProps, "id" | "created_at">,
  ): AuditEvent {
    return new AuditEvent({
      ...props,
      metadata: props.metadata ?? {},
      created_at: new Date(),
    });
  }

  static fromPersistence(props: AuditEventProps): AuditEvent {
    return new AuditEvent({ ...props });
  }

  get id(): string {
    return this.props.id as string;
  }

  get organization_id(): string | null {
    return this.props.organization_id ?? null;
  }

  get actor_user_id(): string | null {
    return this.props.actor_user_id ?? null;
  }

  get action(): string {
    return this.props.action;
  }

  get resource_type(): string | null {
    return this.props.resource_type ?? null;
  }

  get resource_id(): string | null {
    return this.props.resource_id ?? null;
  }

  get metadata(): Record<string, unknown> {
    return this.props.metadata ?? {};
  }

  get request_id(): string | null {
    return this.props.request_id ?? null;
  }

  get created_at(): Date {
    return this.props.created_at;
  }

  snapshot(): AuditEventProps {
    return { ...this.props };
  }

  toJSON(): AuditEventData {
    return {
      id: this.props.id as string,
      organizationId: this.props.organization_id ?? null,
      actorUserId: this.props.actor_user_id ?? null,
      action: this.props.action,
      resourceType: this.props.resource_type ?? null,
      resourceId: this.props.resource_id ?? null,
      metadata: this.props.metadata ?? {},
      requestId: this.props.request_id ?? null,
      createdAt: this.props.created_at,
    };
  }
}
