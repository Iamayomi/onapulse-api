import { IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class AppleAuthDto {
  @ApiProperty({
    description: "Apple identity token (JWT) obtained from Sign in with Apple on the client",
    example: "eyJraWQiOiJ...",
  })
  @IsString()
  @IsNotEmpty()
  id_token!: string;

  @ApiPropertyOptional({
    description: "Stable client-generated device identifier (persisted on the client).",
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  device_id?: string;

  @ApiPropertyOptional({
    description: "Human-friendly device name shown in security alerts.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  device_name?: string;
}
