import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import {
  IsString,
  Length,
  Matches,
  Min,
  IsOptional,
  IsInt,
  IsIn,
} from "class-validator";
import {
  Position,
  collection,
  collectionRevision,
  model,
  analyse,
  remaining,
} from "./evidence";

export class Login {
  @IsIn(["curator", "examiner", "historian"]) name!: string;
  @IsString() @Length(8, 120) password!: string;
}

export class Command {
  @Matches(/^[A-Za-z0-9_-]{1,80}$/) key!: string;
  @IsInt() @Min(0) version!: number;
  @IsIn(["open", "authorise", "record", "revise", "submit", "publish"])
  action!: string;
  @IsOptional() @IsString() test?: string;
  @IsOptional() @IsIn(["yes", "no", "blank"]) answer?: string;
  @IsOptional() @IsString() reason?: string;
}

export class CheckDto {
  @IsString() @Length(3, 200) key!: string;
  @IsOptional() @IsInt() @Min(0) allowance?: number;
}

export type State = Position & {
  phase: string;
  version: number;
  pending: string;
  collectionRevision?: string;
  modelVersion?: string;
};

export function opening(): State {
  return {
    phase: "Sealed",
    version: 0,
    pending: "",
    budget: collection.budget,
    readings: [],
    collectionRevision,
    modelVersion: model.version,
  };
}

export function validateActionPayload(c: Command): void {
  const hasTest = c.test !== undefined && c.test !== "";
  const hasAnswer = c.answer !== undefined && c.answer !== "";
  const hasReason = c.reason !== undefined && c.reason !== "";

  if (c.action === "open" || c.action === "submit" || c.action === "publish") {
    if (hasTest || hasAnswer || hasReason) {
      throw new BadRequestException(
        `Action "${c.action}" does not accept test, answer, or reason fields`,
      );
    }
    return;
  }
  if (c.action === "authorise") {
    if (!hasTest || hasAnswer || hasReason) {
      throw new BadRequestException(
        'Action "authorise" requires only the test field',
      );
    }
    return;
  }
  if (c.action === "record") {
    if (!hasTest || !hasAnswer || hasReason) {
      throw new BadRequestException(
        'Action "record" requires test and answer, and does not accept reason',
      );
    }
    return;
  }
  if (c.action === "revise") {
    if (!hasTest || !hasAnswer || !c.reason?.trim()) {
      throw new BadRequestException(
        'Action "revise" requires test, answer, and a non-empty reason',
      );
    }
  }
}

export function canonicalCommand(c: Command) {
  return {
    action: c.action,
    version: c.version,
    test: c.test ?? null,
    answer: c.answer ?? null,
    reason: c.reason !== undefined ? c.reason.trim() : null,
  };
}

export function decide(before: State, c: Command, actor: string): State {
  validateActionPayload(c);
  const role =
    c.action === "record" || c.action === "revise"
      ? "examiner"
      : c.action === "publish"
        ? "historian"
        : "curator";
  if (actor !== role) throw new ForbiddenException();
  if (c.version !== before.version)
    throw new ConflictException("Version conflict");

  const s = structuredClone(before);
  if (s.phase === "Sealed" && c.action === "open") {
    s.phase = "Study";
  } else if (s.phase === "Study" && c.action === "authorise") {
    if (analyse(s.readings).verdict === "Conflict") {
      throw new ConflictException(
        "New authorisations are suspended while the folio is in Conflict",
      );
    }
    const t = remaining(s).find((x) => x.id === c.test);
    if (!t) throw new BadRequestException("Inspection unavailable");
    s.pending = t.id;
    s.budget -= t.cost;
    s.phase = "Pending";
  } else if (s.phase === "Pending" && c.action === "record") {
    if (!c.answer || c.test !== s.pending)
      throw new BadRequestException("Check pending inspection");
    if (
      c.answer === "blank" &&
      s.readings.some((r) => r.answer === "blank")
    ) {
      throw new BadRequestException(
        "At most one blank reading may occur per folio",
      );
    }
    s.readings.push({ test: s.pending, answer: c.answer, revision: 1 });
    s.pending = "";
    s.phase = "Study";
  } else if (s.phase === "Study" && c.action === "revise") {
    const r = s.readings.find((x) => x.test === c.test);
    if (!r || !c.answer || !c.reason?.trim())
      throw new BadRequestException("Reading and reason required");
    if (r.answer === "blank")
      throw new BadRequestException(
        "A blank reading cannot be turned into evidence by transcription",
      );
    if (c.answer === "blank")
      throw new BadRequestException("Revision must be yes or no");
    if (c.answer === r.answer)
      throw new BadRequestException(
        "Transcript correction must change to the opposite answer",
      );
    r.answer = c.answer;
    r.revision++;
    r.reason = c.reason.trim();
  } else if (c.action === "submit" && s.phase === "Study") {
    s.phase = "Review";
  } else if (c.action === "publish" && s.phase === "Review") {
    s.phase = "Published";
  } else {
    throw new ConflictException("Action unavailable");
  }
  s.version++;
  s.collectionRevision = collectionRevision;
  s.modelVersion = model.version;
  return s;
}

export function view(s: State, folioId?: string) {
  const finding = analyse(s.readings, { folioId, version: s.version });
  const consumedIds = new Set(s.readings.map((r) => r.test));
  if (s.pending) consumedIds.add(s.pending);
  const consumedPatches = Array.from(
    new Set(
      collection.tests
        .filter((t) => consumedIds.has(t.id))
        .flatMap((t) => t.patches),
    ),
  ).sort();
  const allPatches = Array.from(
    new Set(collection.tests.flatMap((t) => t.patches)),
  ).sort();
  const remainingPatches = allPatches.filter(
    (p) => !consumedPatches.includes(p),
  );
  const available =
    finding.verdict === "Conflict" || s.phase !== "Study"
      ? []
      : remaining(s).map((t) => t.id);

  return {
    ...s,
    folioId,
    collectionRevision: s.collectionRevision || collectionRevision,
    modelVersion: s.modelVersion || model.version,
    blankRemaining: !s.readings.some((r) => r.answer === "blank"),
    consumedPatches,
    remainingPatches,
    available,
    finding,
  };
}
