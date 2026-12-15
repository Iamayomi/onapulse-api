import { beforeEach, describe, expect, it, vi } from "vitest";
import { MembershipRole, MembershipStatus, OrganizationStatus } from "@/common";
import { OrganizationRepository } from "@/infrastructure/database/organization/organization.repository";
import { OrganizationMembershipRepository } from "@/infrastructure/database/organization-membership/organization-membership.repository";
import { Organization } from "@/domain/organization/entities/organization.entity";
import { OrganizationMembership } from "@/domain/organization/entities/organization-membership.entity";
import { GetOrganizationUseCase } from "@/domain/organization/use-cases/get-organization.usecase";

const buildOrganization = () =>
  Organization.fromPersistence({
    id: "org-1",
    name: "Acme",
    slug: "acme",
    status: OrganizationStatus.ACTIVE,
    created_at: new Date("2026-01-01T00:00:00Z"),
    updated_at: new Date("2026-01-01T00:00:00Z"),
  });

const buildMembership = (role: MembershipRole) =>
  OrganizationMembership.fromPersistence({
    id: "membership-1",
    organization_id: "org-1",
    user_id: "user-1",
    role,
    status: MembershipStatus.ACTIVE,
    created_at: new Date("2026-01-01T00:00:00Z"),
    updated_at: new Date("2026-01-01T00:00:00Z"),
  });

describe("GetOrganizationUseCase", () => {
  let organizationRepo: { findByIdDomain: ReturnType<typeof vi.fn> };
  let membershipRepo: {
    findActiveMembershipDomain: ReturnType<typeof vi.fn>;
  };
  let useCase: GetOrganizationUseCase;

  beforeEach(() => {
    organizationRepo = { findByIdDomain: vi.fn() };
    membershipRepo = { findActiveMembershipDomain: vi.fn() };
    useCase = new GetOrganizationUseCase(
      organizationRepo as unknown as OrganizationRepository,
      membershipRepo as unknown as OrganizationMembershipRepository,
    );
  });

  it("denies access without an active membership and does not probe the organization", async () => {
    membershipRepo.findActiveMembershipDomain.mockResolvedValue(null);

    const result = await useCase.execute({
      userId: "user-1",
      organizationId: "org-1",
    });

    expect(result.success).toBe(false);
    expect(result.statusCode).toBe(403);
    expect(organizationRepo.findByIdDomain).not.toHaveBeenCalled();
  });

  it("returns 404 when the caller is a member but the organization is gone", async () => {
    membershipRepo.findActiveMembershipDomain.mockResolvedValue(
      buildMembership(MembershipRole.ANALYST),
    );
    organizationRepo.findByIdDomain.mockResolvedValue(null);

    const result = await useCase.execute({
      userId: "user-1",
      organizationId: "org-1",
    });

    expect(result.success).toBe(false);
    expect(result.statusCode).toBe(404);
  });

  it("returns the organization and the caller's role for an active membership", async () => {
    membershipRepo.findActiveMembershipDomain.mockResolvedValue(
      buildMembership(MembershipRole.ADMIN),
    );
    organizationRepo.findByIdDomain.mockResolvedValue(buildOrganization());

    const result = await useCase.execute({
      userId: "user-1",
      organizationId: "org-1",
    });

    expect(result.success).toBe(true);
    expect(result.data?.organization.id).toBe("org-1");
    expect(result.data?.role).toBe(MembershipRole.ADMIN);
  });
});
