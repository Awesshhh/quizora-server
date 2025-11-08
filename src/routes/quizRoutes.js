// server/src/routes/quizRoutes.js
import express from "express";
import pkg from "@prisma/client";
import { authMiddleware } from "../middleware/auth.js";
import { subscriptionLimits } from "../config/subscriptionLimits.js";

const { PrismaClient } = pkg;
const prisma = new PrismaClient();
const router = express.Router();



async function checkQuizLimit(req, res, next) {
  const userId = req.user.id;

  // Récupérer l’abonnement actif
  const subscription = await prisma.subscription.findFirst({
    where: { userId, isActive: true },
    include: { plan: true },
  });
  console.log("🧩 checkQuizLimit -> userId:", userId);
  console.log("📦 Subscription found:", subscription?.plan?.name);

  const planName = subscription?.plan?.name || "Basique";
  const limits = subscriptionLimits[planName];

  // Vérifier le nombre de quiz existants
  if (limits.maxQuizzes !== Infinity) {
    const count = await prisma.quiz.count({ where: { userId } });
    if (count >= limits.maxQuizzes) {
      return res.status(403).json({
        error: `Votre plan (${planName}) limite la création à ${limits.maxQuizzes} quiz.`,
      });
    }
  }

  req.planLimits = limits; // pour réutiliser ailleurs
  next();
}


/**
 * 🔹 Sauvegarde auto (brouillon)
 */
