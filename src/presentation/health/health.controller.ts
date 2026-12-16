import { Controller, Get } from "@nestjs/common";
import { ApiInternalServerErrorResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Public } from "@/common/decorators/auth.decorator";

@ApiTags("Health")
@Controller()
export class HealthController {
  @Public()
  @Get("health")
  @ApiOperation({
    summary: "Liveness/health check",
    description: `
**Service Health Check**

Lightweight liveness endpoint used by load balancers, uptime monitors, and deployment checks.

**Process:**
1. Receives an unauthenticated HTTP GET request
2. Returns a static healthy response with service name and current server timestamp
3. Does not perform deep dependency checks (database/queue/external services)

**Use Cases:**
- Container/orchestrator liveness probes
- Load balancer health checks
- Quick smoke test after deployment

**Notes:**
- This endpoint is public (no authentication required)
- A \`200 OK\` response indicates the API process is running and able to handle requests
- For dependency-level readiness, use a dedicated readiness endpoint if/when added

**Error Handling:**
- \`500\`: Internal server error (unexpected runtime failure)
    `,
  })
  @ApiOkResponse({
    description: "Service is running",
    schema: {
      example: {
        status: "ok",
        service: "onapulse-api",
        timestamp: "2024-01-01T00:00:00.000Z",
      },
    },
  })
  @ApiInternalServerErrorResponse({ description: "Internal server error" })
  health() {
    return {
      status: "ok",
      service: "onapulse-api",
      timestamp: new Date().toISOString(),
    };
  }
}
