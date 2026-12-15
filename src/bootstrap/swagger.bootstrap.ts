import { INestApplication, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from "@nestjs/swagger";
import fs from "fs";
import { AppConfig, EnvironmentConfig, SwaggerConfig } from "../config";
import { ISwaggerBootstrap } from "./bootstrap.interface";

/**
 * Swagger Bootstrap Service
 * Handles Swagger/OpenAPI documentation setup
 */
@Injectable()
export class SwaggerBootstrap implements ISwaggerBootstrap {
  private readonly logger = new Logger(SwaggerBootstrap.name);

  constructor(
    private readonly configService: ConfigService<EnvironmentConfig, true>,
  ) {}

  /**
   * Setup Swagger documentation
   */
  setupSwagger(app: INestApplication): void {
    if (!this.isSwaggerEnabled()) {
      this.logger.log("Swagger documentation is disabled");
      return;
    }

    try {
      const config = this.getSwaggerConfig();
      const document = SwaggerModule.createDocument(app, config, {
        deepScanRoutes: true,
      });
      this.addGlobalResponses(document);

      // Store document globally for JSON endpoint

      const swaggerConfig = this.configService.get<SwaggerConfig>("swagger");

      // Serve OpenAPI JSON at /api/docs/openapi.json (for Mintlify)
      app.use(`${swaggerConfig.path}/openapi.json`, (req: any, res: any) => {
        res.setHeader("Content-Type", "application/json");
        res.send(document);
      });

      SwaggerModule.setup(swaggerConfig.path, app, document, {
        swaggerOptions: {
          persistAuthorization: true,
          tagsSorter: "alpha",
          operationsSorter: "method",
          docExpansion: "none",
          filter: true,
          displayRequestDuration: true,
          tryItOutEnabled: true,
          defaultModelsExpandDepth: -1,
        },
        customSiteTitle: "Onapulse API Documentation",
        customfavIcon: "/favicon.ico",
        customCss: `
          .swagger-ui .topbar { display: none }
          .swagger-ui .info { margin: 20px 0 }
          .swagger-ui .scheme-container { margin: 20px 0 }
          .swagger-ui .info .title { color: #0e1e86ff }
        `,
        customCssUrl: "",
      });

      this.exportOpenApiSpec(document);

      this.logger.log(
        `Swagger documentation mounted at: /${swaggerConfig.path}`,
      );
      this.logger.log(
        `OpenAPI JSON available at: /${swaggerConfig.path}/openapi.json`,
      );
    } catch (error) {
      this.logger.error("Failed to setup Swagger documentation:", error);
    }
  }

  /**
   * Get Swagger configuration
   */
  getSwaggerConfig(): Omit<OpenAPIObject, "paths"> {
    const swaggerConfig = this.configService.get<SwaggerConfig>("swagger");

    const description = `
${swaggerConfig.description}

## Response Format

Every response follows this structure.

### Success

\`\`\`json
{
  "success": true,
  "statusCode": 200,
  "message": "Success",
  "data": {},
  "timestamp": "2026-07-23T16:00:00Z",
  "requestId": "req_xxx"
}
\`\`\`

### Error

\`\`\`json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "code": "BAD_REQUEST",
  "validationError": [
    { "field": "email", "message": "Email is required" }
  ],
  "path": "/api/v1/auth/login",
  "timestamp": "2026-07-23T16:00:00Z",
  "requestId": "req_xxx"
}
\`\`\`

### Error Codes

| Code | Status | Description |
|------|--------|-------------|
| \`BAD_REQUEST\` | 400 | Invalid request body or parameters. Also the status for DTO validation failures — see \`configureValidation()\` |
| \`UNAUTHENTICATED\` | 401 | Missing or invalid authentication |
| \`FORBIDDEN\` | 403 | Insufficient permissions |
| \`NOT_FOUND\` | 404 | Resource does not exist |
| \`ALREADY_EXISTS\` | 409 | Resource already exists |
| \`UNPROCESSABLE_ENTITY\` | 422 | Reserved. DTO validation currently returns 400, not 422 |
| \`TOO_MANY_REQUESTS\` | 429 | Rate limit exceeded |
| \`INTERNAL\` | 500 | Unexpected server error |
| \`SERVICE_UNAVAILABLE\` | 503 | Service temporarily unavailable |
    `.trim();

    const config = new DocumentBuilder()
      .setTitle(swaggerConfig.title)
      .setDescription(description)
      .setVersion(swaggerConfig.version)
      .setContact(
        "Onapulse Team",
        "https://onapulse.app",
        "dev@onapulse.app",
      )
      .setLicense("UNLICENSED", "https://opensource.org/licenses/UNLICENSED")
      .addServer("/", "Current Origin")
      .addBearerAuth(
        {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
          name: "Authorization",
          description: "JWT token. Format: Bearer {token}",
          in: "header",
        },
        "JWT-auth",
      )
      .addApiKey(
        {
          type: "apiKey",
          name: "X-API-Key",
          in: "header",
          description: "API Key for authentication",
        },
        "API-Key",
      )
      .addApiKey(
        {
          type: "apiKey",
          name: "X-Request-Id",
          in: "header",
          description: "Request tracing identifier",
        },
        "RequestId",
      )
      .build();

    config.components = config.components || {};
    config.components.schemas = {
      ...config.components.schemas,
      ...this.buildSchemas(),
    };

    return config;
  }

  /**
   * Build reusable OpenAPI schemas
   */
  private buildSchemas(): Record<string, unknown> {
    const ErrorResponse = {
      type: "object",
      required: ["success", "statusCode", "error", "timestamp", "path"],
      properties: {
        success: { type: "boolean", example: false },
        statusCode: { type: "integer", example: 400 },
        error: {
          type: "object",
          required: ["code", "message"],
          description:
            "Machine-readable error code plus a human-readable message. Match " +
            "IErrorDetails in src/common/interface/response.interface.ts.",
          properties: {
            code: {
              type: "string",
              example: "VALIDATION_ERROR",
              description:
                "Stable, branchable code. Status-derived when the exception did " +
                "not supply one (e.g. NOT_FOUND, UNAUTHENTICATED, " +
                "RATE_LIMIT_EXCEEDED).",
            },
            message: {
              type: "string",
              example: "Validation failed: email",
            },
            details: {
              type: "object",
              description:
                "Present on validation errors. `fields` lists the offending " +
                "properties.",
              properties: {
                fields: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      field: { type: "string", example: "email" },
                      message: {
                        type: "string",
                        example: "Email is invalid",
                      },
                    },
                  },
                },
              },
            },
          },
        },
        path: { type: "string", example: "/api/v1/users" },
        requestId: { type: "string", example: "req_01J7M9..." },
        timestamp: { type: "string", format: "date-time" },
      },
      example: {
        success: false,
        statusCode: 400,
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed: email",
          details: {
            fields: [
              { field: "email", message: "Email is invalid" },
            ],
          },
        },
        path: "/api/v1/auth/email-otp/request",
        timestamp: "2026-07-23T16:00:00Z",
        requestId: "req_xxxxx",
      },
    };

    const SuccessResponse = {
      type: "object",
      required: ["success", "statusCode", "message", "timestamp"],
      properties: {
        success: { type: "boolean", example: true },
        statusCode: { type: "integer", example: 200 },
        message: { type: "string", example: "User retrieved successfully" },
        data: { type: "object", additionalProperties: true },
        timestamp: { type: "string", format: "date-time" },
        requestId: { type: "string", example: "req_xxx" },
      },
      example: {
        success: true,
        statusCode: 200,
        message: "User retrieved successfully",
        data: {
          id: "a8d4b9e2-7b84-4f74-93d6-5d8a3d3d5b9c",
          firstName: "Ayomide",
          lastName: "Segun",
          email: "ayomide@example.com",
        },
        timestamp: "2026-07-23T15:45:00.000Z",
        requestId: "req_xxx",
      },
    };

    const PaginationMeta = {
      type: "object",
      properties: {
        page: { type: "integer", example: 1 },
        limit: { type: "integer", example: 10 },
        total: { type: "integer", example: 250 },
        totalPages: { type: "integer", example: 25 },
        hasNext: { type: "boolean", example: true },
        hasPrevious: { type: "boolean", example: false },
      },
    };

    const PaginatedResponse = {
      allOf: [
        { $ref: "#/components/schemas/SuccessResponse" },
        {
          type: "object",
          properties: {
            meta: { $ref: "#/components/schemas/PaginationMeta" },
          },
        },
      ],
      example: {
        success: true,
        statusCode: 200,
        message: "Users retrieved successfully",
        data: [
          { id: "1", name: "John" },
          { id: "2", name: "Jane" },
        ],
        meta: {
          page: 1,
          limit: 10,
          total: 250,
          totalPages: 25,
          hasNext: true,
          hasPrevious: false,
        },
        timestamp: "2026-07-23T15:45:00.000Z",
      },
    };

    const CreatedResponse = {
      allOf: [
        { $ref: "#/components/schemas/SuccessResponse" },
        {
          type: "object",
          properties: {
            statusCode: { type: "integer", example: 201 },
          },
        },
      ],
      example: {
        success: true,
        statusCode: 201,
        message: "Account created successfully",
        data: { id: "123", email: "john@example.com" },
        timestamp: "2026-07-23T15:45:00.000Z",
      },
    };

    const NoContentResponse = {
      type: "object",
      example: {
        success: true,
        statusCode: 200,
        message: "User deleted successfully",
        timestamp: "2026-07-23T15:45:00.000Z",
      },
    };

    return {
      ErrorResponse,
      SuccessResponse,
      PaginationMeta,
      PaginatedResponse,
      CreatedResponse,
      NoContentResponse,
    };
  }

  /**
   * Add global responses to all endpoints
   */
  private addGlobalResponses(document: OpenAPIObject): void {
    const errorStatuses = [
      "400",
      "401",
      "403",
      "404",
      "409",
      "422",
      "429",
      "500",
      "503",
    ];
    const errorDescriptions: Record<string, string> = {
      "400": "Bad Request",
      "401": "Unauthorized",
      "403": "Forbidden",
      "404": "Not Found",
      "409": "Conflict",
      "422": "Unprocessable Entity",
      "429": "Too Many Requests",
      "500": "Internal Server Error",
      "503": "Service Unavailable",
    };

    const paths = document.paths || {};
    Object.values(paths).forEach(pathItem => {
      if (!pathItem) return;
      Object.values(pathItem).forEach(operation => {
        if (!operation || typeof operation !== "object") return;
        const op = operation as { responses?: Record<string, unknown> };
        if (!op.responses) return;

        errorStatuses.forEach(status => {
          if (!op.responses[status]) {
            op.responses[status] = {
              description: errorDescriptions[status] || "Error",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ErrorResponse" },
                },
              },
            };
          }
        });
      });
    });
  }

  /**
   * Check if Swagger should be enabled
   */
  isSwaggerEnabled(): boolean {
    const swaggerConfig = this.configService.get<SwaggerConfig>("swagger");
    return swaggerConfig.enabled;
  }

  /**
   * Get Swagger URL
   */
  getSwaggerUrl(): string {
    const swaggerConfig = this.configService.get<SwaggerConfig>("swagger");
    const appConfig = this.configService.get<AppConfig>("app");
    return `http://localhost:${appConfig.port}/${swaggerConfig.path}`;
  }

  /**
   * Generate OpenAPI JSON
   */
  generateOpenApiJson(app: INestApplication): OpenAPIObject {
    const config = this.getSwaggerConfig();
    const document = SwaggerModule.createDocument(app, config, {
      deepScanRoutes: true,
    });
    this.addGlobalResponses(document);
    return document;
  }

  /**
   * Export OpenAPI spec to JSON and YAML files
   */
  exportOpenApiSpec(document: OpenAPIObject): void {
    try {
      const jsonPath = "openapi.json";
      fs.writeFileSync(jsonPath, JSON.stringify(document, null, 2));
      this.logger.log(`OpenAPI JSON exported to: ${jsonPath}`);

      this.exportYaml(document);
    } catch (error) {
      this.logger.error("Failed to export OpenAPI spec:", error);
    }
  }

  /**
   * Export OpenAPI spec to YAML file
   */
  private exportYaml(document: OpenAPIObject): void {
    try {
      // Dynamic require for js-yaml (optional dependency)
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const yaml: { dump: (obj: unknown) => string } = require("js-yaml");
      const yamlPath = "openapi.yaml";
      fs.writeFileSync(yamlPath, yaml.dump(document));
      this.logger.log(`OpenAPI YAML exported to: ${yamlPath}`);
    } catch {
      this.logger.debug("js-yaml not available, skipping YAML export");
    }
  }
}
