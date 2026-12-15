import { Module } from "@nestjs/common";
import { InfrastructureModule } from "@/infrastructure/infrastructure.module";
import { RecordAuditEventService } from "./record-audit-event.service";

@Module({
  imports: [InfrastructureModule],
  providers: [RecordAuditEventService],
  exports: [RecordAuditEventService],
})
export class AuditModule {}
