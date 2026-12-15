import { Column, Entity, Index } from "typeorm";
import { Collections } from "@/common";
import { BaseEntity } from "../base";

/**
 * Encrypted-at-rest secret material for a data source.
 *
 * The cleartext secret is NEVER stored here. `encrypted_value` is an AES-256-GCM
 * ciphertext (keyed by ENCRYPTION_KEY) produced by SecretCryptoService. Only the
 * opaque `id` (referenced by data_sources.credential_secret_ref) is ever exposed.
 */
@Entity(Collections.SOURCE_CREDENTIALS)
export class SourceCredential extends BaseEntity {
  @Index()
  @Column({ type: "uuid" })
  organization_id: string;

  @Column({ type: "varchar", length: 64 })
  key_version: string;

  @Column({ type: "text" })
  encrypted_value: string;

  @Column({ type: "timestamptz", nullable: true })
  rotated_at: Date | null;

  @Column({ type: "timestamptz", nullable: true })
  revoked_at: Date | null;
}
