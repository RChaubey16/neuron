-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "template_id" VARCHAR(64),
ADD COLUMN     "variables" JSONB;
