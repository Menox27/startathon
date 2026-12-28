// Runs the matching batch once: `npm run matching:batch`. Schedule it nightly (cron, Task Scheduler or CI).
import { prisma } from "../core/db.js";
import { computeMatchSuggestions } from "./matching-batch.js";

const result = await computeMatchSuggestions(prisma);
console.log(`Matching batch: ${result.eligible} opted-in students, ${result.pairs} suggested pairs.`);
await prisma.$disconnect();
process.exit(0);
