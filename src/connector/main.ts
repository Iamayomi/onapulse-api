import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter } from '@nestjs/platform-node';
import type { NestNodeApplication } from '@nestjs/platform-node/interfaces/nest-node-application.interface';
import { ConnectorModule } from './connector.module';

async function bootstrap(): Promise<void> {
  const logger = new Logger('ConnectorMain');
  try {
    const app = await NestFactory.create<NestNodeApplication>(ConnectorModule, new NodeAdapter(), {
      logger: ['log', 'error', 'warn'],
    });
    app.enableShutdownHooks();
    // No HTTP server needed; runtime runs on module init interval.
    await app.init();
    logger.log('Onapulse connector agent running');
  } catch (error) {
    logger.error('Failed to start connector agent', error instanceof Error ? error.stack : String(error));
    process.exit(1);
  }
}

bootstrap().catch((error) => {
  Logger.error('Connector bootstrap failed', error instanceof Error ? error.stack : String(error));
  process.exit(1);
});
