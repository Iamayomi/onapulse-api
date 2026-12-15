import {
  MembershipRole,
  MembershipStatus,
  OrganizationStatus,
} from "@/common";

/**
 * Pagination envelope shared by organization list endpoints.
 */
export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

/**
 * Persistence-backed organization fields. Mirrors `organization.entity.ts`.
 */
export interface OrganizationProps {
  id?: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  created_at: Date;
  updated_at: Date;
}

/**
 * Fields an authorized caller may change on an organization.
 */
export type UpdateOrganizationData = Partial<
  Pick<OrganizationProps, "name" | "slug" | "status">
>;

/**
 * Public organization representation returned by the API.
 */
export interface OrganizationData {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Organization plus the caller's role inside it.
 */
export interface OrganizationWithRoleData extends OrganizationData {
  role: MembershipRole;
}

/**
 * Row shape returned by the paginated platform-wide organization list.
 */
export interface OrganizationListItem {
  id: string;
  name: string;
  slug: string;
  status: string;
  created_at: Date;
  deleted_at?: Date | null;
}

// ============================================
// USE CASE INPUTS
// ============================================

export interface CreateOrganizationInput {
  userId: string;
  name: string;
  slug?: string;
  requestId?: string;
}

export interface ListMyOrganizationsInput {
  userId: string;
}

export interface GetOrganizationInput {
  userId: string;
  organizationId: string;
}

export interface AddOrganizationMemberInput {
  actorUserId: string;
  organizationId: string;
  email: string;
  role: MembershipRole;
  requestId?: string;
}

export interface UpdateOrganizationMemberRoleInput {
  actorUserId: string;
  organizationId: string;
  memberUserId: string;
  role: MembershipRole;
  requestId?: string;
}

export interface RemoveOrganizationMemberInput {
  actorUserId: string;
  organizationId: string;
  memberUserId: string;
  requestId?: string;
}

export interface TransferOrganizationOwnershipInput {
  actorUserId: string;
  organizationId: string;
  newOwnerUserId: string;
  requestId?: string;
}

// ============================================
// USE CASE RESPONSE DATA
// ============================================

export interface CreateOrganizationData {
  organization: OrganizationData;
  role: MembershipRole;
}

export interface GetOrganizationData {
  organization: OrganizationData;
  role: MembershipRole;
}

export interface ListMyOrganizationsData {
  organizations: OrganizationWithRoleData[];
  total: number;
}

export interface TransferOrganizationOwnershipData {
  organizationId: string;
  ownerUserId: string;
  previousOwnerUserId: string;
}

// ============================================
// TENANT CONTEXT
// ============================================

/**
 * The validated tenant context derived from an authenticated membership. A
 * client-supplied organization ID alone never produces one of these.
 */
export interface TenantContext {
  organizationId: string;
  userId: string;
  role: MembershipRole;
  membershipStatus: MembershipStatus;
}
