import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentConfig } from '@/config';
import { QueueName } from './queue.constants';

@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentConfig, true>) => {
        const redis = config.get('cache.redis', { infer: true });
        return {
          connection: {
            url: redis.uri,
            password: redis.password,
            db: redis.db,
            maxRetriesPerRequest: null,
          },
          prefix: 'onapulse',
        };
      },
    }),
    BullModule.registerQueue({ name: QueueName.ClickHouseBackfill }),
    BullModule.registerQueue({ name: QueueName.SyncMaintenance }),
  ],
  exports: [BullModule],
})
export class QueueModule {}
