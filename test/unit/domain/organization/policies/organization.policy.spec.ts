import { describe, expect, it } from "vitest";
import { MembershipRole } from "@/common";
import { OrganizationPolicy } from "@/domain/organization/policies/organization.policy";

describe("OrganizationPolicy", () => {
  const policy = new OrganizationPolicy();

  const allRoles = [
    MembershipRole.OWNER,
    MembershipRole.ADMIN,
    MembershipRole.ANALYST,
    MembershipRole.VIEWER,
  ];

  it("treats every org role as a member that can view dashboards", () => {
    for (const role of allRoles) {
      expect(policy.canView(role)).toBe(true);
      expect(policy.canListMembers(role)).toBe(true);
      expect(policy.isMember(role)).toBe(true);
    }
  });

  it("denies everything without a role", () => {
    for (const role of [null, undefined]) {
      expect(policy.canView(role)).toBe(false);
      expect(policy.canManageMembers(role)).toBe(false);
      expect(policy.canManageSources(role)).toBe(false);
      expect(policy.canEditMetrics(role)).toBe(false);
      expect(policy.canViewAudit(role)).toBe(false);
      expect(policy.canManageWorkspace(role)).toBe(false);
      expect(policy.canGrantOwnership(role)).toBe(false);
    }
  });

  it("lets owners and admins manage members, sources and audit", () => {
    for (const role of [MembershipRole.OWNER, MembershipRole.ADMIN]) {
      expect(policy.canManageMembers(role)).toBe(true);
      expect(policy.canManageSources(role)).toBe(true);
      expect(policy.canViewAudit(role)).toBe(true);
    }
    for (const role of [MembershipRole.ANALYST, MembershipRole.VIEWER]) {
      expect(policy.canManageMembers(role)).toBe(false);
      expect(policy.canManageSources(role)).toBe(false);
      expect(policy.canViewAudit(role)).toBe(false);
    }
  });

  it("lets analysts edit metrics but not viewers", () => {
    expect(policy.canEditMetrics(MembershipRole.OWNER)).toBe(true);
    expect(policy.canEditMetrics(MembershipRole.ADMIN)).toBe(true);
    expect(policy.canEditMetrics(MembershipRole.ANALYST)).toBe(true);
    expect(policy.canEditMetrics(MembershipRole.VIEWER)).toBe(false);
  });

  it("restricts workspace management and ownership grants to owners", () => {
    expect(policy.canManageWorkspace(MembershipRole.OWNER)).toBe(true);
    expect(policy.canGrantOwnership(MembershipRole.OWNER)).toBe(true);

    for (const role of [
      MembershipRole.ADMIN,
      MembershipRole.ANALYST,
      MembershipRole.VIEWER,
    ]) {
      expect(policy.canManageWorkspace(role)).toBe(false);
      expect(policy.canGrantOwnership(role)).toBe(false);
    }
  });
});
