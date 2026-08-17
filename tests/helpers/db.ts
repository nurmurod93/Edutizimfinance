/**
 * Har test fayli uchun ALOHIDA baza: `edutizim_test_<label>_<random>`.
 * Vitest har test faylini alohida jarayonda ishga tushiradi, shuning uchun
 * mongoose ulanishi ham fayl bo'yicha alohida bo'ladi va testlar bir-biriga xalaqit bermaydi.
 */

import mongoose from 'mongoose';
import { ensureIndexes } from '../../src/db/indexes';
import { connectMongo, disconnectMongo, mongoUrl } from '../../src/db/mongo';

export function uniqueTestDbUrl(label: string): string {
  const url = new URL(mongoUrl());
  const suffix = Math.random().toString(36).slice(2, 8);
  url.pathname = `/edutizim_test_${label}_${suffix}`;
  return url.toString();
}

export async function setupTestDb(label: string): Promise<string> {
  const url = uniqueTestDbUrl(label);
  await connectMongo(url);
  await mongoose.connection.dropDatabase();
  await ensureIndexes();
  return url;
}

export async function teardownTestDb(): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
  }
  await disconnectMongo();
}
