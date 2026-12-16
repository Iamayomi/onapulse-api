import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddClickHouseBackfillCursors1768161600000 implements MigrationInterface {
  name = "AddClickHouseBackfillCursors1768161600000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "data_sources" ADD "clickhouse_events_cursor" character varying(255)`);
    await queryRunner.query(`ALTER TABLE "data_sources" ADD "clickhouse_state_cursor" character varying(255)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "data_sources" DROP COLUMN "clickhouse_state_cursor"`);
    await queryRunner.query(`ALTER TABLE "data_sources" DROP COLUMN "clickhouse_events_cursor"`);
  }
}
