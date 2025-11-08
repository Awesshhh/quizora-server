-- CreateTable
CREATE TABLE "public"."Presentation" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "theme" TEXT,
    "userId" TEXT NOT NULL,
    "isDraft" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Presentation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PresentationSession" (
    "id" TEXT NOT NULL,
    "presentationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "PresentationSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PresentationGameSession" (
    "id" TEXT NOT NULL,
    "pin" TEXT NOT NULL,
    "presentationId" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PresentationGameSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PresentationParticipant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "presentationGameId" TEXT NOT NULL,

    CONSTRAINT "PresentationParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PresentationGameSession_pin_key" ON "public"."PresentationGameSession"("pin");

-- AddForeignKey
ALTER TABLE "public"."Presentation" ADD CONSTRAINT "Presentation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PresentationSession" ADD CONSTRAINT "PresentationSession_presentationId_fkey" FOREIGN KEY ("presentationId") REFERENCES "public"."Presentation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PresentationSession" ADD CONSTRAINT "PresentationSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PresentationGameSession" ADD CONSTRAINT "PresentationGameSession_presentationId_fkey" FOREIGN KEY ("presentationId") REFERENCES "public"."Presentation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PresentationParticipant" ADD CONSTRAINT "PresentationParticipant_presentationGameId_fkey" FOREIGN KEY ("presentationGameId") REFERENCES "public"."PresentationGameSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
