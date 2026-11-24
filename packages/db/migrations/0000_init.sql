CREATE TABLE "system_info" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"deployment_id" uuid NOT NULL,
	"app_version" text NOT NULL,
	"seeded_at" timestamp with time zone DEFAULT now() NOT NULL
);
