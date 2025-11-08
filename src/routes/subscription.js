import express from "express";
import { authMiddleware } from "../middleware/auth.js";
import { subscriptionLimits } from "../config/subscriptionLimits.js";
import pkg from "@prisma/client";

const { PrismaClient } = pkg;
const prisma = new PrismaClient();
const router = express.Router();

router.get("/limits", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;

    const subscription = await prisma.subscription.findFirst({
      where: { userId, isActive: true },
      include: { plan: true },
    });

    const planName = subscription?.plan?.name || "Basique";
    const limits = subscriptionLimits[planName];

    const quizCount = await prisma.quiz.count({ where: { userId } });

    res.json({
      plan: planName,
      maxQuizzes: limits.maxQuizzes,
      remainingQuizzes:
        limits.maxQuizzes === Infinity ? Infinity : limits.maxQuizzes - quizCount,
      allowedTypes: limits.allowedQuestionTypes,
      maxParticipants: limits.maxParticipants,
    });
  } catch (err) {
    console.error("Erreur récupération des limites:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

export default router;
