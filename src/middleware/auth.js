// server/src/middleware/auth.js

import jwt from "jsonwebtoken";



export function authMiddleware(req, res, next) {
  const authHeader = req.headers["authorization"];
  const token = authHeader.split(" ")[1];
  
  console.log("Header Authorization reçu:", authHeader);
  console.log("Token extrait:", token);

  if (!authHeader) {
    console.log("❌ Aucun header Authorization");
    return res.status(401).json({ error: "Token manquant" });
  }

  if (!token) {
    console.log("❌ Pas de token dans Authorization:", authHeader);
    return res.status(401).json({ error: "Token manquant" });
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) {
      console.log("❌ Erreur vérification JWT:", err.message);
      return res.status(403).json({ error: "Token invalide" });
    }

    //console.log("✅ Token décodé:", decoded);
    req.user = decoded; // ⚡ On injecte l'utilisateur dans req.user
    next();
  });


}
