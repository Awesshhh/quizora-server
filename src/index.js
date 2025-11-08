// server/src/index.js
import "dotenv/config";
import express from "express";
import http from "http";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import { Server as IOServer } from "socket.io";
import { PrismaClient } from "@prisma/client";

import dashboardRoutes from "./routes/dashboard.js";
import quizRoutes from "./routes/quizRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import subscriptionRoutes from "./routes/subscription.js";
import gameRoutes from "./routes/gameRoutes.js";
import contactRoute from "./routes/contact.js";
import { subscriptionLimits } from "./config/subscriptionLimits.js";

const prisma = new PrismaClient();

const app = express();
const server = http.createServer(app);

// --- CORS ---
const ALLOWED_ORIGINS = [
  process.env.CLIENT_ORIGIN,
  process.env.PROD_ORIGIN,
];
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true); // Postman / curl
      if (ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
      return cb(new Error("Origin not allowed by CORS"));
    },
    credentials: true,
  })
);

// --- Hardening / perf ---
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(compression());
app.use(express.json({ limit: "1mb" }));
app.set("trust proxy", 1);

// --- Socket.IO ---
const io = new IOServer(server, {
  cors: { origin: ALLOWED_ORIGINS, credentials: true },
  transports: ["websocket", "polling"],
  pingTimeout: 20000,
  pingInterval: 25000,
  path: process.env.SOCKET_IO_PATH || "/socket.io",
});

// Rendre io accessible aux routes si besoin
app.set("io", io);

// Stockage en mémoire (à remplacer par Redis si besoin)
const games = {}; // { pin: { hostId, quiz, participants: [] } }

// Routes
app.use("/dashboard", dashboardRoutes);
app.use("/auth", authRoutes);
app.use("/subscription", subscriptionRoutes);
app.use("/quiz", quizRoutes); // ✅ garde une seule convention
app.use("/games", gameRoutes);
app.use("/api/contact", contactRoute);


// Générer un code PIN unique
function generatePIN() {
  let pin;
  do {
    pin = Math.floor(100000 + Math.random() * 900000).toString();
  } while (games[pin]); // tant qu'il existe déjà, on regénère
  return pin;
}

function handleTimeUp(pin) {
  const game = games[pin];
  if (!game) return;

  const question = game.quiz.questions[game.currentIndex];

  game.participants.forEach((player) => {
    let result;

    if (player.lastAnswer) {
      // ✅ Il a déjà répondu
      result = {
        ...player.lastAnswer,
        score: player.score,
        isTimeout: false,
      };
    } else {
      // ❌ Temps écoulé sans réponse
      const correctAnswers = question.correct
        .map((c, i) => (c ? i : null))
        .filter((i) => i !== null);

      result = {
        optionIndex: [],
        correctAnswers,
        isCorrect: false,
        points: 0,
        score: player.score,
        isTimeout: true,
      };
    }

    io.to(player.id).emit("showResult", result);
  });

  // 🔹 Stats pour l’hôte
  const stats = question.options.map((_, idx) => ({
    option: idx,
    count: game.participants.filter(
      (p) => p.lastAnswer && p.lastAnswer.optionIndex.includes(idx)
    ).length,
  }));

  io.to(game.hostId).emit("showStats", { question, stats });
}

