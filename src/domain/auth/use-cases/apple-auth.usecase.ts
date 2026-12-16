import { Injectable } from "@nestjs/common";
import { UserRole, UserStatus, canUserLogin, isAccountVerified } from "@/common";
import { StructuredLogger } from "@/common/logging/structured-logger";
import { UserRepository } from "@/infrastructure/database/user/user.repository";
import { JwtGenerationService } from "@/infrastructure/auth/jwt/jwt-generation.service";
import { SessionService } from "@/infrastructure/auth/session/session.service";
import { AppleOauthService } from "@/infrastructure/apple/apple-oauth.service";
import { UserIdentityRepository } from "@/infrastructure/database/user-identity/user-identity.repository";
import { AuthProvider } from "@/infrastructure/database/user-identity/user-identity.entity";
import { User } from "@/domain/user/entities/user.entity";
import {
  ResponseBuilder,
  createBadRequestError,
  createUnauthenticatedError,
} from "@/common/responses";
import { AppleAuthDto } from "@/presentation/auth/dto";
import { IApiResponse } from "@/common/interface/response.interface";
import { AuthMetadata, GoogleAuthData } from "../interface/auth.interface";
import { EvaluateLoginSecurityUseCase } from "./evaluate-login-security.usecase";

/**
 * AppleAuthUseCase
 * Authenticates (and auto-signs-up) a user via a Sign in with Apple identity token.
 *
 * Identity is keyed by Apple's stable `sub` (stored in `user_identities`), not by
 * email (Apple may relay/private-email and only sends email on first consent).
 * On first sign-in we link the verified identity to an existing local account
 * (matched by verified email) or create a new account (auto-signup). We never
 * trust an unverified Apple email for linking/signup.
 */
@Injectable()
export class AppleAuthUseCase {
  private readonly logger = new StructuredLogger(AppleAuthUseCase.name);

  constructor(
    private readonly userRepo: UserRepository,
    private readonly userIdentityRepo: UserIdentityRepository,
    private readonly jwtService: JwtGenerationService,
    private readonly sessionService: SessionService,
    private readonly appleOauthService: AppleOauthService,
    private readonly evaluateLoginSecurity: EvaluateLoginSecurityUseCase,
  ) {}

  async execute(
    data: AppleAuthDto,
    payload?: AuthMetadata,
  ): Promise<IApiResponse<GoogleAuthData>> {
    this.logger.entry('Executing AppleAuthUseCase', { provider: 'apple' });
    try {
      const tokenPayload = await this.appleOauthService.verifyIdToken(
        data.id_token,
      );

      if (!tokenPayload || !tokenPayload.sub) {
        return ResponseBuilder.error(
          createBadRequestError("Invalid Apple token"),
        );
      }

      const { sub } = tokenPayload;
      const email = tokenPayload.email;
      const emailVerified = tokenPayload.email_verified === true;

      // 1) Resolve by stable provider subject.
      let user = null as Awaited<ReturnType<UserRepository["findByIdDomain"]>>;
      const identity = await this.userIdentityRepo.findByProviderSubject(
        AuthProvider.APPLE,
        sub,
      );

      if (identity) {
        user = await this.userRepo.findByIdDomain(identity.user_id);
        if (!user) {
          return ResponseBuilder.error(
            createBadRequestError("Invalid Apple account"),
          );
        }
      } else {
        // 2) First Apple login for this subject: link by verified email, else auto-signup.
        if (email && emailVerified) {
          user = await this.userRepo.findByEmail(email);
        }

        if (!user) {
          if (!email || !emailVerified) {
            return ResponseBuilder.error(
              createBadRequestError(
                "A verified Apple email is required to create an account",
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
              avatar_url: null,
            } as any),
          );
          this.logger.info("Auto-created user via Apple", {
            userId: user.id,
            email,
          });
        }

        await this.userIdentityRepo.link({
          user_id: user.id,
          provider: AuthProvider.APPLE,
          provider_subject: sub,
          email: email ?? null,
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

      // Trust a verified Apple email to activate an unverified local account.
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

      const device_info = payload?.device_info || "apple-oauth";
      const ip_address = payload?.ip_address || "unknown";

      const security = await this.evaluateLoginSecurity.execute({
        userId: user.id,
        email: user.email,
        ipAddress: ip_address,
        deviceInfo: device_info,
        deviceId: payload?.device_id,
        deviceName: payload?.device_name,
        method: "apple",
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

      this.logger.info("Apple auth successful", {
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
        "Apple authentication successful",
      );
    } catch (error) {
      this.logger.error("Apple auth failed", error);
      return ResponseBuilder.internalError("Apple authentication failed");
    }
  }
}
