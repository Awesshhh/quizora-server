// server/src/routes/contact.js
import express from "express";
import nodemailer from "nodemailer";
import rateLimit from "express-rate-limit";
import xss from "xss";
import { z } from "zod";

const router = express.Router();

// 1) Validation
const ContactSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  category: z.string().min(2).max(50),
  subject: z.string().min(2).max(150),
  message: z.string().min(5).max(5000),
  // recaptchaToken: z.string().optional(), // activez si vous validez reCAPTCHA côté serveur
});

// 2) Anti-abuse
const limiter = rateLimit({
  windowMs: 60_000, // 1 min
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
});
router.use(limiter);

// 3) Transport SMTP via variables d’environnement
// Exemples à définir: SMTP_HOST, SMTP_PORT, SMTP_SECURE ("true"/"false"), SMTP_USER, SMTP_PASS
// DEST_EMAIL: destinataire final (ex: vous)
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: String(process.env.SMTP_SECURE || "false") === "true",
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS, // pour Gmail: mot de passe d’application
  },
});

router.post("/", async (req, res) => {
  try {
    const parsed = ContactSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: "Requête invalide", issues: parsed.error.issues });
    }

    const { name, email, category, subject, message } = parsed.data;

    // Optionnel: vérification reCAPTCHA serveur ici

    // Assainissement simple HTML
    const safeName = xss(name);
    const safeEmail = xss(email);
    const safeCategory = xss(category);
    const safeSubject = xss(subject);
    const safeMessage = xss(message).replace(/\n/g, "<br/>");

    const mailOptions = {
      from: {
        name: "Quizora Contact",
        address: process.env.SMTP_USER, // évite le spoofing
      },
      to: process.env.DEST_EMAIL, // ex: "contact@votredomaine.com"
      replyTo: safeEmail,         // permet de répondre au demandeur
      subject: `[Contact Quizora] ${safeSubject}`,
      text:
        `Nouvelle demande de contact
        Nom: ${safeName}
        Email: ${safeEmail}
        Catégorie: ${safeCategory}
        Sujet: ${safeSubject}
        Message:
        ${message}`,
      html: `
        <h3>Nouvelle demande de contact</h3>
        <p><strong>Nom :</strong> ${safeName}</p>
        <p><strong>Email :</strong> ${safeEmail}</p>
        <p><strong>Catégorie :</strong> ${safeCategory}</p>
        <p><strong>Sujet :</strong> ${safeSubject}</p>
        <p><strong>Message :</strong><br/>${safeMessage}</p>
      `,
    };

    await transporter.sendMail(mailOptions);
    return res.status(200).json({ success: true, message: "Email envoyé avec succès." });
  } catch (error) {
    console.error("Erreur d'envoi:", error);
    return res.status(500).json({ success: false, message: "Échec de l'envoi du message." });
  }
});

export default router;
