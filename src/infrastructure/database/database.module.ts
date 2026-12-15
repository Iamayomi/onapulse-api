import { Global, Module, OnModuleInit } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { createTypeOrmOptions } from './database.config';
import { DatabaseWarmupService } from './database-warmup.service';
import { StructuredLogger } from '@/common/logging/structured-logger';
import { User } from './user/user.entity';
import { UserIdentity } from './user-identity/user-identity.entity';
import { Organization } from './organization/organization.entity';
import { OrganizationMembership } from './organization-membership/organization-membership.entity';
import { AuditEvent } from './audit-event/audit-event.entity';
import { OtpCode } from './otp/otp.entity';
import { UserRepository } from './user/user.repository';
import { UserIdentityRepository } from './user-identity/user-identity.repository';
import { OrganizationRepository } from './organization/organization.repository';
import { OrganizationMembershipRepository } from './organization-membership/organization-membership.repository';
import { AuditEventRepository } from './audit-event/audit-event.repository';
import { OtpRepository } from './otp/otp.repository';

export class DatabaseConnectionLogger implements OnModuleInit {
  private readonly logger = new StructuredLogger('DatabaseModule');

  constructor(private readonly dataSource: DataSource) {}

  onModuleInit(): void {
    try {
      if (!this.dataSource) {
        this.logger.warn('DataSource not available');
        return;
      }

      const initialized = !!this.dataSource.isInitialized;
      this.logger.info('PostgreSQL connected', { initialized });
    } catch (error) {
      this.logger.error('Failed to log database status', error);
    }
  }
}

const entities = [
  User,
  UserIdentity,
  Organization,
  OrganizationMembership,
  AuditEvent,
  OtpCode,
];

@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: createTypeOrmOptions,
      inject: [ConfigService],
    }),
    TypeOrmModule.forFeature(entities),
  ],
  providers: [
    DatabaseConnectionLogger,
    DatabaseWarmupService,
    UserRepository,
    UserIdentityRepository,
    OrganizationRepository,
    OrganizationMembershipRepository,
    AuditEventRepository,
    OtpRepository,
  ],
  exports: [
    TypeOrmModule,
    DatabaseConnectionLogger,
    UserRepository,
    UserIdentityRepository,
    OrganizationRepository,
    OrganizationMembershipRepository,
    AuditEventRepository,
    OtpRepository,
  ],
})
export class DatabaseModule {}
