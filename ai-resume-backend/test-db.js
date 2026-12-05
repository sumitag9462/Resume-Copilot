// Read-only connectivity diagnostic. Never enumerate or mutate user records.
require('dotenv').config();
const mongoose = require('mongoose');
(async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
    await mongoose.connection.db.command({ ping: 1 });
    console.log('MongoDB ping succeeded');
  } catch { console.error('MongoDB ping failed'); process.exitCode = 1; }
  finally { await mongoose.disconnect(); }
})();
