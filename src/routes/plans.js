import express from "express";
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const router = express.Router();

router.get("/", async (_req, res) => {
  const plans = await prisma.subscriptionPlan.findMany({ orderBy: { name: "asc" } });
  res.json({ plans });
});

export default router;
