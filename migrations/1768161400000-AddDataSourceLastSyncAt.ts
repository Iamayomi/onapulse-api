import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddDataSourceLastSyncAt1768161400000 implements MigrationInterface {
  name = "AddDataSourceLastSyncAt1768161400000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "data_sources" ADD "last_sync_at" TIMESTAMPTZ`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "data_sources" DROP COLUMN "last_sync_at"`);
  }
}
