import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
export const watchlists = sqliteTable("watchlists", {
  owner: text("owner").primaryKey(),
  symbols: text("symbols").notNull(),
  revision: integer("revision").notNull()
});
