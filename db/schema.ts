import { bigint, boolean, index, pgTable, primaryKey, text } from "drizzle-orm/pg-core";

// Una riga per utente: "rev" è il contatore delle modifiche della sua agenda.
export const agendaAccounts = pgTable("agenda_accounts", {
  userId: text("user_id").primaryKey(),
  rev: bigint({ mode: "number" }).notNull().default(0),
});

// Ogni evento, nota, contatto o personalizzazione è una riga indipendente.
// Le eliminazioni restano come segnaposto, così raggiungono gli altri dispositivi.
export const agendaItems = pgTable(
  "agenda_items",
  {
    userId: text("user_id").notNull().references(() => agendaAccounts.userId, { onDelete: "cascade" }),
    kind: text().notNull(),
    itemId: text("item_id").notNull(),
    // JSON serializzato dal client, restituito senza modifiche.
    data: text(),
    deleted: boolean().notNull().default(false),
    changedAt: bigint("changed_at", { mode: "number" }).notNull(),
    rev: bigint({ mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.kind, t.itemId] }),
    index("agenda_items_user_rev_idx").on(t.userId, t.rev),
  ],
);
