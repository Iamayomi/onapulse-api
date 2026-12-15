import { Module } from "@nestjs/common";
import { InfrastructureModule } from "@/infrastructure/infrastructure.module";
import { StoreOtpUseCase } from "./use-cases/store-otp.usecase";
import { VerifyOtpUseCase } from "./use-cases/verify-otp.usecase";
import { VerifyOtpReferenceUseCase } from "./use-cases/verify-otp-reference.usecase";
import { SendOtpToEmailUseCase } from "./use-cases/send-otp-to-email.usecase";
import { ResendModule } from "@/infrastructure/resend/resend.module";
import { OtpUtil } from "@/common/utils/otp.util";
import { OtpPolicy } from "./policies/otp.policy";

@Module({
  imports: [InfrastructureModule, ResendModule],
  providers: [
    StoreOtpUseCase,
    VerifyOtpUseCase,
    VerifyOtpReferenceUseCase,
    SendOtpToEmailUseCase,
    OtpUtil,
    OtpPolicy,
  ],
  exports: [
    StoreOtpUseCase,
    VerifyOtpUseCase,
    VerifyOtpReferenceUseCase,
    SendOtpToEmailUseCase,
    OtpPolicy,
  ],
})
export class OtpModule {}
