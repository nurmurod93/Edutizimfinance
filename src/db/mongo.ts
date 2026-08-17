import mongoose from 'mongoose';
import 'dotenv/config';

export const DEFAULT_MONGO_URL = 'mongodb://127.0.0.1:27017/edutizim_finance';

export function mongoUrl(): string {
  return process.env.MONGO_URL ?? DEFAULT_MONGO_URL;
}

export async function connectMongo(url: string = mongoUrl()): Promise<typeof mongoose> {
  // Mongoose 8: buffering o'chirilgan — ulanmasdan yozishga urinish darhol xato beradi,
  // sekin-sekin timeout bo'lib turmaydi.
  mongoose.set('bufferCommands', false);
  mongoose.set('strictQuery', true);
  await mongoose.connect(url, { serverSelectionTimeoutMS: 10_000 });
  return mongoose;
}

export async function disconnectMongo(): Promise<void> {
  await mongoose.disconnect();
}
