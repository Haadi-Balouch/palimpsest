import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
  Module,
  Param,
  Query,
  Req,
  Res,
  Injectable,
  ExecutionContext,
  BadRequestException,
  UnauthorizedException,
  ValidationPipe,
  Header,
} from "@nestjs/common";
import { static as files, Request, Response, NextFunction } from "express";
import { compare, hashSync } from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID, randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { collectDefaultMetrics, register, Histogram } from "prom-client";
import { init, db, Ledger, cacheStatus } from "./store";
import { Command, Login, CheckDto } from "./folio";
import {
  collection,
  collectionRevision,
  model,
  recommend,
  analyse,
  diagnoseArrangement,
  Reading,
} from "./evidence";

const releaseId = process.env.RELEASE_ID || "1.0.0-local";
const secret = process.env.JWT_SECRET || randomBytes(48).toString("hex");
if (
  process.env.DATABASE_URL &&
  (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
)
  throw new Error("Set a shared signing key");

const credentials = new Map(
  ["curator", "examiner", "historian"].map((role) => {
    const pass = process.env[role.toUpperCase() + "_PASSWORD"];
    if (process.env.DATABASE_URL && !pass)
      throw new Error("Configure role passwords");
    return [role, hashSync(pass || role + "-local", 10)];
  }),
);

const auth = { issuer: "palimpsest", audience: "console" };
const latency = new Histogram({
  name: "palimpsest_http_seconds",
  help: "HTTP latency",
  labelNames: ["method", "status"],
  buckets: [0.005, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
});
collectDefaultMetrics();

@Injectable()
class Session {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    try {
      const payload = jwt.verify(
        (req.headers.authorization || "").replace(/^Bearer /, ""),
        secret,
        { ...auth, algorithms: ["HS256"] },
      );
      req.actor = payload.sub;
    } catch {
      throw new UnauthorizedException();
    }
    if (req.params.id && !/^[a-z0-9-]{1,40}$/.test(req.params.id))
      throw new BadRequestException("Invalid folio");
    return true;
  }
}

@Controller()
class Public {
  @Get("health") async health() {
    await db.query("SELECT 1");
    return {
      ok: true,
      node: hostname(),
      release: releaseId,
      redis: cacheStatus(),
      collection: collection.name,
      collectionRevision,
      model: model.version,
    };
  }

  @Get("metrics")
  @Header("Content-Type", "text/plain; version=0.0.4")
  metrics() {
    return register.metrics();
  }

  @Post("login") async login(@Body() input: Login) {
    const hash = credentials.get(input.name);
    if (!hash || !(await compare(input.password, hash)))
      throw new UnauthorizedException();
    return {
      role: input.name,
      token: jwt.sign({}, secret, {
        ...auth,
        subject: input.name,
        expiresIn: "45m",
      }),
    };
  }
}

@Controller("api")
@UseGuards(Session)
class ConsoleApi {
  constructor(private readonly ledger: Ledger) {}

  @Get("collection") collection() {
    return { ...collection, revision: collectionRevision, model, releaseId };
  }

  @Get("folio/:id/plan") async plan(
    @Param("id") id: string,
    @Query("at") at?: string,
  ) {
    return recommend(
      await this.ledger.read(id, at === undefined ? undefined : Number(at)),
    );
  }

  @Get("folio/:id/analysis") async analysis(
    @Param("id") id: string,
    @Query("at") at?: string,
    @Query("omit") omit?: string,
    @Query("allowance") allowanceParam?: string,
  ) {
    const s = await this.ledger.read(
      id,
      at === undefined ? undefined : Number(at),
    );
    const omitSet = new Set(
      (omit || "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    );
    let allowance = collection.allowance;
    if (allowanceParam !== undefined && allowanceParam !== "") {
      allowance = Number(allowanceParam);
      if (!Number.isInteger(allowance) || allowance < 0) {
        throw new BadRequestException("Invalid allowance");
      }
    }
    return analyse(
      s.readings.filter((r: Reading) => !omitSet.has(r.test)),
      { allowance, folioId: id, version: s.version },
    );
  }

  @Post("folio/:id/check") async check(
    @Param("id") id: string,
    @Body() input: CheckDto,
    @Query("at") at?: string,
  ) {
    const s = await this.ledger.read(
      id,
      at === undefined ? undefined : Number(at),
    );
    const diag = diagnoseArrangement(
      input.key,
      s.readings,
      input.allowance ?? collection.allowance,
    );
    if (diag.valid && diag.world) {
      return { ...diag.world, valid: true, reasons: [] };
    }
    return { valid: false, key: null, reasons: diag.reasons };
  }

  @Get("folio/:id") async state(
    @Param("id") id: string,
    @Query("at") at: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { data, cacheState } = await this.ledger.readWithMeta(
      id,
      at === undefined ? undefined : Number(at),
    );
    res.setHeader("X-Cache", cacheState);
    return data;
  }

  @Get("folio/:id/events") events(@Param("id") id: string) {
    return this.ledger.events(id);
  }

  @Post("folio/:id") command(
    @Param("id") id: string,
    @Body() c: Command,
    @Req() req: Request & { actor: string },
  ) {
    return this.ledger.apply(id, c, req.actor);
  }
}

@Module({ controllers: [Public, ConsoleApi], providers: [Session, Ledger] })
class App {}

async function main() {
  await init();
  const app = await NestFactory.create(App);
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.use(
    (req: Request & { actor?: string }, res: Response, next: NextFunction) => {
      const request = randomUUID();
      const stop = latency.startTimer();
      res.setHeader("X-Request-Id", request);
      res.setHeader("X-Node", hostname());
      res.setHeader("X-Release", releaseId);
      res.on("finish", () => {
        const seconds = stop({
          method: req.method,
          status: String(res.statusCode),
        });
        const folioMatch = /^\/api\/folio\/([a-z0-9-]+)/.exec(req.path);
        console.log(
          JSON.stringify({
            ts: new Date().toISOString(),
            request,
            node: hostname(),
            release: releaseId,
            method: req.method,
            path: req.path,
            folio: folioMatch ? folioMatch[1] : undefined,
            actor: req.actor || undefined,
            status: res.statusCode,
            cache: res.getHeader("X-Cache") || undefined,
            seconds,
          }),
        );
      });
      next();
    },
  );
  app.use(files("public"));
  await app.listen(
    Number(process.env.PORT || 3000),
    process.env.HOST || "127.0.0.1",
  );
}
void main();
