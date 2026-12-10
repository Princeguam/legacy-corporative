/*
  Warnings:

  - A unique constraint covering the columns `[googlemeetsId]` on the table `Meetings` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `googlemeetsId` to the `Meetings` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Meetings" ADD COLUMN     "description" TEXT,
ADD COLUMN     "googlemeetsId" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Meetings_googlemeetsId_key" ON "Meetings"("googlemeetsId");
