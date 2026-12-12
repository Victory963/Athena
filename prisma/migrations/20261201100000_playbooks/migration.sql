-- CreateTable
CREATE TABLE "PlaybookSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME,
    "playbook" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "inputSha" TEXT NOT NULL,
    "inputChars" INTEGER NOT NULL,
    "excerpt" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL,
    "verdict" TEXT,
    "glance" TEXT NOT NULL DEFAULT '{}'
);

-- CreateTable
CREATE TABLE "PlaybookStep" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "station" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "output" TEXT NOT NULL DEFAULT '{}',
    "report" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "PlaybookStep_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "PlaybookSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PlaybookSession_startedAt_idx" ON "PlaybookSession"("startedAt");

-- CreateIndex
CREATE INDEX "PlaybookStep_sessionId_ordinal_idx" ON "PlaybookStep"("sessionId", "ordinal");
