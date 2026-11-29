/*
  Warnings:

  - You are about to drop the column `issuedBy` on the `Charges` table. All the data in the column will be lost.
  - You are about to drop the column `waivedBy` on the `Charges` table. All the data in the column will be lost.
  - Added the required column `issuedById` to the `Charges` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Charges" DROP COLUMN "issuedBy",
DROP COLUMN "waivedBy",
ADD COLUMN     "issuedById" INTEGER NOT NULL,
ADD COLUMN     "waivedById" INTEGER;

-- AddForeignKey
ALTER TABLE "Charges" ADD CONSTRAINT "Charges_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "Users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charges" ADD CONSTRAINT "Charges_waivedById_fkey" FOREIGN KEY ("waivedById") REFERENCES "Users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
