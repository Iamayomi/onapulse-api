import { Entity, Column, Index } from 'typeorm';
import { Collections, UserRole, UserStatus } from '@/common';
import { BaseEntity } from '../base';

@Entity(Collections.USERS)
@Index(['email'], { unique: true, where: 'deleted_at IS NULL' })
export class User extends BaseEntity {
  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  password_hash: string | null;

  @Column({ type: 'simple-array', default: [UserRole.USER] })
  roles: UserRole[];

  @Column({ type: 'boolean', default: false })
  email_verified: boolean;

  @Column({ type: 'boolean', default: false })
  phone_verified: boolean;

  @Column({
    type: 'varchar',
    length: 20,
    default: UserStatus.PENDING_VERIFICATION,
  })
  status: UserStatus;

  @Column({ type: 'boolean', default: false })
  temp_password: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  last_login_at: Date | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  avatar_url: string | null;
}
