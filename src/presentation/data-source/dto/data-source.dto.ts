import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { DataSourceEngine, DataSourceTlsMode, SensitiveFieldAction } from "@/common";

export class OrgParamDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  organizationId!: string;
}

export class DataSourceParamDto extends OrgParamDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  dataSourceId!: string;
}

export class RegisterDataSourceDto {
  @ApiProperty({ example: "Prod payments DB" })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ enum: DataSourceEngine, default: DataSourceEngine.POSTGRESQL })
  @IsEnum(DataSourceEngine)
  engine!: DataSourceEngine;

  @ApiPropertyOptional({ example: "db.example.com" })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  host?: string;

  @ApiPropertyOptional({ example: 5432 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  port?: number;

  @ApiPropertyOptional({ example: "payments" })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  database_name?: string;

  @ApiPropertyOptional({ enum: DataSourceTlsMode, default: DataSourceTlsMode.REQUIRE })
  @IsOptional()
  @IsEnum(DataSourceTlsMode)
  tls_mode?: DataSourceTlsMode;

  @ApiPropertyOptional({
    description:
      "Secret connection credential/URI. Accepted only at creation/rotation; NEVER returned.",
    example: "postgresql://readonly:***@db.example.com:5432/payments",
  })
  @IsOptional()
  @IsString()
  @MaxLength(4096)
  credential?: string;

  @ApiPropertyOptional({
    description: "Engine-specific, versioned options (no plaintext secrets).",
    example: { configVersion: 1 },
  })
  @IsOptional()
  @IsObject()
  source_config?: Record<string, unknown>;
}


export class RotateDataSourceCredentialDto {
  @ApiProperty({
    description: "New secret connection credential/URI. Accepted only for rotation; NEVER returned.",
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  credential!: string;
}


export class SelectionTableDto {
  @ApiPropertyOptional({ example: "public" })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  schema?: string;

  @ApiProperty({ example: "payments" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ type: [String], description: "Selected columns; empty/omit = all (subject to sensitive rules)" })
  @IsOptional()
  columns?: string[];
}

export class SensitiveFieldRuleDto {
  @ApiProperty({ example: "payments" })
  @IsString()
  @IsNotEmpty()
  table!: string;

  @ApiProperty({ example: "card_number" })
  @IsString()
  @IsNotEmpty()
  field!: string;

  @ApiProperty({ enum: SensitiveFieldAction })
  @IsEnum(SensitiveFieldAction)
  action!: SensitiveFieldAction;
}

export class UpdateDataSourceSelectionDto {
  @ApiProperty({ type: [SelectionTableDto] })
  @IsNotEmpty()
  selectedTables!: SelectionTableDto[];

  @ApiPropertyOptional({ type: [SensitiveFieldRuleDto] })
  @IsOptional()
  sensitiveFields?: SensitiveFieldRuleDto[];
}
