import { Injectable } from "@nestjs/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRole } from "@/common";

@Injectable()
export class UserPolicy {
  private readonly logger = new StructuredLogger(UserPolicy.name);

  async canViewProfile(
    requestorRoles: UserRole[],
    targetUserId: string,
    requestorUserId: string,
  ): Promise<boolean> {
    try {
      if (requestorUserId === targetUserId) return true;
      const allowed = requestorRoles.includes(UserRole.ADMIN);
      if (!allowed) {
        this.logger.warn("View profile denied: insufficient permissions", {
          targetUserId,
          requestorUserId,
        });
      }
      return allowed;
    } catch (error) {
      this.logger.error("User policy canViewProfile failed", error);
      return false;
    }
  }

  async canListUsers(roles: UserRole[]): Promise<boolean> {
    try {
      const allowed = roles.includes(UserRole.ADMIN);
      if (!allowed) {
        this.logger.warn("List users denied: insufficient permissions");
      }
      return allowed;
    } catch (error) {
      this.logger.error("User policy canListUsers failed", error);
      return false;
    }
  }

  async canSuspendUser(roles: UserRole[]): Promise<boolean> {
    try {
      const allowed = roles.includes(UserRole.ADMIN);
      if (!allowed) {
        this.logger.warn("Suspend user denied: requires admin");
      }
      return allowed;
    } catch (error) {
      this.logger.error("User policy canSuspendUser failed", error);
      return false;
    }
  }

  async canActivateUser(roles: UserRole[]): Promise<boolean> {
    try {
      const allowed = roles.includes(UserRole.ADMIN);
      if (!allowed) {
        this.logger.warn("Activate user denied: requires admin");
      }
      return allowed;
    } catch (error) {
      this.logger.error("User policy canActivateUser failed", error);
      return false;
    }
  }
}
