import { Module } from "@nestjs/common";
import { InfrastructureModule } from "@/infrastructure/infrastructure.module";
import { OtpModule } from "@/domain/otp/otp.module";
import { AuditModule } from "@/domain/audit/audit.module";
import { ResendModule } from "@/infrastructure/resend/resend.module";
import { PasswordUtils } from "@/common/utils/password.utils";
import { OtpUtil } from "@/common/utils/otp.util";
import { EvaluateLoginSecurityUseCase } from "./use-cases/evaluate-login-security.usecase";
import { LoginUseCase } from "./use-cases/login.usecase";
import { RegisterUseCase } from "./use-cases/register.usecase";
import { RefreshTokenUseCase } from "./use-cases/refresh-token.usecase";
import { LogoutUseCase } from "./use-cases/logout.usecase";
import { ForgotPasswordUseCase } from "./use-cases/forgot-password.usecase";
import { ResetPasswordUseCase } from "./use-cases/reset-password.usecase";
import { ChangePasswordUseCase } from "./use-cases/change-password.usecase";
import { VerifyEmailUseCase } from "./use-cases/verify-email.usecase";
import { GoogleAuthUseCase } from "./use-cases/google-auth.usecase";
import { GitHubAuthUseCase } from "./use-cases/github-auth.usecase";
import { AppleAuthUseCase } from "./use-cases/apple-auth.usecase";
import { ResendVerificationUseCase } from "./use-cases/resend-verification.usecase";
import { AuthPolicy } from "./policies/auth.policy";

@Module({
  imports: [InfrastructureModule, AuditModule, ResendModule, OtpModule],
  providers: [
    LoginUseCase,
    RegisterUseCase,
    RefreshTokenUseCase,
    LogoutUseCase,
    ForgotPasswordUseCase,
    ResetPasswordUseCase,
    ChangePasswordUseCase,
    VerifyEmailUseCase,
    GoogleAuthUseCase,
    GitHubAuthUseCase,
    AppleAuthUseCase,
    ResendVerificationUseCase,
    EvaluateLoginSecurityUseCase,
    PasswordUtils,
    OtpUtil,
    AuthPolicy,
  ],
  exports: [
    LoginUseCase,
    RegisterUseCase,
    RefreshTokenUseCase,
    LogoutUseCase,
    ForgotPasswordUseCase,
    ResetPasswordUseCase,
    ChangePasswordUseCase,
    VerifyEmailUseCase,
    GoogleAuthUseCase,
    GitHubAuthUseCase,
    AppleAuthUseCase,
    ResendVerificationUseCase,
    AuthPolicy,
  ],
})
export class AuthModule {}
