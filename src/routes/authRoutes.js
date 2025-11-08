// server/src/routes/authRoutes.js
import express from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { PrismaClient } from "@prisma/client";
import { OAuth2Client } from "google-auth-library";
import { authMiddleware } from "../middleware/auth.js";

const prisma = new PrismaClient();
const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET || "dev_secret_change_me";
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const googleClient = GOOGLE_CLIENT_ID ? new OAuth2Client(GOOGLE_CLIENT_ID) : null;

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: "7d" }
  );
}

// GET /auth/me
router.get("/me", authMiddleware, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, email: true, firstName: true, lastName: true, role: true },
    });
    if (!user) return res.status(404).json({ error: "Utilisateur introuvable" });
    res.json({ user });
  } catch (err) {
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// POST /auth/signup
router.post("/signup", async (req, res) => {
  try {
    const { first_name, last_name, email, password, role } = req.body;

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) return res.status(400).json({ error: "Cet email est déjà utilisé." });

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = await prisma.user.create({
      data: {
        firstName: first_name,
        lastName: last_name,
        email,
        password: hashedPassword,
        provider: "local",
        role: role || "player",
      },
    });

    // Abonnement Basique par défaut
    const basicPlan = await prisma.subscriptionPlan.findUnique({ where: { name: "Basique" } });
    if (basicPlan) {
      await prisma.subscription.create({
        data: { userId: newUser.id, planId: basicPlan.id, isActive: true },
      });
    }

    const token = signToken(newUser);
    res.json({
      access: token,
      user: {
        id: newUser.id,
        email: newUser.email,
        firstName: newUser.firstName,
        lastName: newUser.lastName,
        role: newUser.role,
      },
    });
  } catch (err) {
    console.error("Erreur signup:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// POST /auth/login
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(400).json({ error: "Email ou mot de passe incorrect." });

    if (!user.password) return res.status(400).json({ error: "Compte lié à un fournisseur externe." });

    const isValid = await bcrypt.compare(password, user.password);
    if (!isValid) return res.status(400).json({ error: "Email ou mot de passe incorrect." });

    const token = signToken(user);
    res.json({
      access: token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
    });
  } catch (err) {
    console.error("Erreur login:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// POST /auth/google
// Attend { access_token: <Google ID token>, role?: string }
// Front Next utilise @react-oauth/google => credential = ID token
router.post("/google", async (req, res) => {
  try {
    if (!googleClient) return res.status(500).json({ error: "GOOGLE_CLIENT_ID manquant" });

    const { access_token, role } = req.body; // c'est un ID token
    if (!access_token) return res.status(400).json({ error: "ID token requis" });

    const ticket = await googleClient.verifyIdToken({
      idToken: access_token,
      audience: GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    const { email, given_name, family_name, sub } = payload;

    if (!email) return res.status(400).json({ error: "Email Google absent" });

    let user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      // création compte Google
      user = await prisma.user.create({
        data: {
          firstName: given_name || "",
          lastName: family_name || "",
          email,
          password: null,
          provider: "google",
          providerId: sub,
          role: role || "player",
        },
      });

      // Abonnement Basique
      const basicPlan = await prisma.subscriptionPlan.findUnique({ where: { name: "Basique" } });
      if (basicPlan) {
        await prisma.subscription.create({
          data: { userId: user.id, planId: basicPlan.id, isActive: true },
        });
      }
    } else if (user.provider === "local" && !user.providerId) {
      // laisser coexister local; ne pas écraser
    }

    const token = signToken(user);
    res.json({
      access: token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
    });
  } catch (err) {
    console.error("Erreur Google OAuth:", err);
    res.status(400).json({ error: "Jeton Google invalide" });
  }
});

// POST /auth/change-password
router.post("/change-password", authMiddleware, async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user || !user.password) return res.status(400).json({ error: "Compte non local" });

    const valid = await bcrypt.compare(oldPassword, user.password);
    if (!valid) return res.status(400).json({ error: "Mot de passe actuel incorrect" });

    const hashed = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({ where: { id: req.user.id }, data: { password: hashed } });

    res.json({ message: "Mot de passe mis à jour avec succès" });
  } catch (err) {
    console.error("Erreur change-password:", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// POST /auth/delete-account
router.post("/delete-account", authMiddleware, async (req, res) => {
  try {
    const { password } = req.body;

    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: {
        quizzes: true,
        results: true,
        subscriptions: true,
        sessions: true,
        presentations: true,
        presentationSession: true,
      },
    });

    if (!user) return res.status(404).json({ error: "Utilisateur introuvable" });

    if (user.password) {
      const valid = await bcrypt.compare(password || "", user.password);
      if (!valid) return res.status(400).json({ error: "Mot de passe incorrect" });
    }

    await prisma.$transaction(async (tx) => {
      await tx.result.deleteMany({ where: { userId: user.id } });
      await tx.session.deleteMany({ where: { userId: user.id } });
      await tx.presentationSession.deleteMany({ where: { userId: user.id } });
      await tx.subscription.deleteMany({ where: { userId: user.id } });

      for (const pres of user.presentations) {
        await tx.presentationGameSession.deleteMany({ where: { presentationId: pres.id } });
      }
      await tx.presentation.deleteMany({ where: { userId: user.id } });

      const userQuizzes = await tx.quiz.findMany({ where: { userId: user.id } });
      for (const quiz of userQuizzes) {
        await tx.participant.deleteMany({ where: { game: { quizId: quiz.id } } });
        await tx.gameSession.deleteMany({ where: { quizId: quiz.id } });
        await tx.question.deleteMany({ where: { quizId: quiz.id } });
      }
      await tx.quiz.deleteMany({ where: { userId: user.id } });

      await tx.user.delete({ where: { id: user.id } });
    });

    res.json({ message: "Compte et données supprimés avec succès" });
  } catch (error) {
    console.error("Erreur suppression compte:", error);
    res.status(500).json({ error: "Erreur lors de la suppression du compte" });
  }
});

export default router;
