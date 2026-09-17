import swaggerJsdoc from "swagger-jsdoc";

const options = {
  definition: {
    openapi: "3.0.0",
    info: {
      title: "PACEE API",
      version: "1.0.0",
      description: "PACEE sports venue booking platform REST API",
    },
    servers: [
      { url: "http://localhost:5000", description: "Local" },
      { url: "https://pacee-backend.onrender.com", description: "Production" },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
          description: "Firebase ID token obtained from the client SDK",
        },
      },
    },
  },
  apis: [
    "./src/routes/auth.routes.js",
    "./src/routes/profile.routes.js",
    "./src/routes/venues.routes.js",
    "./src/routes/bookings.routes.js",
    "./src/routes/payments.routes.js",
    "./src/routes/chat.routes.js",
    "./src/routes/matches.routes.js",
    "./src/routes/competitiveRating.routes.js",
    "./src/routes/playCalls.routes.js",
    "./src/routes/blocks.routes.js",
    "./src/routes/reports.routes.js",
    "./src/routes/notifications.routes.js",
  ],
};

export const swaggerSpec = swaggerJsdoc(options);
