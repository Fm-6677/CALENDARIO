import type { Config } from "@netlify/functions";
import { getUser } from "@netlify/identity";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { agendaAccounts, agendaItems } from "../../db/schema.js";
import { parseSyncRequest } from "./lib/sync-request.mjs";

const PAGE_ITEMS = 500;
const PAGE_CHARS = 2_000_000;

const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

type Row = typeof agendaItems.$inferSelect;
const toClient = (r: Row) => ({ kind: r.kind, id: r.itemId, data: r.deleted ? null : r.data, t: r.changedAt });

export default async (req: Request) => {
  // Il tipo JSON obbliga il browser al controllo CORS: altri siti non possono scrivere qui.
  if (!(req.headers.get("content-type") || "").startsWith("application/json"))
    return json({ error: "Formato non supportato" }, 415);

  const user = await getUser();
  if (!user?.id) return json({ error: "Accesso richiesto" }, 401);

  const input = parseSyncRequest(await req.json().catch(() => null));
  if (!input) return json({ error: "Richiesta di sincronizzazione non valida" }, 400);

  try {
    const refused: Row[] = [];
    if (input.changes.length) {
      await db.transaction(async (tx) => {
        await tx.insert(agendaAccounts).values({ userId: user.id }).onConflictDoNothing();
        // Il blocco sulla riga mette in fila le scritture dei dispositivi dello stesso utente.
        const [account] = await tx.select().from(agendaAccounts).where(eq(agendaAccounts.userId, user.id)).for("update");
        let rev = account.rev;
        const now = Date.now();
        for (const change of input.changes) {
          const values = {
            data: change.data,
            deleted: change.data === null,
            changedAt: Math.min(change.t, now),
            rev: rev + 1,
          };
          const written = await tx
            .insert(agendaItems)
            .values({ userId: user.id, kind: change.kind, itemId: change.id, ...values })
            .onConflictDoUpdate({
              target: [agendaItems.userId, agendaItems.kind, agendaItems.itemId],
              set: values,
              // Vince la modifica più recente.
              setWhere: sql`${agendaItems.changedAt} <= ${values.changedAt}`,
            })
            .returning({ rev: agendaItems.rev });
          if (written.length) rev++;
          else {
            const [current] = await tx.select().from(agendaItems).where(
              and(eq(agendaItems.userId, user.id), eq(agendaItems.kind, change.kind), eq(agendaItems.itemId, change.id)),
            );
            if (current) refused.push(current);
          }
        }
        await tx.update(agendaAccounts).set({ rev }).where(eq(agendaAccounts.userId, user.id));
      });
    }

    const rows = await db.select().from(agendaItems)
      .where(and(eq(agendaItems.userId, user.id), gt(agendaItems.rev, input.since)))
      .orderBy(asc(agendaItems.rev))
      .limit(PAGE_ITEMS + 1);
    const page: Row[] = [];
    let chars = 0;
    for (const row of rows) {
      chars += row.data?.length ?? 0;
      if (page.length === PAGE_ITEMS || (page.length && chars > PAGE_CHARS)) break;
      page.push(row);
    }
    return json({
      user: user.id,
      rev: page.at(-1)?.rev ?? input.since,
      more: page.length < rows.length,
      changes: [...refused, ...page].map(toClient),
    });
  } catch (error) {
    console.error("sync error", error);
    return json({ error: "Sincronizzazione non riuscita" }, 500);
  }
};

export const config: Config = { path: "/api/sync", method: "POST" };
