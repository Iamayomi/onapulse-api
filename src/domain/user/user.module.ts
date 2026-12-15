import { Module } from "@nestjs/common";
import { InfrastructureModule } from "@/infrastructure/infrastructure.module";
import { OtpUtil } from "@/common/utils/otp.util";
import { RolesUtil } from "@/common/utils/roles.util";
import { GetUserUseCase } from "./use-cases/get-user.usecase";
import { GetCurrentUserUseCase } from "./use-cases/get-current-user.usecase";
import { GetUserByEmailUseCase } from "./use-cases/get-user-by-email.usecase";
import { SuspendUserUseCase } from "./use-cases/suspend-user.usecase";
import { ActivateUserUseCase } from "./use-cases/activate-user.usecase";
import { ListUsersUseCase } from "./use-cases/list-users.usecase";
import { DeleteAccountUseCase } from "./use-cases/delete-account.usecase";
import { RestoreUserUseCase } from "./use-cases/restore-user.usecase";
import { UpdateUserUseCase } from "./use-cases/update-user.usecase";
import { UserPolicy } from "./policies/user.policy";

@Module({
  imports: [InfrastructureModule],
  providers: [
    GetUserUseCase,
    GetCurrentUserUseCase,
    GetUserByEmailUseCase,
    SuspendUserUseCase,
    ActivateUserUseCase,
    ListUsersUseCase,
    DeleteAccountUseCase,
    RestoreUserUseCase,
    UpdateUserUseCase,
    UserPolicy,
    OtpUtil,
    RolesUtil,
  ],
  exports: [
    GetUserUseCase,
    GetCurrentUserUseCase,
    GetUserByEmailUseCase,
    SuspendUserUseCase,
    ActivateUserUseCase,
    ListUsersUseCase,
    DeleteAccountUseCase,
    RestoreUserUseCase,
    UpdateUserUseCase,
    UserPolicy,
  ],
})
export class UserModule {}
