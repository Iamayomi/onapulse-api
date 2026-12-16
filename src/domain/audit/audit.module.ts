import { Module } from "@nestjs/common";
import { InfrastructureModule } from "@/infrastructure/infrastructure.module";
import { RecordAuditEventUseCase } from "./use-cases/record-audit-event.usecase";

@Module({
  imports: [InfrastructureModule],
  providers: [RecordAuditEventUseCase],
  exports: [RecordAuditEventUseCase],
})
export class AuditModule {}
