import { IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class GitHubAuthDto {
  @ApiProperty({
    description:
      "GitHub OAuth authorization code obtained from the GitHub sign-in redirect",
    example: "abc123def456",
  })
  @IsString()
  @IsNotEmpty()
  code!: string;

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
