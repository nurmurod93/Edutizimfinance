import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Har test fayli o'ziga alohida DB yaratadi (tests/helpers/db.ts), shuning uchun
    // fayllar bir-biriga xalaqit bermaydi. Fayl ichida esa testlar ketma-ket ketadi —
    // buxgalteriya stsenariylarida yozuv tartibi muhim.
    fileParallelism: true,
    sequence: { concurrent: false },
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
