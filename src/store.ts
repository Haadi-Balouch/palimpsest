import {
  DataSource,
  Entity,
  Column,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  Index,
} from "typeorm";
import {
  Injectable,
  ConflictException,
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createClient } from "redis";
import {
  Command,
  State,
  canonicalCommand,
  decide,
  opening,
  view,
} from "./folio";
import { collectionRevision, model } from "./evidence";
import { Counter } from "prom-client";

@Entity()
export class Folio {
  @PrimaryColumn() id!: string;
  @Column("simple-json") state!: State;
}

@Entity()
@Index(["folio", "version"], { unique: true })
@Index(["folio", "key"], { unique: true })
export class Decision {
  @PrimaryGeneratedColumn() seq!: number;
  @Column() folio!: string;
  @Column() version!: number;
  @Column() actor!: string;
  @Column() key!: string;
  @Column("simple-json") command!: Command;
  @Column("simple-json") snapshot!: State;
  @Column() at!: string;
}

const url = process.env.DATABASE_URL;
const common = { entities: [Folio, Decision], synchronize: !url };
export const db = new DataSource(
  url
    ? { type: "postgres", url, ...common }
    : {
        type: "sqljs",
        location: process.env.DB_FILE || "palimpsest.sqlite",
        autoSave: true,
        ...common,
      },
);

const hits = new Counter({
  name: "palimpsest_cache_reads_total",
  help: "Read paths",
  labelNames: ["result"],
});

const commits = new Counter({
  name: "palimpsest_decisions_total",
  help: "Decisions",
  labelNames: ["action"],
});

export const cache = process.env.REDIS_URL
  ? createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true })
  : null;
cache?.on("error", () => console.warn("Cache offline"));

export function cacheStatus(): "ready" | "degraded" | "disabled" {
  if (!cache) return "disabled";
  return cache.isReady ? "ready" : "degraded";
}

export async function init() {
  await db.initialize();
  if (cache)
    void cache.connect().catch(() => console.warn("Cache unavailable"));
}

function wrapDbError(err: unknown): never {
  if (
    err instanceof BadRequestException ||
    err instanceof ConflictException ||
    err instanceof ServiceUnavailableException
  ) {
    throw err;
  }
  const code = (err as { code?: string })?.code || "";
  if (
    code === "ECONNREFUSED" ||
    code === "57P01" ||
    code === "08006" ||
    code === "08001"
  ) {
    throw new ServiceUnavailableException(
      "Authoritative archive database is unavailable",
    );
  }
  throw err;
}

@Injectable()
export class Ledger {
  private tail = Promise.resolve();

  async events(id: string) {
    try {
      return await db
        .getRepository(Decision)
        .find({ where: { folio: id }, order: { version: "ASC" } });
    } catch (err) {
      wrapDbError(err);
    }
  }

  async readWithMeta(id: string, cut?: number) {
    const k =
      cut === undefined
        ? `folio:${id}:live`
        : `folio:${id}:v${cut}`;

    if (cache?.isReady) {
      const cached = await cache.get(k).catch(() => null);
      if (cached) {
        hits.inc({ result: "hit" });
        return { data: JSON.parse(cached), cacheState: "HIT" as const };
      }
      hits.inc({ result: "miss" });
    } else if (cache) {
      hits.inc({ result: "bypass" });
    } else {
      hits.inc({ result: "miss" });
    }

    try {
      let state =
        (await db.getRepository(Folio).findOneBy({ id }))?.state ?? opening();
      if (cut !== undefined) {
        if (!Number.isInteger(cut) || cut < 0 || cut > state.version)
          throw new BadRequestException("Unknown version");
        state =
          (await this.events(id)).filter((e) => e.version <= cut).at(-1)
            ?.snapshot ?? opening();
      }
      const data = view(state, id);
      if (cache?.isReady) {
        const ttl = cut === undefined ? 20 : 300;
        await cache.set(k, JSON.stringify(data), { EX: ttl }).catch(() => null);
      }
      return {
        data,
        cacheState: cache?.isReady ? ("MISS" as const) : ("BYPASS" as const),
      };
    } catch (err) {
      wrapDbError(err);
    }
  }

  async read(id: string, cut?: number) {
    const { data } = await this.readWithMeta(id, cut);
    return data;
  }

  async apply(id: string, c: Command, actor: string) {
    const run = () =>
      db.transaction(async (manager) => {
        const repo = manager.getRepository(Folio);
        if (url) {
          // Lock order: 1) folio-scoped advisory xact lock (serialises new & existing folio writes)
          //             2) row-level FOR UPDATE lock on existing folio row
          await manager.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
            id,
          ]);
        }
        let folio = await repo.findOne({
          where: { id },
          ...(url ? { lock: { mode: "pessimistic_write" as const } } : {}),
        });
        if (!folio) folio = repo.create({ id, state: opening() });

        const journal = manager.getRepository(Decision);
        const prev = await journal.findOneBy({ folio: id, key: c.key });
        if (prev) {
          const prevCanon = JSON.stringify(canonicalCommand(prev.command));
          const nextCanon = JSON.stringify(canonicalCommand(c));
          if (prev.actor !== actor || prevCanon !== nextCanon) {
            throw new ConflictException(
              "Idempotency key reused with a different command or actor",
            );
          }
          return {
            state: view(prev.snapshot, id),
            replayed: true,
          };
        }

        folio.state = decide(folio.state, c, actor);
        await repo.save(folio);
        await journal.insert({
          folio: id,
          version: folio.state.version,
          key: c.key,
          actor,
          command: c,
          snapshot: {
            ...folio.state,
            collectionRevision,
            modelVersion: model.version,
          },
          at: new Date().toISOString(),
        });
        return {
          state: view(folio.state, id),
          replayed: false,
        };
      });

    const op = url ? run() : this.tail.then(run);
    if (!url)
      this.tail = op.then(
        () => {},
        () => {},
      );
    let result: { state: ReturnType<typeof view>; replayed: boolean };
    try {
      result = await op;
    } catch (err) {
      wrapDbError(err);
    }
    if (!result.replayed) {
      commits.inc({ action: c.action });
      if (cache?.isReady) {
        await cache.del(`folio:${id}:live`).catch(() => null);
      }
    }
    return result.state;
  }
}
