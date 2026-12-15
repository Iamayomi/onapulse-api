import { Controller, Get } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Public } from "@/common/decorators/auth.decorator";

@ApiTags("Health")
@Controller()
export class HealthController {
  @Public()
  @Get("health")
  @ApiOperation({ summary: "Liveness/health check" })
  health() {
    return {
      status: "ok",
      service: "onapulse-api",
      timestamp: new Date().toISOString(),
    };
  }
}
