export interface OrganizationListFilters {
  search?: string;
  status?: string;
  includeDeleted?: boolean;
}

export interface OrganizationStatistics {
  totalOrganizations: number;
  activeOrganizations: number;
  suspendedOrganizations: number;
}
