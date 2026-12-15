import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ConnectorRuntimeService } from "./connector-runtime.service";
import { ConnectorControlPlaneClient } from "./connector-control-plane.client";
import { ConnectorSyncService } from "./connector-sync.service";

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true })],
  providers: [ConnectorControlPlaneClient, ConnectorSyncService, ConnectorRuntimeService],
})
export class ConnectorModule {}
