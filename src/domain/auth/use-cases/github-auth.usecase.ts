import { Injectable } from "@nestjs/common";
import { UserRole, UserStatus, canUserLogin, isAccountVerified } from "@/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { JwtGenerationService } from "@/infrastructure/auth/jwt/jwt-generation.service";
import { SessionService } from "@/infrastructure/auth/session/session.service";
import { GitHubOauthService } from "@/infrastructure/github/github-oauth.service";
import { UserIdentityRepository } from "@/infrastructure/database/user-identity/user-identity.repository";
import { AuthProvider } from "@/infrastructure/database/user-identity/user-identity.entity";
import { User } from "@/domain/user/entities/user.entity";
import {
  ResponseBuilder,
  createBadRequestError,
  createUnauthenticatedError,
} from "@/common/responses";
import { GitHubAuthDto } from "@/presentation/auth/dto";
import { IApiResponse } from "@/common/interface/response.interface";
import { AuthMetadata, GoogleAuthData } from "../interface/auth.interface";
import { EvaluateLoginSecurityUseCase } from "./evaluate-login-security.usecase";

/**
 * GitHubAuthUseCase
 * Authenticates (and auto-signs-up) a user via a GitHub OAuth authorization code.
 *
 * Identity is keyed by GitHub's stable user id (`sub`), not by email. On first
 * sign-in we link the verified identity to an existing local account (matched by
 * verified email) or create a new account (auto-signup). We never trust an
 * unverified email for account linking.
 */
@Injectable()
export class GitHubAuthUseCase {
  private readonly logger = new StructuredLogger(GitHubAuthUseCase.name);

  constructor(
    private readonly userRepo: UserRepository,
    private readonly userIdentityRepo: UserIdentityRepository,
    private readonly jwtService: JwtGenerationService,
    private readonly sessionService: SessionService,
    private readonly githubOauthService: GitHubOauthService,
    private readonly evaluateLoginSecurity: EvaluateLoginSecurityUseCase,
  ) {}

  async execute(
    data: GitHubAuthDto,
    payload?: AuthMetadata,
  ): Promise<IApiResponse<GoogleAuthData>> {
    this.logger.entry('Executing GitHubAuthUseCase', { provider: 'github' });
    try {
      const profile = await this.githubOauthService.authenticate(data.code);
      if (!profile || !profile.email || !profile.sub) {
        return ResponseBuilder.error(
          createBadRequestError("Invalid GitHub authorization"),
        );
      }

      const { sub, email } = profile;
      const emailVerified = profile.email_verified === true;

      // 1) Resolve by stable provider subject.
      let user = null as Awaited<ReturnType<UserRepository["findByIdDomain"]>>;
      const identity = await this.userIdentityRepo.findByProviderSubject(
        AuthProvider.GITHUB,
        sub,
      );

      if (identity) {
        user = await this.userRepo.findByIdDomain(identity.user_id);
        if (!user) {
          return ResponseBuilder.error(
            createBadRequestError("Invalid GitHub account"),
          );
        }
      } else {
        // 2) First GitHub login for this subject: link by verified email, else auto-signup.
        if (emailVerified) {
          user = await this.userRepo.findByEmail(email);
        }

        if (!user) {
          if (!emailVerified) {
            return ResponseBuilder.error(
              createBadRequestError(
                "A verified GitHub email is required to create an account",
              ),
            );
          }
          user = await this.userRepo.createDomain(
            User.create({
              email,
              password_hash: null,
              roles: [UserRole.USER],
              email_verified: true,
              phone_verified: false,
              status: UserStatus.ACTIVE,
              temp_password: false,
              avatar_url: profile.avatar_url ?? null,
            } as any),
          );
          this.logger.info("Auto-created user via GitHub", {
            userId: user.id,
            email,
          });
        }

        await this.userIdentityRepo.link({
          user_id: user.id,
          provider: AuthProvider.GITHUB,
          provider_subject: sub,
          email,
          email_verified: emailVerified,
        });
      }

      const loginAllowed = canUserLogin(user.status) && isAccountVerified(user);
      if (!loginAllowed) {
        return ResponseBuilder.error(
          createUnauthenticatedError(
            user.status === UserStatus.PENDING_VERIFICATION
              ? "Please verify your email address before signing in."
              : `Account is ${user.status}. Please contact support.`,
          ),
        );
      }

      // Trust a verified GitHub email to activate an unverified local account.
      if (!user.email_verified && emailVerified) {
        user = await this.userRepo.save(
          user.update({ email_verified: true, status: UserStatus.ACTIVE }),
        );
      }

      const tokens = await this.jwtService.generateTokens({
        id: user.id,
        email: user.email,
        roles: user.roles,
      });

      const device_info = payload?.device_info || "github-oauth";
      const ip_address = payload?.ip_address || "unknown";

      const security = await this.evaluateLoginSecurity.execute({
        userId: user.id,
        email: user.email,
        ipAddress: ip_address,
        deviceInfo: device_info,
        deviceId: payload?.device_id,
        deviceName: payload?.device_name,
        method: "github",
      });

      const session = await this.sessionService.createSession({
        user_id: user.id,
        device_info,
        ip_address,
        device_id: payload?.device_id,
        device_name: payload?.device_name,
        refresh_token: tokens.refresh_token,
        access_jti: tokens.access_jti,
        refresh_jti: tokens.refresh_jti,
      });

      this.logger.info("GitHub auth successful", {
        userId: user.id,
        email: user.email,
        isNewDevice: security.isNewDevice,
        isNewIp: security.isNewIp,
      });

      return ResponseBuilder.success(
        {
          user: user.toJSON(),
          tokens: {
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_in: tokens.expires_in,
            token_type: tokens.token_type,
          },
          session_id: session.session_id,
        },
        "GitHub authentication successful",
      );
    } catch (error) {
      this.logger.error("GitHub auth failed", error);
      return ResponseBuilder.internalError("GitHub authentication failed");
    }
  }
}
