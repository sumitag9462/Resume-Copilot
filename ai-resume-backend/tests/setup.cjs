// Only synthetic configuration is used in Jest workers.
process.env.GEMINI_API_KEY = 'fixture-provider';
process.env.GOOGLE_CLIENT_ID = 'fixture-client';
process.env.JWT_RESET_SECRET = 'fixture-reset-secret';

process.env.UPLOAD_DIRECTORY = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'copilot-test-'));
process.env.DOTENV_CONFIG_PATH = require('node:path').join(process.env.UPLOAD_DIRECTORY, '.env');
