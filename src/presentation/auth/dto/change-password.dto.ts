import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class ChangePasswordDto {
  @ApiPropertyOptional({
    description:
      "Current password. Required only when the account already has a password. Omit for social (Google) accounts to set a password for the first time.",
    example: "CurrentPass123!",
  })
  @IsOptional()
  @IsString()
  current_password?: string;

  @ApiProperty({
    description: "New password (min 8, max 128 characters)",
    example: "NewPassword123!",
    minLength: 8,
    maxLength: 128,
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  new_password: string;
}
