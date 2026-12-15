import type { MigrationInterface, QueryRunner } from "typeorm";

export class CreateDataSourceSelections1768160700000 implements MigrationInterface {
  name = "CreateDataSourceSelections1768160700000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "data_source_selections" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "organization_id" uuid NOT NULL,
        "data_source_id" uuid NOT NULL,
        "discovered_schema" jsonb NOT NULL DEFAULT '[]',
        "selected_tables" jsonb NOT NULL DEFAULT '[]',
        "sensitive_fields" jsonb NOT NULL DEFAULT '[]',
        "config_version" integer NOT NULL DEFAULT 1,
        "last_discovered_at" TIMESTAMPTZ,
        CONSTRAINT "PK_data_source_selections_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_dss_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_dss_source" FOREIGN KEY ("data_source_id") REFERENCES "data_sources"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_dss_org_source_active" ON "data_source_selections" ("organization_id", "data_source_id") WHERE "deleted_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "data_source_selections"`);
  }
}
