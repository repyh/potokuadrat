ALTER TABLE "shares" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "shares_revoked_at_idx" ON "shares" USING btree ("revoked_at");