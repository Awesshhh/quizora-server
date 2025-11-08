import express from "express";
import { PrismaClient } from "@prisma/client";
import { customAlphabet } from "nanoid";
import QRCode from "qrcode";

const prisma = new PrismaClient();
const router = express.Router();
const genPin = customAlphabet("1234567890", 6);

// In-memory live sessions
const sessions = new Map(); // pin -> { sessionId, quiz, players: Map, status, currentIndex, answers, deadline, timer }

router.post("/", async (req, res) => {
  const { quizId } = req.body || {};
  const quiz = await prisma.quiz.findFirst({
    where: { id: quizId, ownerId: req.user.id },
    include: { questions: { include: { options: true }, orderBy: { orderIndex: "asc" } } }
  });
  if (!quiz) return res.status(404).json({ error: "Quiz not found" });
  let pin = genPin();
  while (sessions.has(pin)) pin = genPin();
  const session = await prisma.sessionGame.create({ data: { quizId: quiz.id, pin, status: "lobby", currentQuestionIdx: 0 } });
  sessions.set(pin, { sessionId: session.id, quiz, players: new Map(), status: "lobby", currentIndex: 0, answers: new Map(), deadline: null, timer: null });
  res.json({ pin });
});

router.get("/:pin", async (req, res) => {
  res.json({ exists: sessions.has(req.params.pin) });
});

router.get("/:pin/qrcode", async (req, res) => {
  const pin = req.params.pin;
  const joinUrl = `${process.env.CLIENT_ORIGIN || "http://localhost:5173"}/join?pin=${pin}`;
  const png = await QRCode.toDataURL(joinUrl);
  const b64 = png.split(",")[1];
  const buf = Buffer.from(b64, "base64");
  res.setHeader("Content-Type", "image/png");
  res.send(buf);
});

export function attachGameServer(io) {
  function broadcastLobby(pin) {
    const sess = sessions.get(pin);
    if (!sess) return;
    const players = Array.from(sess.players.values()).map(p => ({ id: p.id, name: p.name, score: p.score }));
    io.to(`sess_${pin}`).emit("lobby:update", { pin, players });
  }

  function emitQuestion(pin) {
    const sess = sessions.get(pin);
    if (!sess) return;
    const q = sess.quiz.questions[sess.currentIndex];
    const now = Date.now();
    const duration = (q.timeLimitSec || 20) * 1000;
    sess.status = "inQuestion";
    sess.deadline = now + duration;
    sess.answers = new Map();
    clearTimeout(sess.timer);
    sess.timer = setTimeout(() => revealAnswer(pin), duration + 300);
    io.to(`sess_${pin}`).emit("question:show", {
      number: sess.currentIndex + 1,
      total: sess.quiz.questions.length,
      text: q.text,
      choices: q.options.map((o, i) => ({ index: i, label: o.text })),
      deadline: sess.deadline,
      type: q.type
    });
  }

  async function revealAnswer(pin) {
    const sess = sessions.get(pin);
    if (!sess) return;
    if (sess.status !== "inQuestion") return;
    const q = sess.quiz.questions[sess.currentIndex];
    sess.status = "reveal";
    const now = Date.now();
    const total = (q.timeLimitSec || 20) * 1000;
    for (const [pid, player] of sess.players.entries()) {
      const ans = sess.answers.get(pid);
      if (!ans) continue;
      const correctIdx = q.options.findIndex(o => o.isCorrect);
      const correct = ans.choiceIndex === correctIdx;
      let points = 0;
      if (correct) {
        const left = Math.max(0, sess.deadline - ans.ts);
        const bonus = Math.round(500 * (left / total));
        points = 1000 + bonus;
        player.score += points;
      }
      try {
        await prisma.response.create({
          data: {
            participantId: player.dbId,
            questionId: q.id,
            selected: ans.choiceIndex,
            isCorrect: correct,
            points
          }
        });
      } catch {}
    }
    const scoreboard = Array.from(sess.players.values()).map(p => ({ id: p.id, name: p.name, score: p.score })).sort((a,b)=>b.score-a.score);
    io.to(`sess_${pin}`).emit("question:reveal", { correctIndex: q.options.findIndex(o=>o.isCorrect), scoreboard });
  }

  function endGame(pin) {
    const sess = sessions.get(pin);
    if (!sess) return;
    clearTimeout(sess.timer);
    sess.status = "ended";
    const finalBoard = Array.from(sess.players.values()).map(p => ({ id: p.id, name: p.name, score: p.score })).sort((a,b)=>b.score-a-score);
    io.to(`sess_${pin}`).emit("game:ended", { scoreboard: finalBoard });
  }

  io.on("connection", (socket) => {
    socket.on("host:join", async ({ pin }) => {
      const sess = sessions.get(pin);
      if (!sess) return socket.emit("error", { message: "Session introuvable." });
      socket.join(`sess_${pin}`);
      socket.emit("host:joined", { pin, quizTitle: sess.quiz.title });
      broadcastLobby(pin);
    });

    socket.on("host:start", ({ pin }) => {
      const sess = sessions.get(pin);
      if (!sess || sess.status !== "lobby") return;
      sess.currentIndex = 0;
      emitQuestion(pin);
    });

    socket.on("host:next", ({ pin }) => {
      const sess = sessions.get(pin);
      if (!sess) return;
      if (sess.status === "inQuestion") return;
      sess.currentIndex += 1;
      if (sess.currentIndex >= sess.quiz.questions.length) endGame(pin);
      else emitQuestion(pin);
    });

    socket.on("player:join", async ({ pin, name }) => {
      const sess = sessions.get(pin);
      if (!sess) return socket.emit("player:error", { message: "Code PIN invalide." });
      const p = await prisma.participant.create({ data: { sessionId: sess.sessionId, name: (name||"Joueur").slice(0,30) } });
      const player = { id: socket.id, name: p.name, score: 0, dbId: p.id };
      sess.players.set(socket.id, player);
      socket.join(`sess_${pin}`);
      socket.emit("player:joined", { id: player.id, pin, name: player.name });
      broadcastLobby(pin);

      socket.on("disconnect", () => { if (!sessions.has(pin)) return; sess.players.delete(socket.id); broadcastLobby(pin); });

      socket.on("player:answer", ({ choiceIndex }) => {
        if (sess.status !== "inQuestion") return;
        if (sess.answers.has(socket.id)) return;
        sess.answers.set(socket.id, { choiceIndex, ts: Date.now() });
        io.to(`sess_${pin}`).emit("question:answersCount", { count: sess.answers.size });
      });

      socket.on("player:blur", () => { /* anti-triche basique */ });
    });
  });
}

export default { router, attachGameServer };
