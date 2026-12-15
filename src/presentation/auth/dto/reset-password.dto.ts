import { IsEmail, IsString, Length, Matches } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

export class ResetPasswordDto {
  @ApiProperty({
    description: "OTP reference returned from forgot-password endpoint",
    example: "otp_password_reset_abc123",
  })
  @IsString()
  reference!: string;

  @ApiProperty({
    description: "6-letter OTP code received via email (A-Z)",
    example: "ABCDEF",
    minLength: 6,
    maxLength: 6,
  })
  @IsString()
  @Length(6, 6)
  @Matches(/^[A-Za-z]{6}$/, { message: 'otp must be 6 letters (A-Z)' })
  otp!: string;

  @ApiProperty({
    description: "Email address used for the password reset request",
    example: "user@example.com",
    format: "email",
  })
  @IsEmail()
  email!: string;

  @ApiProperty({
    description: "New password (min 8, max 128 characters)",
    example: "NewPassword123!",
    minLength: 8,
    maxLength: 128,
  })
  @IsString()
  @Length(8, 128)
  new_password!: string;
}
