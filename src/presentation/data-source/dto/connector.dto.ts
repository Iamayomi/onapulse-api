import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsArray, IsIn, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from "class-validator";

export class ConnectorAuthDto {
  @ApiProperty({ description: "One-time connector credential (never stored in cleartext)." })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  connectorCredential!: string;
}

export class ConnectorHeartbeatDto extends ConnectorAuthDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  agentVersion?: string;

  @ApiPropertyOptional({ type: "object", additionalProperties: true })
  @IsOptional()
  @IsObject()
  capabilities?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  lastErrorCode?: string | null;
}

export class ConnectorEventDto {
  @ApiProperty() @IsString() @IsNotEmpty() eventId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() table?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() op?: string;
  @ApiPropertyOptional({ type: "object", additionalProperties: true }) @IsOptional() @IsObject() payload?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsString() eventTime?: string;
}

export class ConnectorIngestDto extends ConnectorAuthDto {
  @ApiPropertyOptional({ default: "default" }) @IsOptional() @IsString() streamKey?: string;
  @ApiPropertyOptional({ enum: ["snapshot", "cdc", "discovery"] }) @IsOptional() @IsIn(["snapshot", "cdc", "discovery"]) kind?: "snapshot" | "cdc" | "discovery";
  @ApiPropertyOptional({ type: "object", additionalProperties: true }) @IsOptional() @IsObject() checkpoint?: Record<string, unknown>;
  @ApiPropertyOptional({ type: [ConnectorEventDto] }) @IsOptional() @IsArray() events?: ConnectorEventDto[];
}

export class ConnectorDiscoveryDto extends ConnectorAuthDto {
  @ApiPropertyOptional({ type: "array", description: "Discovered schema metadata only (no row values)." })
  @IsOptional()
  @IsArray()
  discoveredSchema?: unknown[];
}
