import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter } from '@nestjs/platform-node';
import type { NestNodeApplication } from '@nestjs/platform-node/interfaces/nest-node-application.interface';

import { AppModule } from './app.module';
import { ApplicationBootstrap } from './bootstrap/application.bootstrap';

/**
 * Bootstrap the Onapulse API.
 * The entry point delegates HTTP configuration and startup to bootstrap services.
 */
async function bootstrap(): Promise<void> {
  const logger = new Logger('Main');

  try {
    const app = await NestFactory.create<NestNodeApplication>(
      AppModule,
      new NodeAdapter(),
      {
        logger: ['log', 'error', 'warn', 'debug', 'verbose'],
        rawBody: true,
      },
    );

    const applicationBootstrap = app.get(ApplicationBootstrap);

    await applicationBootstrap.initialize(app);

    await applicationBootstrap.start(app);

  } catch (error) {
    logger.error(
      'Failed to start Onapulse API',
      error instanceof Error ? error.stack : String(error),
    );
    process.exit(1);
  }
}

bootstrap().catch(error => {
  Logger.error(
    'Bootstrap failed',
    error instanceof Error ? error.stack : String(error),
  );
  process.exit(1);
});
