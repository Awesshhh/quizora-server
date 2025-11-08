import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  const plans = [
    {
      name: "Basique",
      monthly: 0,
      yearly: 0,
      features: [
        "Jusqu’à 5 quiz maximum",
        "10 participants par session",
        "QCM et Vrai/Faux",
        "Classement en direct",
        "Accès via code PIN",
      ],
    },
    {
      name: "Premium",
      monthly: 15,
      yearly: 150,
      features: [
        "Quiz illimités",
        "200 participants",
        "Types avancés : Puzzle, Nuage de mots, Sondage",
        "Images, audio, GIFs",
        "Classements personnalisés",
        "Rapports basiques",
        "Mode équipe",
      ],
    },
    {
      name: "Business",
      monthly: 30,
      yearly: 300,
      features: [
        "500 participants",
        "Banque de questions partagée",
        "Branding entreprise",
        "Rapports avancés",
        "Intégration Zoom, Teams, Meet",
        "Support prioritaire",
      ],
    },
    {
      name: "Étudiant",
      monthly: 10,
      yearly: 100,
      features: [
        "Quiz illimités",
        "300 participants",
        "Bibliothèque publique de quiz",
        "Classements & statistiques",
      ],
    },
    {
      name: "École",
      monthly: 40,
      yearly: 400,
      features: [
        "150 participants",
        "Quiz collaboratifs",
        "Rapports détaillés",
        "Gestion des classes et comptes élèves",
        "Mode devoirs",
        "Multi-professeurs",
      ],
    },
    {
      name: "Kids",
      monthly: 35,
      yearly: 350,
      features: [
        "Interface simplifiée",
        "Quiz éducatifs prédéfinis",
        "100 participants",
        "Contrôle parental",
        "Personnalisation des avatars",
      ],
    },
    {
      name: "Entreprise Starter",
      monthly: 10,
      yearly: null,
      features: [
        "50 participants",
        "Quiz & sondages interactifs",
        "Arrière-plans & thèmes pro",
      ],
    },
    {
      name: "Entreprise Standard",
      monthly: 20,
      yearly: null,
      features: [
        "200 participants",
        "Nuages de mots, brainstormings",
        "Intégration Google/Microsoft",
        "Mode présentation pro",
        "Q&A interactif",
      ],
    },
    {
      name: "Entreprise Pro",
      monthly: 20,
      yearly: null,
      features: [
        "1000 participants",
        "Rapports avancés (NPS®, sondages)",
        "Sessions de Q&A avec modération",
        "Cours en direct & certificats",
        "Supports générés par IA",
      ],
    },
  ];

  for (const plan of plans) {
    await prisma.subscriptionPlan.upsert({
      where: { name: plan.name },
      update: plan,
      create: plan,
    });
  }
}

main()
  .then(() => {
    console.log("✅ Plans d'abonnement insérés !");
    prisma.$disconnect();
  })
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
