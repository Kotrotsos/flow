// Load .env before any other module reads process.env.
// Imported first from index.js — ESM evaluates imports in order.
try {
  process.loadEnvFile()
} catch {
  // no .env file — rely on real environment variables (Railway)
}
