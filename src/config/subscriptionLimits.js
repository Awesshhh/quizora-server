// config/subscriptionLimits.js
export const subscriptionLimits = {
  Basique: {
    maxQuizzes: 5,
    maxParticipants: 10,
    allowedQuestionTypes: ["MCQ", "True/False"], // pas de Puzzle, etc.
    canUploadMedia: false,
    canExportReports: false,
  },
  Premium: {
    maxQuizzes: Infinity,
    maxParticipants: 200,
    allowedQuestionTypes: ["MCQ", "True/False", "Puzzle", "Cloud", "Survey"],
    canUploadMedia: true,
    canExportReports: true,
  },
  Business: {
    maxQuizzes: Infinity,
    maxParticipants: 500,
    allowedQuestionTypes: ["MCQ", "True/False", "Puzzle", "Cloud", "Survey"],
    canUploadMedia: true,
    canExportReports: true,
  },
  Etudiant: {
    maxQuizzes: Infinity,
    maxParticipants: 300,
    allowedQuestionTypes: ["MCQ", "True/False", "Puzzle", "Cloud", "Survey"],
    canUploadMedia: true,
    canExportReports: false,
  },
  Ecole: {
    maxQuizzes: Infinity,
    maxParticipants: 150,
    allowedQuestionTypes: ["MCQ", "True/False", "Puzzle", "Cloud", "Survey"],
    canUploadMedia: true,
    canExportReports: true,
  },
  Kids: {
    maxQuizzes: Infinity,
    maxParticipants: 100,
    allowedQuestionTypes: ["MCQ", "True/False",],
    canUploadMedia: false,
    canExportReports: false,
  },
  EntrepriseStarter: {
    maxQuizzes: Infinity,
    maxParticipants: 50,
    allowedQuestionTypes: ["MCQ", "True/False", "Cloud", "Survey"],
    canUploadMedia: true,
    canExportReports: true,
  },
  EntrepriseStandard: {
    maxQuizzes: Infinity,
    maxParticipants: 200,
    allowedQuestionTypes: ["MCQ", "True/False", "Cloud", "Survey", "Brainstorming"],
    canUploadMedia: true,
    canExportReports: true,
  },
  EntreprisePro: {
    maxQuizzes: Infinity,
    maxParticipants: 1000,
    allowedQuestionTypes: ["MCQ", "True/False", "Cloud", "Survey", "Brainstorming"],
    canUploadMedia: true,
    canExportReports: true,
  },
};
