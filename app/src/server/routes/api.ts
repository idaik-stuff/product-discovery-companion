import type { IntentMdEngine } from "../engine/intent-md.ts";
import type { C4Engine } from "../engine/c4-engine.ts";
import type { GoBackPhase, Met, ProductProgress } from "../../shared/types.ts";
import type { LaterChoice } from "../../shared/regenerate.ts";
import { type BoardOp, type Factor, type FactorLevel, FACTORS } from "../../shared/board.ts";
import type { FastifyInstance } from "fastify";
import { STORY_PARTS, type StoryPart } from "../../shared/steps.ts";
import { type Importance, type EvidenceLevel, LEVERS, type Lever,
  type AssumptionCategory,
  type Block,
  CARD_TAGS,
  CATEGORIES,
  CRITERIA,
  type CardTag,
  type Criterion,
  type IdeaType,
  type MergePlacement,
  type OptionMeta,
  type RatingValue,
  type SettingsUpdate,
  type SimulatedMode,
  type Verdict,
  type LearningDecision,
} from "../../shared/types.ts";
import type { MergeEngine } from "../engine/merge-engine.ts";
import type { AssumptionsEngine } from "../engine/assumptions-engine.ts";
import type { IdeationEngine } from "../engine/ideation-engine.ts";
import type { MappingEngine } from "../engine/mapping-engine.ts";
import { buildOst } from "../engine/ost-view.ts";
import { productNotes } from "../engine/stakeholder-notes.ts";
import type { TestCardInput, TestingEngine } from "../engine/testing-engine.ts";
import type { IntentEngine } from "../engine/intent-engine.ts";
import type { IntentSectionKey } from "../../shared/intent.ts";
import type { PrioritizationEngine } from "../engine/prioritization-engine.ts";
import { EngineError, type SessionEngine } from "../engine/session-engine.ts";
import { GoBackEngine } from "../engine/go-back.ts";
import { UndoMergeEngine } from "../engine/undo-merge.ts";
import { SettingsError, type SettingsService } from "../settings.ts";
import type { Store } from "../storage/store.ts";
import { GRAMMAR_KEYS, SPELLING_KEYS } from "../storage/spelling-store.ts";
import type { SpellingService } from "../engine/spelling-service.ts";
import type { GrammarKey, SpellingKey } from "../../shared/types.ts";

interface Deps {
  store: Store;
  engine: SessionEngine;
  settings: SettingsService;
  merge: MergeEngine;
  priorities: PrioritizationEngine;
  ideation: IdeationEngine;
  assumptions: AssumptionsEngine;
  mapping: MappingEngine;
  testing: TestingEngine;
  intent: IntentEngine;
  spelling: SpellingService;
  c4: C4Engine;
  intentMd: IntentMdEngine;
}

type IdParams = { Params: { id: string } };

const text = (maxLength: number) => ({ type: "string", maxLength }) as const;

