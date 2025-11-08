// server/src/routes/dashboard.js
import express from "express";
import pkg from "@prisma/client";
import { authMiddleware } from "../middleware/auth.js"; // middleware JWT

const router = express.Router();
const { PrismaClient } = pkg;
const prisma = new PrismaClient(); 

// 🔹 GET /dashboard/stats
router.get("/stats", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id; // extrait du token

    // Exemple avec Prisma, adapte selon ton ORM
    const quizzes = await prisma.quiz.count({ where: { userId: userId } });
    const questions = await prisma.question.count({
      where: { quiz: { userId: userId } },
    });
    const activeSessions = await prisma.gameSession.count({
      where: { quiz: { userId: userId }, isActive: true },
    });

    // Taux de réussite : exemple calcul simplifié
    const results = await prisma.result.findMany({
      where: { quiz: { userId: userId } },
    });
    const successRate =
      results.length > 0
        ? Math.round(
            (results.filter((r) => r.score >= r.total * 0.5).length /
              results.length) *
              100
          )
        : 0;

    res.json({
      quizzes,
      questions,
      activeSessions,
      successRate,
    });
  } catch (err) {
    console.error("Erreur stats:", err);
    res.status(500).json({ message: "Erreur serveur" });
  }
});

// 🔹 GET /dashboard/recent-quizzes
router.get("/recent-quizzes", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;

    const quizzes = await prisma.quiz.findMany({
      where: { userId: userId },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { 
        questions: true,
      },
    });

    res.json(
      quizzes.map((q) => ({
        id: q.id,
        title: q.title,
        createdAt: q.createdAt,
        questions: q.questions.length,
      }))
    );
  } catch (err) {
    console.error("Erreur recent quizzes:", err);
    res.status(500).json({ message: "Erreur serveur" });
  }
});


// 🔹 GET /dashboard/plan
router.get("/plan", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;

    const subscription = await prisma.subscription.findFirst({
      where: { userId, isActive: true },
      orderBy: { startDate: "desc" },
      include: { plan: true }, // ⚡ inclure la relation SubscriptionPlan
    });

    res.json({
      name: subscription ? subscription.plan.name : "Basique",
      expiresAt: subscription ? subscription.endDate : null,
    });
  } catch (err) {
    console.error("Erreur plan:", err);
    res.status(500).json({ message: "Erreur serveur" });
  }
});

export default router;
