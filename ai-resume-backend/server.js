// ============================================================
// server.js — ENTRY POINT
// ============================================================

const dotenv = require('dotenv');
const mongoose = require('mongoose');

if (process.env.NODE_ENV !== 'test' && !process.env.JEST_WORKER_ID) dotenv.config({ quiet: true });

// Ensure critical environment variables are present
const requiredEnv = ['MONGO_URI', 'JWT_SECRET', 'GEMINI_API_KEY'];
if (process.env.NODE_ENV === 'production') {
  requiredEnv.push('JWT_RESET_SECRET', 'CLIENT_URL');
}
const missingEnv = requiredEnv.filter(env => !process.env[env]);

if (missingEnv.length > 0) {
  console.error(`\n❌ CRITICAL STARTUP ERROR: Missing required environment variables:\n   ${missingEnv.join(', ')}\n`);
  console.error('Please verify that these are set in your .env file or host environment settings.');
  process.exit(1);
}

if (process.env.NODE_ENV === 'production') {
  if (process.env.JWT_SECRET === process.env.JWT_RESET_SECRET) {
    console.error('\n❌ CRITICAL STARTUP ERROR: JWT_SECRET and JWT_RESET_SECRET must be distinct.');
    process.exit(1);
  }
  if (process.env.JWT_SECRET.length < 16 || process.env.JWT_RESET_SECRET.length < 16) {
    console.error('\n❌ CRITICAL STARTUP ERROR: JWT_SECRET and JWT_RESET_SECRET must be at least 16 characters long.');
    process.exit(1);
  }
}

// Warn about missing email delivery config (fails closed on OTP send outside tests)
const hasSmtp = Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);
if (!process.env.BREVO_API_KEY && !hasSmtp) {
  console.warn('\n⚠️  STARTUP WARNING: Neither BREVO_API_KEY nor SMTP (EMAIL_USER + EMAIL_PASS) is configured.');
  console.warn('   OTP verification and password reset emails will fail closed until email transport is configured.\n');
}

const connectDB = require('./config/db');
const app       = require('./app');

const PORT = process.env.PORT || 5000;

let server;
let isShuttingDown = false;

// A36: Await database readiness before announcing/serving API readiness
const startServer = async () => {
  try {
    await connectDB();
    server = app.listen(PORT, () => {
      console.log(`🚀 Server running on http://localhost:${PORT}`);
    });

    const handleShutdown = async (signal, exitCode = 0) => {
      if (isShuttingDown) return;
      isShuttingDown = true;
      console.log(`\nReceived ${signal}. Gracefully shutting down...`);
      if (server) {
        server.close(async () => {
          console.log('HTTP server closed.');
          try {
            await mongoose.connection.close();
            console.log('MongoDB connection closed.');
            process.exit(exitCode);
          } catch (err) {
            console.error('Error closing MongoDB connection:', err.message);
            process.exit(1);
          }
        });
        server.closeIdleConnections?.();

        // Force shutdown after 10s if graceful close hangs
        setTimeout(() => {
          console.error('Forced exit after timeout.');
          server.closeAllConnections?.();
          process.exit(1);
        }, 10000).unref();
      } else {
        process.exit(exitCode);
      }
    };

    process.on('SIGTERM', () => handleShutdown('SIGTERM'));
    process.on('SIGINT', () => handleShutdown('SIGINT'));
    process.on('unhandledRejection', (reason) => {
      console.error('Unhandled Promise Rejection:', reason?.message || reason);
    });
    process.on('uncaughtException', (err) => {
      console.error('Uncaught Exception:', err?.message || err);
      handleShutdown('uncaughtException', 1);
    });

    return server;
  } catch (err) {
    console.error('Server startup failed:', err.message);
    process.exit(1);
  }
};

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

module.exports = { startServer };
