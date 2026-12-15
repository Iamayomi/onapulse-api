import type { MigrationInterface, QueryRunner } from "typeorm";

export class CreateCurrentStateRecords1768161000000 implements MigrationInterface {
  name = "CreateCurrentStateRecords1768161000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "current_state_records" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "organization_id" uuid NOT NULL,
        "data_source_id" uuid NOT NULL,
        "table_name" character varying(255) NOT NULL,
        "record_key" character varying(512) NOT NULL,
        "schema_version" character varying(64) NOT NULL DEFAULT 'v1',
        "payload" jsonb NOT NULL DEFAULT '{}',
        "source_event_time" TIMESTAMPTZ,
        "last_event_id" character varying(255),
        "is_deleted" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_current_state_records_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_csr_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_csr_source" FOREIGN KEY ("data_source_id") REFERENCES "data_sources"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_csr_source_table_key" ON "current_state_records" ("organization_id","data_source_id","table_name","record_key")`);
    await queryRunner.query(`CREATE INDEX "IDX_csr_source_table" ON "current_state_records" ("organization_id","data_source_id","table_name")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "current_state_records"`);
  }
}
