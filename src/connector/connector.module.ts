import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { HttpModule } from "@nestjs/axios";
import { ConnectorRuntimeService } from "./connector-runtime.service";
import { ConnectorControlPlaneClient } from "./connector-control-plane.client";
import { ConnectorSyncService } from "./connector-sync.service";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: [".env.local", ".env"] }),
    HttpModule.register({ timeout: 15000, maxRedirects: 0 }),
  ],
  providers: [ConnectorControlPlaneClient, ConnectorSyncService, ConnectorRuntimeService],
})
export class ConnectorModule {}
