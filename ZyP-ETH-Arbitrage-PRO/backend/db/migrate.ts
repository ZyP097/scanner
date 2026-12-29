import { loadEnv } from "../config/env.js";
import { Database } from "./database.js";

const db = new Database(loadEnv().DATABASE_URL);
const done = await db.migrate();
console.log(done.length ? `Migrari aplicate: ${done.join(", ")}` : "Baza de date este la zi.");
await db.close();
