import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import apiRouter from './server/api';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// API endpoints
app.use('/api', apiRouter);

// Explicit default logo route
app.get('/default-logo.svg', (_req, res) => {
  const p1 = path.resolve(__dirname, 'dist/default-logo.svg');
  const p2 = path.resolve(__dirname, 'public/default-logo.svg');
  const p3 = path.resolve(__dirname, 'uploads/logos/default_logo.svg');
  if (fs.existsSync(p1)) return res.sendFile(p1);
  if (fs.existsSync(p2)) return res.sendFile(p2);
  if (fs.existsSync(p3)) return res.sendFile(p3);
  return res.redirect('/api/default-logo.svg');
});

// Explicit Service Worker route for Web Push Notifications
app.get('/sw.js', (_req, res) => {
  const p1 = path.resolve(__dirname, 'dist/sw.js');
  const p2 = path.resolve(__dirname, 'public/sw.js');
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Service-Worker-Allowed', '/');
  if (fs.existsSync(p1)) return res.sendFile(p1);
  if (fs.existsSync(p2)) return res.sendFile(p2);
  return res.status(404).send('// Service worker not found');
});

// Serve static frontend files from 'dist' in production
const distPath = path.resolve(__dirname, 'dist');
app.use(express.static(distPath));

// Fallback to index.html for SPA routing
app.get('*', (_req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

app.listen(Number(PORT), '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
