import express from "express";
import pkg from "@prisma/client";
import { authMiddleware } from "../middleware/auth.js";
import { subscriptionLimits } from "../config/subscriptionLimits.js";

const { PrismaClient } = pkg;
const prisma = new PrismaClient();
const router = express.Router();

// Générer un PIN unique à 6 chiffres
function generatePIN() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// 🎮 Créer une session de jeu
router.post("/create", authMiddleware, async (req, res) => {
  try {
    const { quizId, mode } = req.body;
    const userId = req.user.id;

    const pin = generatePIN();

    const session = await prisma.gameSession.create({
      data: {
        pin,
        quizId,
        hostId: userId,
        mode,
      },
      include: { quiz: true },
    });

    res.json(session);
  } catch (err) {
    console.error("Erreur création session:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// 👤 Rejoindre une session avec le code PIN
router.post("/join", async (req, res) => {
  try {
    const { pin, name } = req.body;

    const session = await prisma.gameSession.findUnique({
      where: { pin },
      include: { participants: true, quiz: true },
    });

    if (!session || !session.isActive) {
      return res.status(404).json({ error: "Session introuvable ou terminée" });
    }

   // 🔹 Vérifier la limite de participants
    if (session.participants.length >= limits.maxParticipants) {
      return res.status(403).json({
        error: `Limite de ${limits.maxParticipants} participants atteinte pour le plan ${planName}`,
      });
    }

    const participant = await prisma.participant.create({
      data: { name, gameId: session.id },
    });

    res.json({ session, participant });
  } catch (err) {
    console.error("Erreur rejoindre session:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// 🔚 Terminer une session
router.post("/end/:pin", authMiddleware, async (req, res) => {
  try {
    const { pin } = req.params;

    const session = await prisma.gameSession.update({
      where: { pin },
      data: { isActive: false },
    });

    res.json({ message: "Session terminée", session });
  } catch (err) {
    console.error("Erreur fin session:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// 📌 Récupérer une session par PIN
router.get("/:pin", async (req, res) => {
  try {
    const session = await prisma.gameSession.findUnique({
      where: { pin: req.params.pin },
      include: { participants: true, quiz: true },
    });

    if (!session) {
      return res.status(404).json({ error: "Session introuvable" });
    }

    res.json(session);
  } catch (err) {
    console.error("Erreur get session:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

export default router;
