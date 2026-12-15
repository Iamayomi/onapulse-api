import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateUserIdentities1768160500000 implements MigrationInterface {
  name = "CreateUserIdentities1768160500000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "user_identities" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "user_id" uuid NOT NULL,
        "provider" character varying(32) NOT NULL,
        "provider_subject" character varying(255) NOT NULL,
        "email" character varying(255),
        "email_verified" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_user_identities_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_user_identities_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_user_identities_provider_subject" ON "user_identities" ("provider", "provider_subject") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_user_identities_user_provider" ON "user_identities" ("user_id", "provider") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_user_identities_user_id" ON "user_identities" ("user_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "user_identities"`);
  }
}