export async function registerRoutes(app: FastifyInstance, { store, engine, settings, merge, priorities, ideation, assumptions, mapping, testing, intent, spelling, c4, intentMd }: Deps): Promise<void> {
  // CHG-046: C5, the intent.md.
  app.get<IdParams>("/api/products/:id/intent-md", async (req) => intentMd.page(req.params.id));
  app.post<IdParams>("/api/products/:id/intent-md/prepare", async (req) => intentMd.prepare(req.params.id));
  app.post<IdParams>("/api/products/:id/intent-md/draft-again", async (req) => intentMd.draftAgain(req.params.id));
  app.put<{ Params: { id: string; docId: string }; Body: { text: string } }>(
    "/api/products/:id/intent-md/:docId",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: { type: "string", maxLength: 100000 } } } } },
    async (req) => intentMd.save(req.params.id, req.params.docId, req.body.text),
  );
  // CHG-043: C4, the assumptions and experiments for the three options.
  type C4Params = { Params: { id: string; aid: string } };
  type C4TestParams = { Params: { id: string; tid: string } };
  app.get<IdParams>("/api/products/:id/c4", async (req) => c4.board(req.params.id));
  app.post<IdParams>("/api/products/:id/c4/prepare", async (req) => c4.prepare(req.params.id));
  app.post<IdParams>("/api/products/:id/c4/pick", async (req) => c4.pickAgain(req.params.id));
  app.post<IdParams & { Body: { solutionId: string; category: AssumptionCategory; text: string } }>(
    "/api/products/:id/c4/assumptions",
    { schema: { body: { type: "object", required: ["solutionId", "category", "text"], additionalProperties: false, properties: { solutionId: text(100), category: { type: "string", enum: [...CATEGORIES] }, text: text(1000) } } } },
    async (req) => c4.addAssumption(req.params.id, req.body.solutionId, req.body.category, req.body.text),
  );
  app.put<C4Params & { Body: { importance: Importance | null; evidence: EvidenceLevel | null } }>(
    "/api/products/:id/c4/assumptions/:aid/place",
    { schema: { body: { type: "object", required: ["importance", "evidence"], additionalProperties: false, properties: { importance: { type: ["string", "null"], enum: ["high", "low", null] }, evidence: { type: ["string", "null"], enum: ["little", "some", null] } } } } },
    async (req) => c4.place(req.params.id, req.params.aid, req.body.importance, req.body.evidence),
  );
  app.put<C4Params & { Body: { ticked: boolean } }>(
    "/api/products/:id/c4/assumptions/:aid/tick",
    { schema: { body: { type: "object", required: ["ticked"], additionalProperties: false, properties: { ticked: { type: "boolean" } } } } },
    async (req) => c4.tick(req.params.id, req.params.aid, req.body.ticked),
  );
  app.put<C4TestParams & { Body: { plan: string; criterion: { text: string; n: number; m: number } } }>(
    "/api/products/:id/c4/tests/:tid",
    {
      schema: {
        body: {
          type: "object",
          required: ["plan", "criterion"],
          additionalProperties: false,
          properties: { plan: text(2000), criterion: { type: "object", required: ["text", "n", "m"], additionalProperties: false, properties: { text: text(500), n: { type: "integer" }, m: { type: "integer" } } } },
        },
      },
    },
    async (req) => c4.setExperiment(req.params.id, req.params.tid, req.body.plan, req.body.criterion),
  );
  app.put<C4TestParams & { Body: { outcome: string | null; met: Met | null } }>(
    "/api/products/:id/c4/tests/:tid/outcome",
    { schema: { body: { type: "object", required: ["outcome", "met"], additionalProperties: false, properties: { outcome: { type: ["string", "null"], maxLength: 1000 }, met: { type: ["string", "null"], enum: ["yes", "no", "unclear", null] } } } } },
    async (req) => c4.setOutcome(req.params.id, req.params.tid, req.body.outcome, req.body.met),
  );
  // CHG-053: the table's suggestions: the Guide per solution, adding one, and "What could make it fail?".
  app.post<IdParams & { Body: { solutionId?: string } | null }>("/api/products/:id/c4/suggest", async (req) => c4.suggestAll(req.params.id, req.body?.solutionId ?? null));
  app.post<IdParams & { Body: { solutionId: string; category: AssumptionCategory } }>(
    "/api/products/:id/c4/suggestions",
    { schema: { body: { type: "object", required: ["solutionId", "category"], additionalProperties: false, properties: { solutionId: text(100), category: { type: "string", enum: [...CATEGORIES] } } } } },
    async (req) => c4.addSuggestion(req.params.id, req.body.solutionId, req.body.category),
  );
  app.post<IdParams & { Body: { solutionId: string; text: string; category: AssumptionCategory } }>(
    "/api/products/:id/c4/premortem",
    { schema: { body: { type: "object", required: ["solutionId", "text", "category"], additionalProperties: false, properties: { solutionId: text(100), text: text(500), category: { type: "string", enum: [...CATEGORIES] } } } } },
    async (req) => c4.preMortem(req.params.id, req.body.solutionId, req.body.text, req.body.category),
  );
  app.post<IdParams & { Body: { solutionId: string; reason: string } }>(
    "/api/products/:id/c4/go-forward",
    { schema: { body: { type: "object", required: ["solutionId", "reason"], additionalProperties: false, properties: { solutionId: text(100), reason: text(1000) } } } },
    async (req) => c4.goForward(req.params.id, req.body.solutionId, req.body.reason),
  );

  // CHG-022: spelling fixes of team-written texts (besides session cards), and their undo.
  app.get("/api/spelling/fixes", async () => spelling.list());
  app.post<{ Body: { key: SpellingKey; id: string } }>(
    "/api/spelling/undo",
    {
      schema: {
        body: {
          type: "object",
          required: ["key", "id"],
          additionalProperties: false,
          properties: { key: { type: "string", enum: SPELLING_KEYS }, id: { type: "string", minLength: 1, maxLength: 200 } },
        },
      },
    },
    async (req) => spelling.undo(req.body.key, req.body.id),
  );

  // CHG-027: grammar suggestions for what the team typed: Use it, Keep mine, and Undo.
  app.get("/api/grammar", async () => spelling.grammar());
  const grammarBody = {
    body: {
      type: "object",
      required: ["key", "id"],
      additionalProperties: false,
      properties: { key: { type: "string", enum: GRAMMAR_KEYS }, id: { type: "string", minLength: 1, maxLength: 200 } },
    },
  } as const;
  app.post<{ Body: { key: GrammarKey; id: string } }>("/api/grammar/use", { schema: grammarBody }, async (req) => spelling.useGrammar(req.body.key, req.body.id));
  app.post<{ Body: { key: GrammarKey; id: string } }>("/api/grammar/keep", { schema: grammarBody }, async (req) => spelling.keepGrammar(req.body.key, req.body.id));
  app.post<{ Body: { key: GrammarKey; id: string } }>("/api/grammar/undo", { schema: grammarBody }, async (req) => spelling.undoGrammar(req.body.key, req.body.id));

  app.setErrorHandler((err: Error & { validation?: unknown }, _req, reply) => {
    if (err instanceof EngineError) return reply.code(err.status).send({ error: err.message });
    if (err instanceof SettingsError) return reply.code(400).send({ error: err.message });
    if (err.validation) return reply.code(400).send({ error: err.message });
    app.log.error({ err: { message: err.message, name: err.name } }, "unexpected error");
    return reply.code(500).send({ error: "Unexpected error" });
  });

  // Products

  app.get("/api/products", async () => store.listProducts());

  app.post<{ Body: { name: string } }>(
    "/api/products",
    { schema: { body: { type: "object", required: ["name"], additionalProperties: false, properties: { name: text(200) } } } },
    async (req, reply) => {
      const name = req.body.name.trim();
      if (!name) throw new EngineError(400, "The product name is required");
      return reply.code(201).send(store.createProduct(name));
    },
  );

  app.get<IdParams>("/api/products/:id", async (req) => {
    const product = store.getProduct(req.params.id);
    if (!product) throw new EngineError(404, "Product not found");
    return { product, sessions: store.listSessions(product.id) };
  });

  app.delete<IdParams>("/api/products/:id", async (req) => ({ deleted: engine.deleteProduct(req.params.id) }));

  // Sessions

  app.delete<IdParams>("/api/sessions/:id", async (req, reply) => {
    engine.deleteSession(req.params.id);
    return reply.code(204).send();
  });

  app.post<IdParams & { Body: { person: string; trigger: string; entryBlock: Block; userTypeNodeId?: string | null } }>(
    "/api/products/:id/sessions",
    {
      schema: {
        body: {
          type: "object",
          required: ["person", "trigger", "entryBlock"],
          additionalProperties: false,
          properties: {
            person: text(200),
            trigger: text(2000),
            entryBlock: { type: "string", enum: ["A", "B"] },
            userTypeNodeId: { type: ["string", "null"], maxLength: 100 },
          },
        },
      },
    },
    async (req, reply) => {
      // CHG-008b: an optional user type, checked against this product's tree before the session exists.
      const { userTypeNodeId } = req.body;
      if (userTypeNodeId) {
        const node = store.tree.getNode(req.params.id, userTypeNodeId);
        if (!node || node.kind !== "user_type") throw new EngineError(400, "Choose a user type of this product's tree");
      }
      const view = engine.createSession(req.params.id, req.body.person, req.body.trigger, req.body.entryBlock);
      if (userTypeNodeId) view.session = merge.setUserType(view.session.id, userTypeNodeId);
      return reply.code(201).send(view);
    },
  );

  app.get<IdParams>("/api/sessions/:id", async (req) => engine.view(req.params.id));

  // CHG-025: from the end of Block B, another user of the same type, or a new round for another user type.
  const nextSessionBody = {
    body: { type: "object", required: ["person", "trigger"], additionalProperties: false, properties: { person: text(200), trigger: text(2000) } },
  } as const;
  app.post<IdParams & { Body: { person: string; trigger: string } }>("/api/sessions/:id/next-interview", { schema: nextSessionBody }, async (req, reply) =>
    reply.code(201).send(engine.nextInterview(req.params.id, req.body.person, req.body.trigger)),
  );
  app.post<IdParams & { Body: { person: string; trigger: string } }>("/api/sessions/:id/new-round", { schema: nextSessionBody }, async (req, reply) =>
    reply.code(201).send(engine.startRound(req.params.id, req.body.person, req.body.trigger)),
  );

  // CHG-026: the stakeholder's note of a round (a note, never evidence).
  app.put<IdParams & { Body: { text: string } }>(
    "/api/sessions/:id/note",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: text(4000) } } } },
    async (req) => engine.saveNote(req.params.id, req.body.text),
  );
  // CHG-034: who the PM talks to in Block B of a session that started in Block A.
  app.put<IdParams & { Body: { person: string } }>(
    "/api/sessions/:id/user-person",
    { schema: { body: { type: "object", required: ["person"], additionalProperties: false, properties: { person: text(200) } } } },
    async (req) => engine.setUserPerson(req.params.id, req.body.person),
  );
  app.get<IdParams>("/api/products/:id/stakeholder-notes", async (req, reply) => {
    if (!store.getProduct(req.params.id)) return reply.code(404).send({ error: "Product not found" });
    return productNotes(store, req.params.id);
  });

  /** Generates the current step's suggestions if missing, or retries after an error. */
  app.post<IdParams>("/api/sessions/:id/suggestions", async (req) => engine.ensureSuggestions(req.params.id));

  // CHG-020: writes (or rewrites) the Rationale thesis from the confirmed parts.
  app.post<IdParams>("/api/sessions/:id/thesis", async (req) => engine.writeThesis(req.params.id));

  // CHG-019: Change my pick: removes the card made from an answered option of the current step.
  app.post<IdParams & { Body: { index: number } }>(
    "/api/sessions/:id/unpick",
    {
      schema: {
        body: { type: "object", required: ["index"], additionalProperties: false, properties: { index: { type: "integer", minimum: 0, maximum: 9 } } },
      },
    },
    async (req) => engine.unpick(req.params.id, req.body.index),
  );

  app.post<IdParams & { Body: { index: number } }>(
    "/api/sessions/:id/ticks",
    {
      schema: {
        body: { type: "object", required: ["index"], additionalProperties: false, properties: { index: { type: "integer", minimum: 0, maximum: 9 } } },
      },
    },
    async (req) => engine.toggleTick(req.params.id, req.body.index),
  );

  app.post<IdParams & { Body: { answer: string; ownQuestion?: string } }>(
    "/api/sessions/:id/answers",
    {
      schema: {
        body: {
          type: "object",
          required: ["answer"],
          additionalProperties: false,
          properties: { answer: text(10_000), ownQuestion: text(1000) },
        },
      },
    },
    async (req) => engine.addAnswer(req.params.id, req.body.answer, req.body.ownQuestion),
  );

  // An empty answer passes the schema; the engine refuses it (CHG-032).
  app.patch<{ Params: { id: string; cardId: string }; Body: { asked: string; answer: string; tag?: CardTag | null; meta?: OptionMeta | null } }>(
    "/api/sessions/:id/cards/:cardId",
    {
      schema: {
        body: {
          type: "object",
          required: ["asked", "answer"],
          additionalProperties: false,
          properties: {
            asked: text(1000),
            answer: text(10_000),
            tag: { type: ["string", "null"], enum: [...CARD_TAGS, null] },
            // CHG-029: a rating, a stage, frequency and severity, or the top pain; checked in the engine.
            meta: { type: ["object", "null"] },
          },
        },
      },
    },
    async (req) => engine.editCard(req.params.id, req.params.cardId, req.body.asked, req.body.answer, req.body.tag, req.body.meta),
  );

  // CHG-039: the story interview: the PM marks a part covered or not; Retry judges the story again.
  app.put<IdParams & { Body: { part: StoryPart; covered: boolean } }>(
    "/api/sessions/:id/story-check/parts",
    {
      schema: {
        body: { type: "object", required: ["part", "covered"], additionalProperties: false, properties: { part: { type: "string", enum: [...STORY_PARTS] }, covered: { type: "boolean" } } },
      },
    },
    async (req) => engine.setStoryPart(req.params.id, req.body.part, req.body.covered),
  );
  app.post<IdParams>("/api/sessions/:id/story-check", async (req) => engine.judgeStory(req.params.id));

  // CHG-040a: the trio's interview board: one change at a time, then Finish.
  app.post<IdParams & { Body: BoardOp }>(
    "/api/sessions/:id/board",
    { schema: { body: { type: "object", required: ["op"], properties: { op: { type: "string" } } } } },
    async (req) => engine.applyBoard(req.params.id, req.body),
  );
  app.post<IdParams>("/api/sessions/:id/board/finish", async (req) => engine.finishBoard(req.params.id));

  // CHG-035: the bin on a card of the current step.
  app.delete<{ Params: { id: string; cardId: string } }>("/api/sessions/:id/cards/:cardId", async (req) => engine.removeCard(req.params.id, req.params.cardId));

  app.post<{ Params: { id: string; cardId: string } }>("/api/sessions/:id/cards/:cardId/undo-spelling", async (req) =>
    engine.undoSpelling(req.params.id, req.params.cardId),
  );

  app.post<{ Params: { id: string; cardId: string } }>("/api/sessions/:id/cards/:cardId/still-fine", async (req) =>
    engine.clearFlag(req.params.id, req.params.cardId),
  );

  /** CHG-006b: writes the story line again (Retry), and writes or rewrites the Block A summary. */
  app.post<IdParams>("/api/sessions/:id/story", async (req) => engine.refreshStory(req.params.id));
  app.post<IdParams>("/api/sessions/:id/summary", async (req) => engine.refreshSummary(req.params.id));

  // CHG-008a: close a session, its merge review, and the product tree.

  app.post<IdParams>("/api/sessions/:id/close", async (req) => ({ session: merge.close(req.params.id) }));
  app.post<IdParams>("/api/sessions/:id/reopen", async (req) => ({ session: merge.reopen(req.params.id) }));
  app.post<IdParams>("/api/sessions/:id/merge", async (req) => merge.startReview(req.params.id));
  app.get<IdParams>("/api/sessions/:id/merge", async (req) => merge.review(req.params.id));

  const placement = {
    type: "object",
    required: ["proposal"],
    additionalProperties: false,
    properties: {
      proposal: { type: "string", enum: ["same", "new", "child", "conflict"] },
      targetNodeId: { type: ["string", "null"], maxLength: 100 },
      parentNodeId: { type: ["string", "null"], maxLength: 100 },
      parentCardId: { type: ["string", "null"], maxLength: 100 },
    },
  } as const;

  app.patch<{ Params: { id: string; cardId: string }; Body: { decision: "accepted" | "moved" | "rejected"; moved?: Pick<MergePlacement, "proposal"> & Partial<MergePlacement> } }>(
    "/api/sessions/:id/merge/items/:cardId",
    {
      schema: {
        body: {
          type: "object",
          required: ["decision"],
          additionalProperties: false,
          properties: { decision: { type: "string", enum: ["accepted", "moved", "rejected"] }, moved: placement },
        },
      },
    },
    async (req) =>
      merge.decide(
        req.params.id,
        req.params.cardId,
        req.body.decision,
        req.body.moved && { targetNodeId: null, parentNodeId: null, parentCardId: null, ...req.body.moved },
      ),
  );
  app.post<IdParams>("/api/sessions/:id/merge/finish", async (req) => merge.finish(req.params.id));

  // CHG-040b: the merge board: the opportunity the segment keeps, the model's pick, and Finish.
  // CHG-041: round 1 (the moment), round 2 (the target inside it and its four factors).
  app.put<IdParams & { Body: { key: string } }>(
    "/api/sessions/:id/merge/moment",
    { schema: { body: { type: "object", required: ["key"], additionalProperties: false, properties: { key: { type: "string" } } } } },
    async (req) => merge.setMoment(req.params.id, req.body.key),
  );
  app.put<IdParams & { Body: { key: string; reason?: string } }>(
    "/api/sessions/:id/merge/target",
    { schema: { body: { type: "object", required: ["key"], additionalProperties: false, properties: { key: { type: "string" }, reason: { type: "string" } } } } },
    async (req) => merge.setTarget(req.params.id, req.body.key, req.body.reason),
  );
  app.put<IdParams & { Body: { key: string; factor: Factor; level: FactorLevel | null } }>(
    "/api/sessions/:id/merge/factor",
    { schema: { body: { type: "object", required: ["key", "factor", "level"], additionalProperties: false, properties: { key: { type: "string" }, factor: { type: "string", enum: [...FACTORS] }, level: { type: ["string", "null"], enum: ["high", "medium", "low", null] } } } } },
    async (req) => merge.setFactor(req.params.id, req.body.key, req.body.factor, req.body.level),
  );
  app.post<IdParams>("/api/sessions/:id/merge/pick", async (req) => merge.retryPick(req.params.id));
  app.post<IdParams>("/api/sessions/:id/merge/board-finish", async (req) => {
    const { tree, nodeId, reason, ratings } = merge.finishBoard(req.params.id);
    priorities.choose(tree.productId, nodeId, reason);
    for (const [factor, level] of Object.entries(ratings)) priorities.setRating(nodeId, factor as Factor, level ?? null);
    return { productId: tree.productId, nodeId };
  });
  app.get<IdParams>("/api/products/:id/tree", async (req) => merge.tree(req.params.id));
  // CHG-013a: the OST branches below the tree's targets (read-only, built in code).
  app.get<IdParams>("/api/products/:id/ost", async (req) => buildOst(store, req.params.id));

  // CHG-008b: the user type a session was held with, and contradictions.
  app.patch<IdParams & { Body: { userTypeNodeId: string | null } }>(
    "/api/sessions/:id",
    {
      schema: {
        body: { type: "object", required: ["userTypeNodeId"], additionalProperties: false, properties: { userTypeNodeId: { type: ["string", "null"], maxLength: 100 } } },
      },
    },
    async (req) => ({ session: merge.setUserType(req.params.id, req.body.userTypeNodeId) }),
  );
  app.post<IdParams>("/api/conflicts/:id/resolve", async (req) => merge.resolveConflict(req.params.id, true));
  app.post<IdParams>("/api/conflicts/:id/reopen", async (req) => merge.resolveConflict(req.params.id, false));

  // CHG-009: opportunity prioritization and the decision log.

  app.get<IdParams & { Querystring: { parent?: string } }>("/api/products/:id/prioritization", async (req) => {
    const parent = req.query.parent && req.query.parent !== "none" ? req.query.parent : null;
    return priorities.level(req.params.id, parent);
  });
  app.put<{ Params: { id: string; criterion: Criterion }; Body: { value: RatingValue | null } }>(
    "/api/nodes/:id/ratings/:criterion",
    {
      schema: {
        params: { type: "object", properties: { id: text(100), criterion: { type: "string", enum: [...CRITERIA] } }, required: ["id", "criterion"] },
        body: { type: "object", required: ["value"], additionalProperties: false, properties: { value: { type: ["string", "null"], enum: ["high", "medium", "low", null] } } },
      },
    },
    async (req) => {
      priorities.setRating(req.params.id, req.params.criterion, req.body.value);
      return { nodeId: req.params.id, criterion: req.params.criterion, value: req.body.value };
    },
  );
  app.post<IdParams & { Body: { nodeId: string; reason: string } }>(
    "/api/products/:id/decisions",
    {
      schema: {
        body: { type: "object", required: ["nodeId", "reason"], additionalProperties: false, properties: { nodeId: text(100), reason: text(1000) } },
      },
    },
    async (req) => priorities.choose(req.params.id, req.body.nodeId, req.body.reason),
  );
  app.get<IdParams>("/api/products/:id/decisions", async (req) => priorities.log(req.params.id));

  // CHG-010: solution ideation for the target opportunity.

  const ideaType = { type: ["string", "null"], enum: ["digital", "physical", "process", null] } as const;
  app.get<IdParams>("/api/products/:id/ideation", async (req) => ideation.board(req.params.id));
  app.post<IdParams & { Body: { text: string; type: IdeaType | null; author?: string | null; lever?: Lever | null; answers?: number | null } }>(
    "/api/products/:id/ideas",
    {
      schema: {
        body: {
          type: "object",
          required: ["text", "type"],
          additionalProperties: false,
          properties: { text: text(1000), type: ideaType, author: { type: ["string", "null"], maxLength: 200 }, lever: { type: ["string", "null"], enum: [...LEVERS, null] }, answers: { type: ["integer", "null"], minimum: 1 } },
        },
      },
    },
    async (req) => ideation.addIdea(req.params.id, req.body),
  );
  app.patch<IdParams & { Body: { text?: string; type?: IdeaType | null; author?: string | null; chosen?: boolean } }>(
    "/api/ideas/:id",
    {
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          properties: { text: text(1000), type: ideaType, author: { type: ["string", "null"], maxLength: 200 }, chosen: { type: "boolean" } },
        },
      },
    },
    async (req) => {
      const { chosen, ...fields } = req.body;
      if (Object.keys(fields).length > 0) ideation.updateIdea(req.params.id, fields);
      return chosen === undefined ? ideation.updateIdea(req.params.id, {}) : ideation.choose(req.params.id, chosen);
    },
  );
  app.delete<IdParams>("/api/ideas/:id", async (req) => ideation.deleteIdea(req.params.id));
  app.post<IdParams>("/api/products/:id/explore", async (req) => ideation.explore(req.params.id));
  // CHG-042a: the lever wall: what C3 still needs (once), the How-might-we line, the model's pick, an idea's column.
  app.post<IdParams>("/api/products/:id/ideation/prepare", async (req) => ideation.prepare(req.params.id));
  app.put<IdParams & { Body: { text: string } }>(
    "/api/products/:id/ideation/hmw",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: text(400) } } } },
    async (req) => ideation.setHmw(req.params.id, req.body.text),
  );
  app.post<IdParams>("/api/products/:id/ideation/hmw", async (req) => ideation.rewriteHmw(req.params.id));
  app.post<IdParams>("/api/products/:id/ideation/pick", async (req) => ideation.pickAgain(req.params.id));
  app.post<IdParams>("/api/products/:id/ideation/critique", async (req) => ideation.recritique(req.params.id));
  app.put<IdParams & { Body: { lever?: Lever | null; answers?: number | null } }>(
    "/api/ideas/:id/place",
    { schema: { body: { type: "object", additionalProperties: false, properties: { lever: { type: ["string", "null"], enum: [...LEVERS, null] }, answers: { type: ["integer", "null"], minimum: 1 } } } } },
    async (req) => ideation.placeIdea(req.params.id, req.body),
  );
  app.get<IdParams>("/api/solutions/:id", async (req) => ideation.solution(req.params.id));
  app.post<IdParams>("/api/solutions/:id/draft", async (req) => ideation.draftAgain(req.params.id));
  app.put<IdParams & { Body: { text: string } }>(
    "/api/solutions/:id/how",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: text(2000) } } } },
    async (req) => ideation.editHow(req.params.id, req.body.text),
  );
  app.post<IdParams & { Body: { text: string } }>(
    "/api/solutions/:id/steps",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: text(500) } } } },
    async (req) => ideation.addStep(req.params.id, req.body.text),
  );
  app.put<IdParams & { Body: { ids: string[] } }>(
    "/api/solutions/:id/steps/order",
    { schema: { body: { type: "object", required: ["ids"], additionalProperties: false, properties: { ids: { type: "array", items: text(100), maxItems: 50 } } } } },
    async (req) => ideation.reorderSteps(req.params.id, req.body.ids),
  );
  app.put<IdParams & { Body: { text: string } }>(
    "/api/steps/:id",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: text(500) } } } },
    async (req) => ideation.editStep(req.params.id, req.body.text),
  );
  app.delete<IdParams>("/api/steps/:id", async (req) => ideation.deleteStep(req.params.id));

  // CHG-050: go back to C2 (the target) or C4 (what goes forward): the popup's list, then the change.
  const goBack = new GoBackEngine(store);
  type PhaseParams = { Params: { id: string; phase: GoBackPhase } };
  const phaseSchema = { schema: { params: { type: "object", properties: { id: { type: "string" }, phase: { type: "string", enum: ["target", "forward"] } } } } };
  app.get<PhaseParams>("/api/products/:id/go-back/:phase", phaseSchema, async (req) => goBack.preview(req.params.id, req.params.phase));
  app.post<PhaseParams>("/api/products/:id/go-back/:phase", phaseSchema, async (req) => goBack.goBack(req.params.id, req.params.phase));
  // CHG-050 part 3: go back to a step of a closed session (a merged one has its merge undone).
  const undoMerge = new UndoMergeEngine(store, engine, goBack);
  app.get<IdParams & { Querystring: { step?: string } }>("/api/sessions/:id/undo-merge", async (req) => undoMerge.preview(req.params.id, Number(req.query.step)));
  app.post<IdParams & { Body: { step: number } }>(
    "/api/sessions/:id/undo-merge",
    { schema: { body: { type: "object", required: ["step"], additionalProperties: false, properties: { step: { type: "integer" } } } } },
    async (req) => undoMerge.undo(req.params.id, req.body.step),
  );

  // CHG-030: Block C: the wall, the progress bar, the comparison ratings and the MVP.
  const level = { type: "string", enum: ["High", "Medium", "Low"] } as const;
  const itemKind = { type: "string", enum: ["feature", "exclusion", "risk"] } as const;
  app.get<IdParams>("/api/products/:id/wall", async (req) => ideation.wall(req.params.id));
  app.get<IdParams>("/api/products/:id/block-c", async (req) => ideation.blockC(req.params.id));
  // CHG-049: the product bar: the product, its sessions by state, and each phase's progress (stored data only).
  app.get<IdParams>("/api/products/:id/progress", async (req): Promise<ProductProgress> => {
    const product = store.getProduct(req.params.id);
    if (!product) throw new EngineError(404, "Product not found");
    const sessions = store.listSessions(product.id).filter((s) => s.source !== "test");
    const count = (state: string) => sessions.filter((s) => s.mergeState === state).length;
    return {
      ...ideation.blockC(product.id),
      productName: product.name,
      sessions: { open: count("open"), pending: count("pending"), merged: count("merged") },
      options: ideation.board(product.id).options.length > 0,
      intentMd: intentMd.drafted(product.id),
    };
  });
  app.put<{ Params: { id: string; field: "impact" | "effort" }; Body: { level: "High" | "Medium" | "Low"; why?: string } }>(
    "/api/solutions/:id/rating/:field",
    {
      schema: {
        params: { type: "object", properties: { id: { type: "string" }, field: { type: "string", enum: ["impact", "effort"] } } },
        body: { type: "object", required: ["level"], additionalProperties: false, properties: { level, why: { type: "string", maxLength: 500 } } },
      },
    },
    async (req) => ideation.rate(req.params.id, req.params.field, req.body.level, req.body.why ?? ""),
  );
  app.post<IdParams & { Body: { solutionId: string; reason: string } }>(
    "/api/products/:id/mvp",
    { schema: { body: { type: "object", required: ["solutionId", "reason"], additionalProperties: false, properties: { solutionId: text(100), reason: text(1000) } } } },
    async (req) => ideation.chooseMvp(req.params.id, req.body.solutionId, req.body.reason),
  );
  app.post<IdParams>("/api/mvps/:id/draft", async (req) => ideation.draftMvpAgain(req.params.id));
  app.put<IdParams & { Body: { segment: string } }>(
    "/api/mvps/:id/segment",
    { schema: { body: { type: "object", required: ["segment"], additionalProperties: false, properties: { segment: { type: "string", maxLength: 500 } } } } },
    async (req) => ideation.setMvpSegment(req.params.id, req.body.segment),
  );
  app.put<IdParams & { Body: { text: string } }>(
    "/api/mvps/:id/closing-line",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: { type: "string", maxLength: 1000 } } } } },
    async (req) => ideation.editClosingLine(req.params.id, req.body.text),
  );
  app.post<IdParams & { Body: { kind: "feature" | "exclusion" | "risk"; text: string; mitigation?: string | null } }>(
    "/api/mvps/:id/items",
    { schema: { body: { type: "object", required: ["kind", "text"], additionalProperties: false, properties: { kind: itemKind, text: text(500), mitigation: { type: ["string", "null"], maxLength: 500 } } } } },
    async (req) => ideation.addMvpItem(req.params.id, req.body),
  );
  app.put<IdParams & { Body: { text: string; mitigation?: string | null } }>(
    "/api/mvp-items/:id",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: text(500), mitigation: { type: ["string", "null"], maxLength: 500 } } } } },
    async (req) => ideation.editMvpItem(req.params.id, req.body.text, req.body.mitigation),
  );
  app.delete<IdParams>("/api/mvp-items/:id", async (req) => ideation.deleteMvpItem(req.params.id));
  app.post<IdParams & { Body: { category?: AssumptionCategory } }>(
    "/api/mvp-items/:id/assumption",
    { schema: { body: { type: ["object", "null"], additionalProperties: false, properties: { category: { type: "string", enum: [...CATEGORIES] } } } } },
    async (req) => ideation.riskToAssumption(req.params.id, req.body?.category),
  );

  // CHG-011: assumption ideation for the chosen solutions.

  const category = { type: "string", enum: [...CATEGORIES] } as const;
  type SolutionQuery = { Querystring: { solution?: string } };
  const sol = (q: { solution?: string }) => q.solution || null;
  app.get<IdParams & SolutionQuery>("/api/products/:id/assumptions", async (req) => assumptions.board(req.params.id, sol(req.query)));
  app.post<IdParams & { Body: { solutionId: string; text: string; category: AssumptionCategory; origin: "team" | "guide" | "devil"; exercise: "walk" | "premortem" | "check"; stepId?: string | null } }>(
    "/api/products/:id/assumptions",
    {
      schema: {
        body: {
          type: "object",
          required: ["solutionId", "text", "category", "origin", "exercise"],
          additionalProperties: false,
          properties: {
            solutionId: text(100),
            text: text(1000),
            category,
            origin: { type: "string", enum: ["team", "guide", "devil"] },
            exercise: { type: "string", enum: ["walk", "premortem", "check"] },
            stepId: { type: ["string", "null"], maxLength: 100 },
          },
        },
      },
    },
    async (req) => assumptions.add(req.params.id, req.body),
  );
  app.post<IdParams & { Body: { solutionId: string; nodeId: string } }>(
    "/api/products/:id/assumptions/strategy",
    { schema: { body: { type: "object", required: ["solutionId", "nodeId"], additionalProperties: false, properties: { solutionId: text(100), nodeId: text(100) } } } },
    async (req) => assumptions.addStrategy(req.params.id, req.body.solutionId, req.body.nodeId),
  );
  app.put<IdParams & SolutionQuery & { Body: { text: string; category: AssumptionCategory } }>(
    "/api/assumptions/:id",
    { schema: { body: { type: "object", required: ["text", "category"], additionalProperties: false, properties: { text: text(1000), category } } } },
    async (req) => assumptions.update(req.params.id, req.body.text, req.body.category, sol(req.query)),
  );
  // CHG-013b: an assumption with tests needs ?confirm=1 (409 otherwise, naming how many).
  app.delete<IdParams & { Querystring: { solution?: string; confirm?: string } }>("/api/assumptions/:id", async (req) =>
    assumptions.delete(req.params.id, sol(req.query), req.query.confirm === "1"),
  );
  app.put<{ Params: { id: string; solutionId: string }; Querystring: { solution?: string }; Body: { linked: boolean } }>(
    "/api/assumptions/:id/solutions/:solutionId",
    { schema: { body: { type: "object", required: ["linked"], additionalProperties: false, properties: { linked: { type: "boolean" } } } } },
    async (req) => assumptions.link(req.params.id, req.params.solutionId, req.body.linked, sol(req.query)),
  );
  app.post<IdParams & SolutionQuery & { Body: { into: string } }>(
    "/api/assumptions/:id/merge",
    { schema: { body: { type: "object", required: ["into"], additionalProperties: false, properties: { into: text(100) } } } },
    async (req) => assumptions.mergeInto(req.params.id, req.body.into, sol(req.query)),
  );
  app.post<{ Params: { id: string; solutionId: string } }>("/api/products/:id/solutions/:solutionId/suggest-assumptions", async (req) =>
    assumptions.suggest(req.params.id, req.params.solutionId),
  );
  app.post<{ Params: { id: string; solutionId: string } }>("/api/products/:id/solutions/:solutionId/pre-mortem", async (req) =>
    assumptions.preMortem(req.params.id, req.params.solutionId),
  );

  // CHG-012: the importance x evidence map.
  app.get<IdParams & SolutionQuery>("/api/products/:id/map", async (req) => mapping.map(req.params.id, sol(req.query)));
  app.put<IdParams & SolutionQuery & { Body: { importance: "high" | "low" | null; evidence: "little" | "some" | null } }>(
    "/api/assumptions/:id/position",
    {
      schema: {
        body: {
          type: "object",
          required: ["importance", "evidence"],
          additionalProperties: false,
          properties: { importance: { type: ["string", "null"], enum: ["high", "low", null] }, evidence: { type: ["string", "null"], enum: ["little", "some", null] } },
        },
      },
    },
    async (req) => mapping.place(req.params.id, req.body.importance, req.body.evidence, sol(req.query)),
  );
  app.put<IdParams & SolutionQuery & { Body: { testFirst: boolean } }>(
    "/api/assumptions/:id/test-first",
    { schema: { body: { type: "object", required: ["testFirst"], additionalProperties: false, properties: { testFirst: { type: "boolean" } } } } },
    async (req) => mapping.testFirst(req.params.id, req.body.testFirst, sol(req.query)),
  );
  app.post<IdParams & SolutionQuery>("/api/assumptions/:id/hint", async (req) => mapping.hint(req.params.id, sol(req.query)));

  // CHG-013b: test and learning cards, Guide ideas, and the solution that goes forward. The
  // engine checks the card fields itself so a missing or wrong one is named (AC-02).
  const nullableInt = { type: ["integer", "null"] } as const;
  const card = {
    type: "object",
    required: ["type", "plan", "participants", "criterion"],
    properties: {
      type: { type: "string" },
      plan: text(2000),
      participants: text(500),
      criterion: { type: "object", required: ["text"], properties: { text: text(1000), n: nullableInt, m: nullableInt } },
      changeCriterion: { type: "boolean" },
    },
  } as const;
  app.get<IdParams & SolutionQuery>("/api/products/:id/tests", async (req) => testing.page(req.params.id, sol(req.query)));
  app.post<IdParams & SolutionQuery & { Body: TestCardInput }>("/api/assumptions/:id/tests", { schema: { body: card } }, async (req) =>
    testing.addTest(req.params.id, req.body, sol(req.query)),
  );
  app.post<IdParams & SolutionQuery>("/api/assumptions/:id/test-ideas", async (req) => testing.suggest(req.params.id, sol(req.query)));
  app.post<{ Params: { id: string; index: string } } & SolutionQuery>("/api/assumptions/:id/test-ideas/:index/use", async (req) =>
    testing.useIdea(req.params.id, Number(req.params.index), sol(req.query)),
  );
  app.put<IdParams & SolutionQuery & { Body: TestCardInput & { changeCriterion?: boolean } }>("/api/tests/:id", { schema: { body: card } }, async (req) =>
    testing.updateTest(req.params.id, req.body, req.body.changeCriterion === true, sol(req.query)),
  );
  app.post<IdParams & SolutionQuery>("/api/tests/:id/start", async (req) => testing.start(req.params.id, sol(req.query)));
  app.post<IdParams & SolutionQuery & { Body: { n: number; m: number; learning: string; verdict: Verdict; decision?: LearningDecision | null; questionsReason?: string | null } }>(
    "/api/tests/:id/learn",
    {
      schema: {
        body: {
          type: "object",
          required: ["n", "m", "learning", "verdict"],
          additionalProperties: false,
          properties: {
            n: { type: "integer" },
            m: { type: "integer" },
            learning: text(4000),
            verdict: { type: "string", enum: ["supported", "refuted", "inconclusive"] },
            decision: { type: ["string", "null"] },
            questionsReason: { type: ["string", "null"], maxLength: 2000 },
          },
        },
      },
    },
    async (req) => testing.learn(req.params.id, req.body, sol(req.query)),
  );
  // CHG-015a: the learning card's decision, the opportunity question, the map move, and restoring a dropped solution.
  app.put<IdParams & SolutionQuery & { Body: { decision: LearningDecision } }>(
    "/api/tests/:id/decision",
    { schema: { body: { type: "object", required: ["decision"], additionalProperties: false, properties: { decision: { type: "string" } } } } },
    async (req) => testing.setDecision(req.params.id, req.body.decision, sol(req.query)),
  );
  app.put<IdParams & SolutionQuery & { Body: { reason: string | null } }>(
    "/api/tests/:id/questions",
    { schema: { body: { type: "object", required: ["reason"], additionalProperties: false, properties: { reason: { type: ["string", "null"], maxLength: 2000 } } } } },
    async (req) => testing.setQuestions(req.params.id, req.body.reason, sol(req.query)),
  );
  // CHG-015b: what one person said during a test, as a closed test session waiting for its merge review.
  app.post<IdParams & { Body: { person: string; statements: { statement: string; quote: string }[] } }>(
    "/api/tests/:id/to-tree",
    {
      schema: {
        body: {
          type: "object",
          required: ["person", "statements"],
          additionalProperties: false,
          properties: {
            person: text(200),
            statements: { type: "array", items: { type: "object", required: ["statement", "quote"], additionalProperties: false, properties: { statement: text(1000), quote: text(2000) } } },
          },
        },
      },
    },
    async (req) => testing.addToTree(req.params.id, req.body.person, req.body.statements),
  );
  app.post<IdParams & SolutionQuery>("/api/tests/:id/move-to-some-evidence", async (req) => testing.moveToSomeEvidence(req.params.id, sol(req.query)));
  app.post<{ Params: { id: string; solutionId: string } }>("/api/products/:id/solutions/:solutionId/restore", async (req) => testing.restore(req.params.id, req.params.solutionId));
  app.put<IdParams & SolutionQuery & { Body: { verdict: Verdict } }>(
    "/api/tests/:id/verdict",
    { schema: { body: { type: "object", required: ["verdict"], additionalProperties: false, properties: { verdict: { type: "string", enum: ["supported", "refuted", "inconclusive"] } } } } },
    async (req) => testing.setVerdict(req.params.id, req.body.verdict, sol(req.query)),
  );
  app.post<IdParams & { Body: { solutionId: string | null; reason: string } }>(
    "/api/products/:id/solution-decisions",
    { schema: { body: { type: "object", required: ["solutionId", "reason"], additionalProperties: false, properties: { solutionId: { type: ["string", "null"] }, reason: text(2000) } } } },
    async (req) => testing.choose(req.params.id, req.body.solutionId, req.body.reason),
  );

  // CHG-014: the intent document. GET never calls a model; Ready to build drafts once.
  app.get<IdParams & { Querystring: { document?: string } }>("/api/products/:id/intent", async (req) => intent.page(req.params.id, req.query.document || null));
  app.post<IdParams>("/api/products/:id/intent", async (req) => intent.ready(req.params.id));
  app.post<IdParams>("/api/intent/:id/retry", async (req) => intent.retry(req.params.id));
  app.post<IdParams>("/api/intent/:id/from-facts", async (req) => intent.fromFacts(req.params.id));
  app.post<IdParams>("/api/intent/:id/draft-again", async (req) => intent.draftAgain(req.params.id));
  app.put<{ Params: { id: string; key: IntentSectionKey }; Body: { text: string } }>(
    "/api/intent/:id/sections/:key",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: text(8000) } } } },
    async (req) => intent.edit(req.params.id, req.params.key, req.body.text),
  );
  app.get<IdParams>("/api/intent/:id/markdown", async (req) => intent.markdown(req.params.id));

  // CHG-048: `later` when the step changed while later steps have answers (regenerate or keep them).
  const laterOf = (body: unknown): LaterChoice | undefined => {
    const later = (body as { later?: unknown } | null | undefined)?.later;
    if (later === undefined) return undefined;
    if (later === "regenerate" || later === "keep") return later;
    throw new EngineError(400, "later must be regenerate or keep");
  };
  app.post<IdParams>("/api/sessions/:id/next", async (req) => engine.next(req.params.id, laterOf(req.body)));
  app.post<IdParams>("/api/sessions/:id/skip", async (req) => engine.skip(req.params.id, laterOf(req.body)));
  app.post<IdParams>("/api/sessions/:id/previous", async (req) => engine.previous(req.params.id));
  // CHG-050: go back to any earlier step of an open session.
  app.post<IdParams>("/api/sessions/:id/go-to", async (req) => {
    const step = (req.body as { step?: unknown } | null | undefined)?.step;
    if (typeof step !== "number") throw new EngineError(400, "step must be a number");
    return engine.goTo(req.params.id, step);
  });

  // Settings: the API key is write-only; responses carry only its masked form (R7).

  app.get("/api/settings", async () => settings.view());

  app.put<{ Body: SettingsUpdate }>(
    "/api/settings",
    {
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            provider: text(100),
            model: text(100),
            simulatedMode: { type: "string", enum: ["normal", "fail", "timeout"] satisfies SimulatedMode[] },
            apiKey: { type: ["string", "null"], maxLength: 500 },
          },
        },
      },
    },
    async (req) => settings.update(req.body),
  );
}
