import type { MigrationInterface, QueryRunner } from "typeorm";

export class CreateSyncPipeline1768160800000 implements MigrationInterface {
  name = "CreateSyncPipeline1768160800000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "connector_instances" ADD "last_error_code" character varying(64)`);
    await queryRunner.query(`ALTER TABLE "connector_instances" ADD "capabilities" jsonb NOT NULL DEFAULT '{}'`);

    await queryRunner.query(`
      CREATE TABLE "sync_checkpoints" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "organization_id" uuid NOT NULL,
        "data_source_id" uuid NOT NULL,
        "connector_id" uuid,
        "stream_key" character varying(255) NOT NULL DEFAULT 'default',
        "checkpoint" jsonb NOT NULL DEFAULT '{}',
        "status" character varying(32) NOT NULL DEFAULT 'idle',
        "last_event_at" TIMESTAMPTZ,
        "last_accepted_at" TIMESTAMPTZ,
        "safe_error_code" character varying(64),
        CONSTRAINT "PK_sync_checkpoints_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_sync_cp_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_sync_cp_source" FOREIGN KEY ("data_source_id") REFERENCES "data_sources"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_sync_cp_source_stream" ON "sync_checkpoints" ("organization_id","data_source_id","stream_key") WHERE "deleted_at" IS NULL`);

    await queryRunner.query(`
      CREATE TABLE "sync_runs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "organization_id" uuid NOT NULL,
        "data_source_id" uuid NOT NULL,
        "connector_id" uuid,
        "kind" character varying(32) NOT NULL,
        "status" character varying(32) NOT NULL DEFAULT 'running',
        "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "finished_at" TIMESTAMPTZ,
        "records_in" integer NOT NULL DEFAULT 0,
        "records_accepted" integer NOT NULL DEFAULT 0,
        "records_rejected" integer NOT NULL DEFAULT 0,
        "safe_error_code" character varying(64),
        "details" jsonb NOT NULL DEFAULT '{}',
        CONSTRAINT "PK_sync_runs_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_sync_runs_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_sync_runs_source" FOREIGN KEY ("data_source_id") REFERENCES "data_sources"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_sync_runs_source_started" ON "sync_runs" ("organization_id","data_source_id","started_at")`);

    await queryRunner.query(`
      CREATE TABLE "ingested_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "organization_id" uuid NOT NULL,
        "data_source_id" uuid NOT NULL,
        "event_id" character varying(255) NOT NULL,
        "table_name" character varying(255),
        "op" character varying(32),
        "payload" jsonb NOT NULL DEFAULT '{}',
        "accepted_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ingested_events_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_ingested_events_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_ingested_events_source" FOREIGN KEY ("data_source_id") REFERENCES "data_sources"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_ingested_event_dedupe" ON "ingested_events" ("organization_id","data_source_id","event_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "ingested_events"`);
    await queryRunner.query(`DROP TABLE "sync_runs"`);
    await queryRunner.query(`DROP TABLE "sync_checkpoints"`);
    await queryRunner.query(`ALTER TABLE "connector_instances" DROP COLUMN "capabilities"`);
    await queryRunner.query(`ALTER TABLE "connector_instances" DROP COLUMN "last_error_code"`);
  }
}
