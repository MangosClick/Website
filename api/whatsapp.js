// Vercel only turns files in the root api/ folder into functions, so this is just the entry point.
// The real code lives in whatsapp/; @vercel/node bundles it by tracing this require.
module.exports = require('../whatsapp/handler');
