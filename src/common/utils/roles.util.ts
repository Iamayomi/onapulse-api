import { Injectable } from "@nestjs/common";
import { UserRole } from "../enums/role.enum";
import { StructuredLogger } from "../logging/structured-logger";

/**
 * Roles Utilities
 * Build and manage user role assignments
 */
@Injectable()
export class RolesUtil {
  private readonly logger = new StructuredLogger(RolesUtil.name);

  /**
   * Build the full roles array for a user based on the requested role(s).
   * USER is always included as the base role; ADMIN and SUPER_ADMIN are
   * stacked on top of it.
   */
  buildDefaultRoles(roles: UserRole[]): UserRole[] {
    const result = new Set<UserRole>([UserRole.USER]);

    for (const role of roles) {
      result.add(role);
    }

    this.logger.debug("Default roles built", { roles: Array.from(result) });

    return Array.from(result);
  }
}
