import {
  Global,
  Logger,
  Module,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentConfig } from '../config/config.types';

/**
 * Main Bootstrap Module
 * Lightweight lifecycle and configuration logging for the Onapulse API.
 */
@Global()
@Module({
    providers: [
    {
      provide: ConfigService,
      useClass: ConfigService,
    },
  ],
  exports: [ConfigService],
})
export class MainBootstrapModule implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MainBootstrapModule.name);

  constructor(
    private readonly configService: ConfigService<EnvironmentConfig>,
  ) {}

  /** Log the resolved runtime configuration after module initialization. */
  onModuleInit(): void {
    this.logger.log('Initializing Onapulse API...');

    try {
      this.initializeConfiguration();
      this.logger.log('Onapulse API initialization completed successfully.');
    } catch (error) {
      this.logger.error(
        'Onapulse API initialization failed',
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  /** Log when the application module is shutting down. */
  onModuleDestroy(): void {
    this.logger.log('Onapulse API shutting down');
  }

  /** Write the configured environment and port to the startup log. */
  private initializeConfiguration(): void {
    const summary = this.getStartupSummary();
    this.logger.log(`Environment: ${summary.environment}`);
    this.logger.log(`Port: ${summary.port}`);
  }

  /** Return the startup environment and listening port. */
  getStartupSummary(): { environment: string; port: number } {
    const appConfig = this.configService.get('app');

    return {
      environment: process.env.NODE_ENV || appConfig.node_env,
      port: Number(process.env.PORT) || appConfig.port,
    };
  }
}
