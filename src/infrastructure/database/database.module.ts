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
import { DataSource as DataSourceEntity } from './data-source/data-source.entity';
import { ConnectorInstance } from './connector-instance/connector-instance.entity';
import { SourceCredential } from './source-credential/source-credential.entity';
import { DataSourceSelection } from './data-source-selection/data-source-selection.entity';
import { SyncCheckpoint } from './sync-checkpoint/sync-checkpoint.entity';
import { SyncRun } from './sync-run/sync-run.entity';
import { IngestedEvent } from './ingested-event/ingested-event.entity';
import { CurrentStateRecord } from './current-state/current-state-record.entity';
import { SyncDeadLetter } from './sync-dead-letter/sync-dead-letter.entity';
import { UserRepository } from './user/user.repository';
import { UserIdentityRepository } from './user-identity/user-identity.repository';
import { OrganizationRepository } from './organization/organization.repository';
import { OrganizationMembershipRepository } from './organization-membership/organization-membership.repository';
import { AuditEventRepository } from './audit-event/audit-event.repository';
import { OtpRepository } from './otp/otp.repository';
import { DataSourceRepository } from './data-source/data-source.repository';
import { ConnectorInstanceRepository } from './connector-instance/connector-instance.repository';
import { SourceCredentialRepository } from './source-credential/source-credential.repository';
import { DataSourceSelectionRepository } from './data-source-selection/data-source-selection.repository';
import { SyncCheckpointRepository } from './sync-checkpoint/sync-checkpoint.repository';
import { SyncRunRepository } from './sync-run/sync-run.repository';
import { IngestedEventRepository } from './ingested-event/ingested-event.repository';
import { CurrentStateRecordRepository } from './current-state/current-state-record.repository';
import { SyncDeadLetterRepository } from './sync-dead-letter/sync-dead-letter.repository';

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
  DataSourceEntity,
  ConnectorInstance,
  SourceCredential,
  DataSourceSelection,
  SyncCheckpoint,
  SyncRun,
  IngestedEvent,
  CurrentStateRecord,
  SyncDeadLetter,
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
    DataSourceRepository,
    ConnectorInstanceRepository,
    SourceCredentialRepository,
    DataSourceSelectionRepository,
    SyncCheckpointRepository,
    SyncRunRepository,
    IngestedEventRepository,
    CurrentStateRecordRepository,
    SyncDeadLetterRepository,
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
    DataSourceRepository,
    ConnectorInstanceRepository,
    SourceCredentialRepository,
    DataSourceSelectionRepository,
    SyncCheckpointRepository,
    SyncRunRepository,
    IngestedEventRepository,
    CurrentStateRecordRepository,
    SyncDeadLetterRepository,
  ],
})
export class DatabaseModule {}
