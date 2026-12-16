import type { MigrationInterface, QueryRunner } from "typeorm";

export class Phase3SyncHardening1768161300000 implements MigrationInterface {
  name = "Phase3SyncHardening1768161300000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "data_source_selections" ADD "schema_hash" character varying(128)`);
    await queryRunner.query(`ALTER TABLE "sync_checkpoints" ADD "schema_hash" character varying(128)`);
    await queryRunner.query(`ALTER TABLE "sync_dead_letters" ADD "raw_event" jsonb NOT NULL DEFAULT '{}'`);
    await queryRunner.query(`ALTER TABLE "sync_dead_letters" ADD "replay_count" integer NOT NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "sync_dead_letters" ADD "last_replay_at" TIMESTAMPTZ`);
    await queryRunner.query(`CREATE INDEX "IDX_sdl_unresolved" ON "sync_dead_letters" ("organization_id","data_source_id","resolved_at","created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_sdl_unresolved"`);
    await queryRunner.query(`ALTER TABLE "sync_dead_letters" DROP COLUMN "last_replay_at"`);
    await queryRunner.query(`ALTER TABLE "sync_dead_letters" DROP COLUMN "replay_count"`);
    await queryRunner.query(`ALTER TABLE "sync_dead_letters" DROP COLUMN "raw_event"`);
    await queryRunner.query(`ALTER TABLE "sync_checkpoints" DROP COLUMN "schema_hash"`);
    await queryRunner.query(`ALTER TABLE "data_source_selections" DROP COLUMN "schema_hash"`);
  }
}