io.on("connection", (socket) => {

  // L’hôte crée une partie
  socket.on("createGame", async ({ quizId, mode, userId }, callback) => {
      // Vérifier si cet hôte a déjà une partie
      try {
          // 🔹 Récupérer l’abonnement de l’hôte
          const subscription = await prisma.subscription.findFirst({
              where: { userId, isActive: true },
              include: { plan: true },
          });

          const quiz = await prisma.quiz.findUnique({
              where: { id: quizId },
              include: { questions: true }
          });

          if (!quiz || quiz.questions.length === 0) {
              return callback({ error: "Le quiz ne contient aucune question." });
          }

          const planName = subscription?.plan?.name || "Basique";
          const planLimits = subscriptionLimits[planName]; // ex: { maxPlayers: 10, maxQuizzes: 5 }

          const pin = generatePIN();

          games[pin] = {
            hostId: socket.id,
            quiz,
            mode,
            participants: [],
            planLimits,
            currentIndex: 0, // ✅ ajouter l'index courant
          };

          socket.join(pin);
          callback({ pin });
      } catch (err) {
          callback({ error: "Impossible de créer la partie" });
      }

  });

  // Un participant rejoint une partie
  socket.on("joinGame", ({ pin, name }, callback) => {
    const game = games[pin];
    if (!game) return callback({ error: "Code PIN invalide" });

    const { maxPlayers } = game.planLimits || { maxPlayers: 10 }; // fallback si jamais
    if (game.participants.length >= maxPlayers) {
        return callback({ error: `Le nombre maximum de ${maxPlayers} joueurs est atteint pour ce plan.` });
    }

    game.participants.push({ id: socket.id, name, score: 0 });
    socket.join(pin);

    // Notifie l’hôte
    io.to(game.hostId).emit("updateParticipants", game.participants);

    callback({ success: true });
  });

  // Vérifier l’existence d’une partie
  socket.on("checkGame", ({ pin }, callback) => {
    const game = games[pin];
    if (!game) return callback({ error: "Code PIN invalide" });
    callback({ success: true });
  });

  socket.on("checkGameStarted", ({ pin }, callback) => {
    const game = games[pin];
    callback({ started: game.started });
  });

  socket.on("startGame", ({ pin }) => {
    const game = games[pin];
    if (!game) return;

    io.to(pin).emit("gameStarted", { quiz: game.quiz, mode: game.mode });

    game.currentIndex = 0;

    // ✅ 1 seul countdown avant la première question
    let counter = 10;
    const countdown = setInterval(() => {
      io.to(pin).emit("countdown", { counter });
      counter--;
      if (counter < -1) {
        clearInterval(countdown);
        // Lancer la première question
        launchQuestion(game.currentIndex);
      }
    }, 1000);

    function launchQuestion(index) {
      const question = game.quiz.questions[index];
      if (!question) {
        io.to(pin).emit("gameOver");
        return;
      }

      game.questionDuration = parseInt(question.time) || 20;

      // 1️⃣ Afficher le type
      io.to(pin).emit("showQuestionType", { type: question.type });

      setTimeout(() => {
        // 2️⃣ Petit effet avant la question (questionShow)
        let showQuestionCount = 7;
        const QuestionCountDown = setInterval(() => {
          io.to(pin).emit("QuestionCountDown", { showQuestionCount, question });
          showQuestionCount--;
          if (showQuestionCount < 0) {
            clearInterval(QuestionCountDown);

            // 3️⃣ Envoi de la question
            io.to(pin).emit("showQuestion", {
              question,
              time: question.time || 20,
            });

            game.questionStartTime = Date.now();

            // 4️⃣ Timer
            let remaining = parseInt(question.time) || 20;
            const interval = setInterval(() => {
              io.to(pin).emit("questionTimer", { remaining });
              game.remainingTime = remaining;

              if (remaining <= 0) {
                clearInterval(interval);
                io.to(pin).emit("timeUp");
                handleTimeUp(pin); 
              }
              remaining--;
            }, 1000);
          }
        }, 1000);
      }, 3000);
    }

    // ✅ Gérer la suite
    socket.on("nextQuestion", async ({ pin }) => {
      if (!game) return;
      game.currentIndex++;
      if (game.currentIndex >= game.quiz.questions.length) {
        // 🔹 Calculer le nombre total de bonnes réponses par joueur
        const leaderboard = game.participants.map((p) => {
          let correctCount = 0;

          game.quiz.questions.forEach((q, i) => {
            const ans = p.answers?.[i]; // dépend si tu sauvegardes tout ou juste le dernier
            if (!ans) return;

            const correctAnswers = q.correct
              .map((c, idx) => (c ? idx : null))
              .filter((idx) => idx !== null);

            if (Array.isArray(ans.optionIndex)) {
              // 🔹 Question multiple
              const allGood = ans.optionIndex.every((idx) => correctAnswers.includes(idx));
              if (allGood && ans.optionIndex.length === correctAnswers.length) {
                correctCount++;
              }
            } else {
              // 🔹 Question simple
              if (correctAnswers.includes(ans.optionIndex)) {
                correctCount++;
              }
            }
          });

          return {
            id: p.id,
            name: p.name,
            score: p.score,
            correctAnswers: correctCount, // ✅ ajout du compteur
          };
        })
        .sort((a, b) => b.score - a.score);

        // ✅ Sauvegarde en DB
        const session = await prisma.gameSession.create({
          data: {
            pin,
            quizId: game.quiz.id,
            hostId: game.hostId,
            mode: game.mode,
            participants: {
              create: leaderboard.map((p) => ({
                name: p.name,
                score: p.score,
                correctAnswers: p.correctAnswers,
                totalQuestions: game.quiz.questions.length,
              })),
            },
          },
        });

        // 🕒 Mise à jour explicite pour marquer la fin du quiz
        await prisma.gameSession.update({
          where: { id: session.id },
          data: { updatedAt: new Date(), isActive: false },
        });

        io.to(pin).emit("endGame", {
          leaderboard,
          totalQuestions: game.quiz.questions.length,
        });
        return;
      }
      launchQuestion(game.currentIndex);
    });
  });


  socket.on("answerQuestion", ({ pin, optionIndex }) => {
    const game = games[pin];
    if (!game) return;

    const player = game.participants.find(p => p.id === socket.id);
    if (!player) return;

    const question = game.quiz.questions[game.currentIndex];
    if (!question) return;

    // 🔹 Forcer en tableau si une seule réponse
    const selected = Array.isArray(optionIndex) ? optionIndex : [optionIndex];
    const correctAnswers = question.correct
      .map((c, i) => (c ? i : null))
      .filter((i) => i !== null);

    // 🔹 Vérifications
    const hasWrong = selected.some((i) => !question.correct[i]);
    const correctSelected = selected.filter((i) => question.correct[i]).length;

    // 🔹 Nouveau calcul isCorrect
    const isCorrect = !hasWrong && correctSelected === correctAnswers.length;

    let basePoints = 0;
    let points = 0;

    switch (game.mode) {
      case "classic":
        basePoints = 1000;
        points = hasWrong
          ? 0
          : Math.floor((correctSelected / correctAnswers.length) * basePoints);
        break;

      case "expert":
        const elapsedMs = Date.now() - game.questionStartTime;
        const elapsed = elapsedMs / 1000;
        const ratio = elapsed / game.questionDuration;

        basePoints = 1000;
        if (ratio <= 0.1) basePoints += 800;
        else if (ratio <= 0.2) basePoints += 650;
        else if (ratio <= 0.3) basePoints += 600;
        else if (ratio <= 0.4) basePoints += 450;
        else if (ratio <= 0.5) basePoints += 400;
        else if (ratio <= 0.6) basePoints += 350;
        else if (ratio <= 0.7) basePoints += 300;
        else if (ratio <= 0.8) basePoints += 200;
        else basePoints += 100;

        points = hasWrong
          ? 0
          : Math.floor((correctSelected / correctAnswers.length) * basePoints);
        break;

      case "hell":
        basePoints = 1000;
        points = hasWrong
          ? -1000
          : Math.floor((correctSelected / correctAnswers.length) * basePoints);
        break;
    }

      // maj score
      player.score += points;

      // ✅ Sauvegarder la réponse du joueur
      player.lastAnswer = {
        optionIndex: selected,
        correctAnswers,
        isCorrect,
        points,
      };

      // ✅ Sauvegarde la réponse dans le tableau complet
      if (!player.answers) player.answers = [];
      player.answers[game.currentIndex] = {
        optionIndex: selected,
        correctAnswers,
        isCorrect,
        points,
      };

      // 🔹 Notifier l’hôte pour mettre à jour le compteur
      io.to(game.hostId).emit("answerReceived", {
        total: game.participants.filter(p => p.lastAnswer).length,
      });
  });


  socket.on("showLeaderboard", ({ pin }) => {
    const game = games[pin];
    if (!game) return;

    const leaderboard = [...game.participants]
    .sort((a, b) => b.score - a.score);

    io.to(pin).emit("showLeaderboard", leaderboard);

  });

  // Déconnexion
  socket.on("disconnect", async () => {

    for (const pin in games) {
      const game = games[pin];

      if (!game) continue;

      // ⚡ Cas 1: l’hôte quitte → on supprime la partie entière
      if (socket.id === game.hostId) {
        try {
          // 1) Notifier individuellement les participants
          game.participants.forEach((p) => {
            try {
              io.to(p.id).emit("forceLeave", { reason: "host_left" });
            } catch (e) {
              console.warn("Erreur notify participant", p.id, e.message);
            }
          });

          // 2) Notifier toute la room (fallback)
          io.in(pin).emit("forceLeave", { reason: "host_left" });

          // 3) Forcer les sockets à quitter la room (libère la room côté socket.io)
          if (io.in && typeof io.in(pin).socketsLeave === "function") {
            try {
              await io.in(pin).socketsLeave(pin);
            } catch (e) {
              // certaines versions de socket.io peuvent ne pas supporter socketsLeave
              console.warn("socketsLeave failed:", e.message);
            }
          } else if (io.of("/").sockets) {
            // fallback: tenter de forcer chaque socket à quitter la room
            game.participants.forEach((p) => {
              const s = io.sockets.sockets.get(p.id);
              if (s) s.leave(pin);
            });
          }

          // 4) Supprimer la partie mémoire
          delete games[pin];

          console.log(`Host disconnected — game ${pin} removed, participants notified.`);
        } catch (err) {
          console.error("Erreur lors du nettoyage de la game:", err);
        }

        break;
      }

      // ⚡ Cas 2: un participant quitte → on le retire seulement
      const before = game.participants.length;
      game.participants = game.participants.filter((p) => p.id !== socket.id);

      if (before !== game.participants.length) {
        io.to(game.hostId).emit("updateParticipants", game.participants);
      }
    }
  });

  socket.on("reconnectHost", ({ pin }) => {
    const game = games[pin];
    if (!game) return;

    game.hostId = socket.id;
    io.to(pin).emit("hostReconnected");
  });

  // hôte perd le réseau → côté serveur
  socket.on("hostNetworkLost", ({ pin }) => {
    const game = games[pin];
    if (!game) return;

    // prévenir les participants que l'hôte a perdu le réseau
    io.to(pin).emit("hostDisconnected");

    console.log(`Host network lost — participants notified for game ${pin}.`);
  });




});

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => console.log(`🚀 Serveur lancé sur http://localhost:${PORT}`));
