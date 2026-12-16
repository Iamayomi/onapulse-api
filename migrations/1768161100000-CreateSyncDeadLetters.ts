import type { MigrationInterface, QueryRunner } from "typeorm";

export class CreateSyncDeadLetters1768161100000 implements MigrationInterface {
  name = "CreateSyncDeadLetters1768161100000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "sync_dead_letters" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "organization_id" uuid NOT NULL,
        "data_source_id" uuid NOT NULL,
        "connector_id" uuid,
        "stream_key" character varying(255) NOT NULL DEFAULT 'default',
        "event_id" character varying(255),
        "reason" character varying(128) NOT NULL,
        "safe_error_code" character varying(64),
        "payload" jsonb NOT NULL DEFAULT '{}',
        CONSTRAINT "PK_sync_dead_letters_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_sdl_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_sdl_source" FOREIGN KEY ("data_source_id") REFERENCES "data_sources"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_sdl_source_created" ON "sync_dead_letters" ("organization_id","data_source_id","created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "sync_dead_letters"`);
  }
}
