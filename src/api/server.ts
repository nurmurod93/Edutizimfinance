import { pathToFileURL } from 'node:url';
import cors from 'cors';
import express, { type Express } from 'express';
import { connectMongo, disconnectMongo, mongoUrl } from '../db/mongo';
import { router } from './routes';

export function createApp(): Express {
  const app = express();
  app.use(cors()); // auth yo'q, CORS ochiq (doiradan tashqarida)
  app.use(express.json());
  app.use(router);
  app.use((_req, res) => {
    res.status(404).json({ error: 'Bunday endpoint yo\'q' });
  });
  return app;
}

export async function startServer(port = Number(process.env.PORT ?? 3000)) {
  await connectMongo();
  const server = createApp().listen(port, () => {
    console.log(`EduTizim Finance API → http://localhost:${port}`);
    console.log(`Mongo: ${mongoUrl()}`);
  });
  return server;
}

// Faqat to'g'ridan-to'g'ri ishga tushirilganda server ko'tariladi.
// bench.ts bu fayldan createApp() ni import qiladi — o'shanda avtomatik start bo'lmaydi.
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  startServer().catch(async (error) => {
    console.error('Server ishga tushmadi:', error);
    await disconnectMongo().catch(() => undefined);
    process.exit(1);
  });
}
