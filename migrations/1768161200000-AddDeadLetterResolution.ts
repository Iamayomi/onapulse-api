import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddDeadLetterResolution1768161200000 implements MigrationInterface {
  name = "AddDeadLetterResolution1768161200000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "sync_dead_letters" ADD "resolved_at" TIMESTAMPTZ`);
    await queryRunner.query(`ALTER TABLE "sync_dead_letters" ADD "resolution_note" character varying(255)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "sync_dead_letters" DROP COLUMN "resolution_note"`);
    await queryRunner.query(`ALTER TABLE "sync_dead_letters" DROP COLUMN "resolved_at"`);
  }
}
