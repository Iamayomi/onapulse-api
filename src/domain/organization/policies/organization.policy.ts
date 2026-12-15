import { Injectable } from "@nestjs/common";
import { MembershipRole } from "@/common";

/**
 * OrganizationPolicy
 * Deny-by-default authorization for actions inside an organization. Mirrors the
 * capability matrix in `docs/features/organizations-and-tenancy.md`.
 *
 * The role is the one stored on the caller's *membership*, never the platform
 * `UserRole` and never a client-supplied value.
 */
@Injectable()
export class OrganizationPolicy {
  /** View dashboards and permitted metrics. */
  canView(role: MembershipRole | null | undefined): boolean {
    return this.isMember(role);
  }

  /** List the organization's members. */
  canListMembers(role: MembershipRole | null | undefined): boolean {
    return this.isMember(role);
  }

  /** Manage members and roles. */
  canManageMembers(role: MembershipRole | null | undefined): boolean {
    return role === MembershipRole.OWNER || role === MembershipRole.ADMIN;
  }

  /** Manage data sources and sync. */
  canManageSources(role: MembershipRole | null | undefined): boolean {
    return role === MembershipRole.OWNER || role === MembershipRole.ADMIN;
  }

  /** Define and edit metrics and alerts (MVP: analysts allowed). */
  canEditMetrics(role: MembershipRole | null | undefined): boolean {
    return (
      role === MembershipRole.OWNER ||
      role === MembershipRole.ADMIN ||
      role === MembershipRole.ANALYST
    );
  }

  /** View audit history. */
  canViewAudit(role: MembershipRole | null | undefined): boolean {
    return role === MembershipRole.OWNER || role === MembershipRole.ADMIN;
  }

  /** Transfer ownership, delete the workspace, or change its lifecycle. */
  canManageWorkspace(role: MembershipRole | null | undefined): boolean {
    return role === MembershipRole.OWNER;
  }

  /** Assign or revoke the owner role. */
  canGrantOwnership(role: MembershipRole | null | undefined): boolean {
    return role === MembershipRole.OWNER;
  }

  isMember(role: MembershipRole | null | undefined): boolean {
    return (
      role === MembershipRole.OWNER ||
      role === MembershipRole.ADMIN ||
      role === MembershipRole.ANALYST ||
      role === MembershipRole.VIEWER
    );
  }
}
