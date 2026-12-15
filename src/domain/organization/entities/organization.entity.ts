import { OrganizationStatus } from "@/common";
import {
  OrganizationData,
  OrganizationProps,
  UpdateOrganizationData,
} from "../interface/organization.interface";

/**
 * Organization domain entity. Mirrors the persistence model in
 * `infrastructure/database/organization/organization.entity.ts`.
 */
export class Organization {
  private constructor(private readonly props: OrganizationProps) {}

  static create(
    props: Omit<OrganizationProps, "id" | "created_at" | "updated_at">,
  ): Organization {
    const now = new Date();
    return new Organization({
      ...props,
      status: props.status ?? OrganizationStatus.ACTIVE,
      created_at: now,
      updated_at: now,
    });
  }

  static fromPersistence(props: OrganizationProps): Organization {
    return new Organization({ ...props });
  }

  get id(): string {
    return this.props.id as string;
  }

  get name(): string {
    return this.props.name;
  }

  get slug(): string {
    return this.props.slug;
  }

  get status(): OrganizationStatus {
    return this.props.status;
  }

  get created_at(): Date {
    return this.props.created_at;
  }

  get updated_at(): Date {
    return this.props.updated_at;
  }

  get isActive(): boolean {
    return this.props.status === OrganizationStatus.ACTIVE;
  }

  update(changes: UpdateOrganizationData): Organization {
    return new Organization({
      ...this.props,
      ...changes,
      updated_at: new Date(),
    });
  }

  rename(name: string): Organization {
    return this.update({ name });
  }

  changeStatus(status: OrganizationStatus): Organization {
    return this.update({ status });
  }

  snapshot(): OrganizationProps {
    return { ...this.props };
  }

  toJSON(): OrganizationData {
    return {
      id: this.props.id as string,
      name: this.props.name,
      slug: this.props.slug,
      status: this.props.status,
      createdAt: this.props.created_at,
      updatedAt: this.props.updated_at,
    };
  }
}
