import { Module } from '@nestjs/common';

import { ApplicationBootstrap } from './application.bootstrap';
import { SwaggerBootstrap } from './swagger.bootstrap';

/**
 * Bootstrap Module
 * Provides the application and Swagger bootstrap services.
 */
@Module({
  providers: [ApplicationBootstrap, SwaggerBootstrap],
  exports: [ApplicationBootstrap, SwaggerBootstrap],
})
export class BootstrapModule {}
