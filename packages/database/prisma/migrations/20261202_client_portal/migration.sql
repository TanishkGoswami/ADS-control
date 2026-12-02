BEGIN;

ALTER TABLE "user_profiles" ADD COLUMN "client_id" TEXT;
CREATE UNIQUE INDEX "user_profiles_client_id_key" ON "user_profiles"("client_id");
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_client_id_fkey"
  FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "client_campaigns" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "client_id" TEXT NOT NULL,
  "ad_account_id" TEXT NOT NULL,
  "meta_campaign_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "client_campaigns_client_id_fkey"
    FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "client_campaigns_ad_account_id_fkey"
    FOREIGN KEY ("ad_account_id") REFERENCES "ad_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "client_campaigns_ad_account_id_meta_campaign_id_key"
  ON "client_campaigns"("ad_account_id", "meta_campaign_id");
CREATE INDEX "client_campaigns_client_id_idx" ON "client_campaigns"("client_id");

COMMIT;
