import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { Type } from "class-transformer";
import { MembershipRole } from "@/common";

export class OrganizationIdParamDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  organizationId!: string;
}

export class OrganizationMemberParamDto extends OrganizationIdParamDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  memberUserId!: string;
}

export class CreateOrganizationDto {
  @ApiProperty({ example: "Acme Payments" })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: "acme-payments" })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  slug?: string;
}

export class AddOrganizationMemberDto {
  @ApiProperty({ example: "member@example.com" })
  @IsEmail()
  email!: string;

  @ApiProperty({ enum: MembershipRole, example: MembershipRole.ANALYST })
  @IsEnum(MembershipRole)
  role!: MembershipRole;
}

export class UpdateOrganizationMemberRoleDto {
  @ApiProperty({ enum: MembershipRole, example: MembershipRole.ADMIN })
  @IsEnum(MembershipRole)
  role!: MembershipRole;
}

export class TransferOrganizationOwnershipDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  newOwnerUserId!: string;
}

export class ListOrganizationMembersQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
