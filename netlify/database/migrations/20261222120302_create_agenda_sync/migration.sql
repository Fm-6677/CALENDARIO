CREATE TABLE "agenda_accounts" (
	"user_id" text PRIMARY KEY,
	"rev" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agenda_items" (
	"user_id" text,
	"kind" text,
	"item_id" text,
	"data" text,
	"deleted" boolean DEFAULT false NOT NULL,
	"changed_at" bigint NOT NULL,
	"rev" bigint NOT NULL,
	CONSTRAINT "agenda_items_pkey" PRIMARY KEY("user_id","kind","item_id")
);
--> statement-breakpoint
CREATE INDEX "agenda_items_user_rev_idx" ON "agenda_items" ("user_id","rev");--> statement-breakpoint
ALTER TABLE "agenda_items" ADD CONSTRAINT "agenda_items_user_id_agenda_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "agenda_accounts"("user_id") ON DELETE CASCADE;