import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddIngestedEventMetadata1768160900000 implements MigrationInterface {
  name = "AddIngestedEventMetadata1768160900000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ingested_events" ADD "schema_version" character varying(64)`);
    await queryRunner.query(`ALTER TABLE "ingested_events" ADD "source_event_time" TIMESTAMPTZ`);
    await queryRunner.query(`ALTER TABLE "ingested_events" ADD "mapped_payload" jsonb NOT NULL DEFAULT '{}'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ingested_events" DROP COLUMN "mapped_payload"`);
    await queryRunner.query(`ALTER TABLE "ingested_events" DROP COLUMN "source_event_time"`);
    await queryRunner.query(`ALTER TABLE "ingested_events" DROP COLUMN "schema_version"`);
  }
}
