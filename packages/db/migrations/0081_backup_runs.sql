CREATE TYPE "public"."backup_run_kind" AS ENUM('full', 'diff', 'incr', 'verify', 'staging_restore');--> statement-breakpoint
CREATE TYPE "public"."backup_run_status" AS ENUM('running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TABLE "backup_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_kind" "backup_run_kind" NOT NULL,
	"status" "backup_run_status" NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"duration_ms" integer,
	"stanza" text DEFAULT 'ledgerworks' NOT NULL,
	"pgbackrest_label" text,
	"backup_size_bytes" bigint,
	"repo_size_bytes" bigint,
	"wal_start_lsn" text,
	"wal_stop_lsn" text,
	"pitr_earliest_at" timestamp with time zone,
	"pitr_latest_at" timestamp with time zone,
	"s3_synced" boolean DEFAULT false NOT NULL,
	"s3_bucket" text,
	"s3_endpoint" text,
	"s3_object_count" integer,
	"s3_size_bytes" bigint,
	"restic_synced" boolean DEFAULT false NOT NULL,
	"restic_snapshot_id" text,
	"restic_repo" text,
	"staging_restored" boolean DEFAULT false NOT NULL,
	"staging_target" text,
	"verified_record_check" text,
	"error_message" text,
	"details" jsonb,
	"triggered_by" uuid
);
--> statement-breakpoint
ALTER TABLE "backup_runs" ADD CONSTRAINT "backup_runs_triggered_by_users_id_fk" FOREIGN KEY ("triggered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "backup_runs_started_idx" ON "backup_runs" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "backup_runs_kind_status_idx" ON "backup_runs" USING btree ("run_kind","status","started_at");