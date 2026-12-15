import type { MigrationInterface, QueryRunner } from "typeorm";

export class CreateDataSources1768160600000 implements MigrationInterface {
  name = "CreateDataSources1768160600000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "source_credentials" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "organization_id" uuid NOT NULL,
        "key_version" character varying(64) NOT NULL,
        "encrypted_value" text NOT NULL,
        "rotated_at" TIMESTAMPTZ,
        "revoked_at" TIMESTAMPTZ,
        CONSTRAINT "PK_source_credentials_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_source_credentials_organization" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_source_credentials_org" ON "source_credentials" ("organization_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "data_sources" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "organization_id" uuid NOT NULL,
        "name" character varying(120) NOT NULL,
        "engine" character varying(32) NOT NULL,
        "connection_mode" character varying(32) NOT NULL DEFAULT 'connector_agent',
        "status" character varying(20) NOT NULL DEFAULT 'pending',
        "host" character varying(255),
        "port" integer,
        "database_name" character varying(255),
        "tls_mode" character varying(32) NOT NULL DEFAULT 'require',
        "credential_secret_ref" uuid,
        "source_config" jsonb NOT NULL DEFAULT '{}',
        "connector_id" uuid,
        "last_tested_at" TIMESTAMPTZ,
        "last_connected_at" TIMESTAMPTZ,
        "safe_error_code" character varying(64),
        "created_by" uuid,
        CONSTRAINT "PK_data_sources_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_data_sources_organization" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_data_sources_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_data_sources_org_status" ON "data_sources" ("organization_id", "status")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_data_sources_org_name_active" ON "data_sources" ("organization_id", "name") WHERE "deleted_at" IS NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE "connector_instances" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "organization_id" uuid NOT NULL,
        "data_source_id" uuid NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'unpaired',
        "agent_version" character varying(100),
        "credential_ref" character varying(255),
        "last_heartbeat_at" TIMESTAMPTZ,
        "revoked_at" TIMESTAMPTZ,
        CONSTRAINT "PK_connector_instances_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_connector_instances_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_connector_instances_source" FOREIGN KEY ("data_source_id") REFERENCES "data_sources"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_connector_instances_org_source" ON "connector_instances" ("organization_id", "data_source_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "connector_instances"`);
    await queryRunner.query(`DROP TABLE "data_sources"`);
    await queryRunner.query(`DROP TABLE "source_credentials"`);
  }
}
