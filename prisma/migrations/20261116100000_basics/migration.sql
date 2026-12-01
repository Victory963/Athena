-- CreateTable
CREATE TABLE "PostureCheck" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "runId" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,
    "summary" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '{}'
);

-- CreateTable
CREATE TABLE "BackupRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fileName" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "sameDevice" BOOLEAN NOT NULL,
    "bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "rows" INTEGER NOT NULL,
    "verifiedAt" DATETIME,
    "verifyOk" BOOLEAN
);

-- CreateIndex
CREATE INDEX "PostureCheck_runId_idx" ON "PostureCheck"("runId");

-- CreateIndex
CREATE INDEX "PostureCheck_item_at_idx" ON "PostureCheck"("item", "at");

