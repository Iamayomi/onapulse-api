import { IsString, IsNotEmpty, IsOptional, MaxLength } from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class GoogleAuthDto {
  @ApiProperty({
    description:
      "Google ID token obtained from Google Sign-In client-side flow",
    example: "eyJhbGciOiJSUzI1NiIs...",
  })
  @IsString()
  @IsNotEmpty()
  id_token!: string;

  @ApiPropertyOptional({ description: "Stable client-generated device identifier (persisted on the client)." })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  device_id?: string;

  @ApiPropertyOptional({ description: "Human-friendly device name shown in security alerts." })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  device_name?: string;
}
