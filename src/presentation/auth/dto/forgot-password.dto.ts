import { IsEmail } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

export class ForgotPasswordDto {
  @ApiProperty({
    description: "Email address to receive password reset OTP",
    example: "user@example.com",
    format: "email",
  })
  @IsEmail()
  email!: string;
}