router.post("/draft", authMiddleware, checkQuizLimit, async (req, res) => {
  try {
    const { title, theme, questions } = req.body;
    const userId = req.user.id;

    // Vérifier les types de questions autorisés
    for (let q of questions) {
      console.log("🧠 Type reçu:", q.type);
      console.log("Autorisé pour ce plan:", req.planLimits.allowedQuestionTypes);
      if (!req.planLimits.allowedQuestionTypes.includes(q.type)) {
        return res.status(403).json({
          error: `Votre plan n’autorise pas les questions de type "${q.type}".`,
        });
      }
    }

    // Vérifier si un brouillon existe déjà pour cet utilisateur
    let draft = await prisma.quiz.findFirst({
      where: { userId, isDraft: true },
    });

    if (draft) {
      // 🔄 Mise à jour du brouillon existant
      await prisma.question.deleteMany({ where: { quizId: draft.id } });

      draft = await prisma.quiz.update({
        where: { id: draft.id },
        data: {
          title: title || draft.title,
          theme: theme || "white",
          questions: {
            create: questions?.map((q) => ({
              type: q.type,
              question: q.question,
              options: q.options,
              correct: q.correct,
              time: q.time,
              limit: q.limit,
            })) || [],
          },
        },
        include: { questions: true },
      });
    } else {
      // ➕ Créer un nouveau brouillon
      draft = await prisma.quiz.create({
        data: {
          title: title || "Nouveau quiz",
          userId,
          isDraft: true,
          theme: theme || "white",
          questions: {
            create: questions?.map((q) => ({
              type: q.type,
              question: q.question,
              options: q.options,
              correct: q.correct,
              time: q.time,
              limit: q.limit,
            })) || [],
          },
        },
        include: { questions: true },
      });
    }

    res.json(draft);
  } catch (err) {
    console.error("Erreur sauvegarde brouillon:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/**
 * 🔹 Publier un brouillon → devient quiz final
 */
router.put("/draft/publish/:id", authMiddleware, checkQuizLimit, async (req, res) => {
  try {
    const quizId = req.params.id;

    let quiz = await prisma.quiz.findUnique({
      where: { id: quizId },
      include: { questions: true },
    });

    if (!quiz || quiz.userId !== req.user.id) {
      return res.status(403).json({ error: "Non autorisé" });
    }

    // Vérifier les types de questions autorisés (sur le quiz déjà existant)
    for (let q of quiz.questions) {
      if (!req.planLimits.allowedQuestionTypes.includes(q.type)) {
        return res.status(403).json({
          error: `Votre plan n’autorise pas les questions de type "${q.type}".`,
        });
      }
    }

    // Publier le quiz
    quiz = await prisma.quiz.update({
      where: { id: quizId },
      data: { isDraft: false },
    });

    res.json({ message: "Quiz publié avec succès", quiz });
  } catch (err) {
    console.error("Erreur publication brouillon:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/**
 * 🔹 Récupérer uniquement les brouillons
 */
router.get("/drafts", authMiddleware, async (req, res) => {
  try {
    const drafts = await prisma.quiz.findMany({
      where: { userId: req.user.id, isDraft: true },
      include: { questions: true },
      orderBy: { updatedAt: "desc" },
    });

    res.json(drafts);
  } catch (err) {
    console.error("Erreur récupération brouillons:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/**
 * 🔹 supprimer le quiz
 */
router.delete("/quizzes/:id", authMiddleware, async (req, res) => {
  try {
    const quizId = req.params.id;
    const userId = req.user.id;

    // Vérifie que le quiz existe et appartient à l'utilisateur
    const quiz = await prisma.quiz.findUnique({
      where: { id: quizId },
      include: { questions: true },
    });

    if (!quiz) {
      return res.status(404).json({ error: "Quiz introuvable" });
    }

    if (quiz.userId !== userId) {
      return res.status(403).json({ error: "Accès refusé" });
    }

    // Supprimer d'abord les questions liées (cascade si défini en DB)
    await prisma.question.deleteMany({
      where: { quizId },
    });

    // Supprimer le quiz
    await prisma.quiz.delete({
      where: { id: quizId },
    });

    res.json({ message: "Quiz supprimé avec succès" });
  } catch (err) {
    console.error("Erreur suppression quiz:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.delete("/presentation/:id", authMiddleware, async (req, res) => {
  try {
    const presentationId = req.params.id;
    const userId = req.user.id;

    // Vérifie que le quiz existe et appartient à l'utilisateur
    const presentation = await prisma.presentation.findUnique({
      where: { id: presentationId },
    });

    if (!presentation) {
      return res.status(404).json({ error: "presentation introuvable" });
    }

    if (presentation.userId !== userId) {
      return res.status(403).json({ error: "Accès refusé" });
    }

    // Supprimer le quiz
    await prisma.presentation.delete({
      where: { id: presentationId },
    });

    res.json({ message: "presentation supprimé avec succès" });
  } catch (err) {
    console.error("Erreur suppression presentation:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});


// Mes Quiz (quiz créés par l'utilisateur connecté)
router.get("/mine", authMiddleware, async (req, res) => {
  try {
    const quizzes = await prisma.quiz.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(quizzes);
  } catch (err) {
    console.error("Erreur GET /quizzes/mine:", err);
    res.status(500).json({ message: "Erreur serveur" });
  }
});

// 📊 Statistiques d’un quiz (Synthèse, Participants, Questions)
router.get("/:id/stats", authMiddleware, async (req, res) => {
  try {
    const quizId = req.params.id;
    const userId = req.user.id;

    // Vérifie si le quiz appartient à l’utilisateur
    const quiz = await prisma.quiz.findUnique({
      where: { id: quizId },
      include: {
        questions: true,
        results: {
          include: { user: true },
        },
        gameSessions: {
          include: { participants: true },
        },
      },
    });

    if (!quiz || quiz.userId !== userId)
      return res.status(403).json({ error: "Accès refusé" });

    // 📊 Calcul des statistiques
    const totalQuestions = quiz.questions.length;
    const totalParticipants = quiz.gameSessions.reduce((acc, s) => acc + s.participants.length, 0);
    const totalScore = quiz.gameSessions.reduce(
      (acc, s) => acc + s.participants.reduce((sum, p) => sum + p.score, 0),
      0
    );
    const totalPossible = quiz.gameSessions.reduce(
      (acc, s) => acc + s.participants.reduce((sum, p) => sum + (p.totalQuestions * 1000), 0),
      0
    );
    const successRate = totalPossible ? Math.round((totalScore / totalPossible) * 100) : 0;

    const detailedQuestions = quiz.questions.map((q, i) => ({
      id: q.id,
      index: i + 1,
      question: q.question,
      type: q.type,
      correctRate: Math.floor(Math.random() * 101), // ⚠️ à remplacer par de vraies stats si dispo
    }));

    // 🕒 Calcul de la durée totale du quiz
    let durationText = "Null";
    if (quiz.gameSessions.length > 0) {
      // On prend la session la plus récente
      const lastSession = quiz.gameSessions.reduce((latest, s) => 
        s.createdAt > latest.createdAt ? s : latest
      );

      const startTime = new Date(lastSession.createdAt);
      const endTime = new Date(lastSession.updatedAt || Date.now());
      const diffMs = endTime - startTime; // en millisecondes

      const diffMinutes = Math.floor(diffMs / 60000);
      const hours = Math.floor(diffMinutes / 60);
      const minutes = diffMinutes % 60;

      if (hours > 0) {
        durationText = `${hours}h ${minutes}min`;
      } else {
        durationText = `${minutes}min`;
      }
    }


    res.json({
      quizId,
      title: quiz.title,
      participants: totalParticipants,
      questions: totalQuestions,
      duration: durationText,
      successRate,
      detailedQuestions,
      results: quiz.gameSessions.flatMap((session) =>
        session.participants.map((p) => ({
          name: p.name, // c’est un pseudo, pas lié à User
          score: p.score,
          total: p.totalQuestions * 1000, // selon ton barème
          percentage: p.totalQuestions ? Math.round((p.correctAnswers / p.totalQuestions) * 100) : 0,
        }))
      ),
    });
  } catch (err) {
    console.error("Erreur stats quiz:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.get("/:id/leaderboard", authMiddleware, async (req, res) => {
  try {
    const quizId = req.params.id;
    const quiz = await prisma.quiz.findUnique({
      where: { id: quizId },
      include: {
        gameSessions: {
          orderBy: { createdAt: "desc" },
          take: 1,
          include: { participants: { orderBy: { score: "desc" } } },
        },
      },
    });

    if (!quiz || !quiz.gameSessions[0]) {
      return res.status(404).json({ error: "Aucun classement trouvé" });
    }

    const session = quiz.gameSessions[0];
    const leaderboard = session.participants.map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      correctAnswers: p.correctAnswers ?? 0,
      totalQuestions: p.totalQuestions ?? 0,
    }));

    res.json({
      quizTitle: quiz.title,
      leaderboard,
    });
  } catch (err) {
    console.error("Erreur récupération leaderboard:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});


// Bibliothèque (tous les quiz)
router.get("/library", authMiddleware, async (req, res) => {
  try {
    const quizzes = await prisma.quiz.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(quizzes);
  } catch (err) {
    console.error("Erreur GET /quizzes/library:", err);
    res.status(500).json({ message: "Erreur serveur" });
  }
});

// Mes Présentations (presentations créés par l'utilisateur connecté)
router.get("/premine", authMiddleware, async (req, res) => {
  try {
    const presentation = await prisma.presentation.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(presentation);
  } catch (err) {
    console.error("Erreur GET /quiz/premine:", err);
    res.status(500).json({ message: "Erreur serveur" });
  }
});

// Bibliothèque (toutes les presentations)
router.get("/librarypre", authMiddleware, async (req, res) => {
  try {
    const presentation = await prisma.presentation.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(presentation);
  } catch (err) {
    console.error("Erreur GET /quiz/library:", err);
    res.status(500).json({ message: "Erreur serveur" });
  }
});



// GET un quiz par id
router.get("/:id", authMiddleware, async (req, res) => {
  try {
    const quiz = await prisma.quiz.findUnique({
      where: { id: req.params.id },
      include: { questions: true },
    });
    if (!quiz || quiz.userId !== req.user.id) {
      return res.status(403).json({ error: "Non autorisé" });
    }
    res.json(quiz);
  } catch (err) {
    console.error("Erreur get quiz:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
}); 

// PUT modifier un quiz
router.put("/:id", authMiddleware, async (req, res) => {
  try {
    const { title, theme, questions } = req.body;

    const quiz = await prisma.quiz.findUnique({
      where: { id: req.params.id },
    });
    if (!quiz || quiz.userId !== req.user.id) {
      return res.status(403).json({ error: "Non autorisé" });
    }

    await prisma.question.deleteMany({ where: { quizId: quiz.id } });

    const updated = await prisma.quiz.update({
      where: { id: quiz.id },
      data: {
        title,
        theme,
        questions: {
          create: questions.map((q) => ({
            type: q.type,
            question: q.question,
            options: q.options,
            correct: q.correct,
            time: q.time,
            limit: q.limit,
          })),
        },
      },
      include: { questions: true },
    });

    res.json(updated);
  } catch (err) {
    console.error("Erreur update quiz:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});




export default router;