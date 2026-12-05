const path = require('node:path');
module.exports = path.resolve(process.env.UPLOAD_DIRECTORY || path.join(__dirname, '../uploads/resumes'));
