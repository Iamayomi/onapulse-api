import { MembershipRole, MembershipStatus } from "@/common";

/**
 * Persistence-backed membership fields. Mirrors
 * `organization-membership.entity.ts`.
 */
export interface OrganizationMembershipProps {
  id?: string;
  organization_id: string;
  user_id: string;
  role: MembershipRole;
  status: MembershipStatus;
  created_at: Date;
  updated_at: Date;
}

/**
 * Fields an authorized caller may change on a membership.
 */
export type UpdateOrganizationMembershipData = Partial<
  Pick<OrganizationMembershipProps, "role" | "status">
>;

/**
 * Public membership representation returned by the API.
 */
export interface OrganizationMembershipData {
  id: string;
  organizationId: string;
  userId: string;
  role: MembershipRole;
  status: MembershipStatus;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * A member of an organization, joined with the account it belongs to.
 */
export interface OrganizationMemberData {
  userId: string;
  email: string;
  role: MembershipRole;
  status: MembershipStatus;
  joinedAt: Date;
}

// ============================================
// USE CASE INPUTS
// ============================================

export interface ListOrganizationMembersInput {
  userId: string;
  organizationId: string;
  page?: number;
  limit?: number;
}

// ============================================
// USE CASE RESPONSE DATA
// ============================================

export interface ListOrganizationMembersData {
  members: OrganizationMemberData[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrevious: boolean;
  };
}

export interface MembershipMutationData {
  membership: OrganizationMembershipData;
}
