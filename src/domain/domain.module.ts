import { Module } from "@nestjs/common";
import { AuditModule } from "./audit/audit.module";
import { AuthModule } from "./auth/auth.module";
import { OrganizationModule } from "./organization/organization.module";
import { OtpModule } from "./otp/otp.module";
import { UserModule } from "./user/user.module";

/**
 * Domain Module
 * Aggregates domain feature modules (business rules/use cases).
 */
@Module({
  imports: [AuditModule, AuthModule, OrganizationModule, OtpModule, UserModule],
  exports: [AuditModule, AuthModule, OrganizationModule, OtpModule, UserModule],
})
export class DomainModule {}
