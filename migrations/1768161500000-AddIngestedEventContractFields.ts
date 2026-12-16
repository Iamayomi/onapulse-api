import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddIngestedEventContractFields1768161500000 implements MigrationInterface {
  name = "AddIngestedEventContractFields1768161500000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ingested_events" ADD "contract_version" integer NOT NULL DEFAULT 1`);
    await queryRunner.query(`ALTER TABLE "ingested_events" ADD "source_position" character varying(255)`);
    await queryRunner.query(`CREATE INDEX "IDX_ingested_events_source_table_time" ON "ingested_events" ("organization_id","data_source_id","table_name","source_event_time")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_ingested_events_source_table_time"`);
    await queryRunner.query(`ALTER TABLE "ingested_events" DROP COLUMN "source_position"`);
    await queryRunner.query(`ALTER TABLE "ingested_events" DROP COLUMN "contract_version"`);
  }
}
