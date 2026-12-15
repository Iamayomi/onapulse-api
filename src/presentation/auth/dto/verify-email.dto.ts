import { IsEmail, IsString, Length, Matches } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

export class VerifyEmailDto {
  @ApiProperty({
    description: "OTP reference returned from register endpoint",
    example: "otp_email_verification_xyz789",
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
    description: "Email address to verify",
    example: "user@example.com",
    format: "email",
  })
  @IsEmail()
  email!: string;
}
