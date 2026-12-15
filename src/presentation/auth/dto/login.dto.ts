import { IsEmail, IsOptional, IsString, MaxLength } from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class LoginDto {
  @ApiProperty({
    description: "Registered email address",
    example: "user@example.com",
    format: "email",
  })
  @IsEmail()
  email!: string;

  @ApiProperty({
    description: "Account password",
    example: "Password123!",
  })
  @IsString()
  password!: string;

  @ApiPropertyOptional({
    description:
      "Stable client-generated device identifier (persisted on the client). Used for new-device security detection; not biometric.",
    example: "d7a2f6d0-6f2a-4d8d-9a2b-0d6f8b2c1a11",
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  device_id?: string;

  @ApiPropertyOptional({
    description: "Human-friendly device name shown in security alerts.",
    example: "Chrome on macOS",
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  device_name?: string;
}
