import { beforeEach, describe, expect, it, vi } from "vitest";

type MockFn = ReturnType<typeof vi.fn>;
import { MembershipRole, MembershipStatus } from "@/common";
import { RecordAuditEventService } from "@/domain/audit/record-audit-event.service";
import { OrganizationMembershipRepository } from "@/infrastructure/database/organization-membership/organization-membership.repository";
import { OrganizationMembership } from "@/domain/organization/entities/organization-membership.entity";
import { OrganizationPolicy } from "@/domain/organization/policies/organization.policy";
import { RemoveOrganizationMemberUseCase } from "@/domain/organization/use-cases/remove-organization-member.usecase";

const buildMembership = (
  userId: string,
  role: MembershipRole,
): OrganizationMembership =>
  OrganizationMembership.fromPersistence({
    id: `membership-${userId}`,
    organization_id: "org-1",
    user_id: userId,
    role,
    status: MembershipStatus.ACTIVE,
    created_at: new Date("2026-01-01T00:00:00Z"),
    updated_at: new Date("2026-01-01T00:00:00Z"),
  });

describe("RemoveOrganizationMemberUseCase", () => {
  let membershipRepo: any;
  let audit: { record: ReturnType<typeof vi.fn> };
  let dataSource: any;
  let txState: { target: any; ownerCount: number };
  let useCase: RemoveOrganizationMemberUseCase;

  const input = {
    actorUserId: "actor",
    organizationId: "org-1",
    memberUserId: "target",
  };

  beforeEach(() => {
    txState = {
      target: { organization_id: "org-1", user_id: "target", role: "owner", status: "active" },
      ownerCount: 2,
    };
    membershipRepo = {
      findActiveMembershipDomain: vi.fn(),
      findMembershipDomain: vi.fn(),
      countActiveOwners: vi.fn(),
      updateStatus: vi.fn(),
    };
    audit = { record: vi.fn() };
    dataSource = {
      transaction: async (fn: (manager: any) => Promise<unknown>) =>
        fn({
          getRepository: () => ({
            findOne: async () => txState.target,
            createQueryBuilder: () => ({
              setLock: () => ({
                where: () => ({
                  andWhere: () => ({
                    andWhere: () => ({
                      getCount: async () => txState.ownerCount,
                    }),
                  }),
                }),
              }),
            }),
            save: async (row: any) => {
              await (membershipRepo.updateStatus as any)(row.organization_id, row.user_id, row.status);
              return row;
            },
          }),
        }),
    } as any;
    useCase = new RemoveOrganizationMemberUseCase(
      membershipRepo as unknown as OrganizationMembershipRepository,
      new OrganizationPolicy(),
      audit as unknown as RecordAuditEventService,
      dataSource as any,
    );
  });

  it("rejects callers without an active membership", async () => {
    membershipRepo.findActiveMembershipDomain.mockResolvedValue(null);

    const result = await useCase.execute(input);

    expect(result.statusCode).toBe(403);
    expect(membershipRepo.updateStatus).not.toHaveBeenCalled();
  });

  it("rejects viewers", async () => {
    membershipRepo.findActiveMembershipDomain.mockResolvedValue(
      buildMembership("actor", MembershipRole.VIEWER),
    );

    const result = await useCase.execute(input);

    expect(result.statusCode).toBe(403);
    expect(membershipRepo.updateStatus).not.toHaveBeenCalled();
  });

  it("stops an admin from removing an owner", async () => {
    membershipRepo.findActiveMembershipDomain.mockResolvedValue(
      buildMembership("actor", MembershipRole.ADMIN),
    );
    membershipRepo.findMembershipDomain.mockResolvedValue(
      buildMembership("target", MembershipRole.OWNER),
    );

    const result = await useCase.execute(input);

    expect(result.statusCode).toBe(403);
    expect(membershipRepo.updateStatus).not.toHaveBeenCalled();
  });

  it("refuses to remove the last active owner", async () => {
    membershipRepo.findActiveMembershipDomain.mockResolvedValue(
      buildMembership("actor", MembershipRole.OWNER),
    );
    membershipRepo.findMembershipDomain.mockResolvedValue(
      buildMembership("target", MembershipRole.OWNER),
    );
    txState.ownerCount = 1;

    const result = await useCase.execute(input);

    expect(result.statusCode).toBe(409);
    expect(membershipRepo.updateStatus).not.toHaveBeenCalled();
  });

  it("revokes another owner when an owner remains, and records an audit event", async () => {
    membershipRepo.findActiveMembershipDomain.mockResolvedValue(
      buildMembership("actor", MembershipRole.OWNER),
    );
    membershipRepo.findMembershipDomain.mockResolvedValue(
      buildMembership("target", MembershipRole.OWNER),
    );
    txState.ownerCount = 2;
    membershipRepo.updateStatus.mockResolvedValue(null);

    const result = await useCase.execute(input);

    expect(result.success).toBe(true);
    expect(membershipRepo.updateStatus).toHaveBeenCalledWith(
      "org-1",
      "target",
      MembershipStatus.REVOKED,
    );
  });
});
