import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { TypeOrmBaseRepository } from "../base";
import { AuthProvider, UserIdentity } from "./user-identity.entity";

export interface CreateUserIdentityInput {
  user_id: string;
  provider: AuthProvider;
  provider_subject: string;
  email?: string | null;
  email_verified?: boolean;
}

@Injectable()
export class UserIdentityRepository extends TypeOrmBaseRepository<UserIdentity> {
  constructor(
    @InjectRepository(UserIdentity)
    private readonly repo: Repository<UserIdentity>,
  ) {
    super(repo);
  }

  async findByProviderSubject(
    provider: AuthProvider,
    providerSubject: string,
  ): Promise<UserIdentity | null> {
    return this.repo.findOne({
      where: { provider, provider_subject: providerSubject },
    });
  }

  async findByUserAndProvider(
    userId: string,
    provider: AuthProvider,
  ): Promise<UserIdentity | null> {
    return this.repo.findOne({ where: { user_id: userId, provider } });
  }

  async link(input: CreateUserIdentityInput): Promise<UserIdentity> {
    const existing = await this.findByProviderSubject(
      input.provider,
      input.provider_subject,
    );
    if (existing) {
      // Idempotent: if it's already linked to this user, refresh profile fields.
      if (existing.user_id !== input.user_id) {
        throw new Error("This provider identity is already linked to another user");
      }
      existing.email = input.email ?? existing.email;
      existing.email_verified = input.email_verified ?? existing.email_verified;
      return this.repo.save(existing);
    }

    const entity = this.repo.create({
      user_id: input.user_id,
      provider: input.provider,
      provider_subject: input.provider_subject,
      email: input.email ?? null,
      email_verified: input.email_verified ?? false,
    });
    return this.repo.save(entity);
  }
}
