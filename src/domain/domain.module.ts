import { Module } from "@nestjs/common";
import { AuditModule } from "./audit/audit.module";
import { AuthModule } from "./auth/auth.module";
import { OrganizationModule } from "./organization/organization.module";
import { OtpModule } from "./otp/otp.module";
import { UserModule } from "./user/user.module";
import { DataSourceModule } from "./data-source/data-source.module";

/**
 * Domain Module
 * Aggregates domain feature modules (business rules/use cases).
 */
@Module({
  imports: [AuditModule, AuthModule, OrganizationModule, OtpModule, UserModule, DataSourceModule],
  exports: [AuditModule, AuthModule, OrganizationModule, OtpModule, UserModule, DataSourceModule],
})
export class DomainModule {}
