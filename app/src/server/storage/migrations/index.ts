import type { Db } from "../db.ts";
import { fallbackShape } from "../../../shared/steps.ts";

/**
 * Numbered schema migrations. Each runs once, in order, inside a transaction;
 * PRAGMA user_version records the last applied number.
 * Never edit a released migration: add a new one.
 */
export interface Migration {
  version: number;
  sql: string;
  /** Data changes that need code, run after `sql` in the same transaction (CHG-018). */
  run?: (db: Db) => void;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE products (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id),
        person TEXT NOT NULL,
        trigger_text TEXT NOT NULL,
        entry_block TEXT NOT NULL CHECK (entry_block IN ('A', 'B')),
        current_step INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX sessions_by_product ON sessions(product_id);

      CREATE TABLE step_states (
        session_id TEXT NOT NULL REFERENCES sessions(id),
        step INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'current', 'done', 'skipped')),
        error_code TEXT,
        error_message TEXT,
        PRIMARY KEY (session_id, step)
      );

      CREATE TABLE suggestions (
        session_id TEXT NOT NULL REFERENCES sessions(id),
        step INTEGER NOT NULL,
        idx INTEGER NOT NULL,
        text TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('idle', 'ticked', 'asking', 'answered')),
        tick_order INTEGER,
        PRIMARY KEY (session_id, step, idx)
      );

      CREATE TABLE cards (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        session_id TEXT NOT NULL REFERENCES sessions(id),
        step INTEGER NOT NULL,
        asked TEXT NOT NULL,
        answer TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('suggestion', 'own')),
        created_at TEXT NOT NULL
      );
      CREATE INDEX cards_by_session ON cards(session_id);

      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
  {
    // CHG-003: card edits and review flags; "reached" separates steps the PM has opened
    // (suggestions fixed) from steps prepared ahead for Coming up (suggestions replaceable).
    version: 2,
    sql: `
      ALTER TABLE cards ADD COLUMN edited_at TEXT;
      ALTER TABLE cards ADD COLUMN flagged INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE step_states ADD COLUMN reached INTEGER NOT NULL DEFAULT 0;
      UPDATE step_states SET reached = 1
        WHERE status IN ('current', 'done')
           OR EXISTS (SELECT 1 FROM suggestions s WHERE s.session_id = step_states.session_id AND s.step = step_states.step);
    `,
  },
  {
    // CHG-004: spelling fixes. The typed text is kept so a fix can be shown and undone.
    version: 3,
    sql: `
      ALTER TABLE cards ADD COLUMN spelling TEXT CHECK (spelling IN ('pending', 'fixed', 'undone'));
      ALTER TABLE cards ADD COLUMN original_asked TEXT;
      ALTER TABLE cards ADD COLUMN original_answer TEXT;
    `,
  },
  {
    // CHG-005: three new block A steps (3 Rationale, 7 Suspected pains, 8 Solution in mind)
    // and a hypothesis suggestion per step. Old steps 0–2 keep their numbers, old 3–5 become
    // 4–6, old 6–8 become 9–11, and a finished session (old 9) becomes 12. Steps are moved
    // through a +100 offset so no (session, step) key collides on the way.
    version: 4,
    sql: `
      ALTER TABLE suggestions ADD COLUMN kind TEXT NOT NULL DEFAULT 'question' CHECK (kind IN ('question', 'hypothesis'));

      UPDATE step_states SET step = step + 100 + CASE WHEN step >= 6 THEN 3 ELSE 1 END WHERE step >= 3;
      UPDATE step_states SET step = step - 100 WHERE step >= 100;
      UPDATE suggestions SET step = step + 100 + CASE WHEN step >= 6 THEN 3 ELSE 1 END WHERE step >= 3;
      UPDATE suggestions SET step = step - 100 WHERE step >= 100;
      UPDATE cards SET step = step + CASE WHEN step >= 6 THEN 3 ELSE 1 END WHERE step >= 3;
      UPDATE sessions SET current_step = current_step + CASE WHEN current_step >= 6 THEN 3 ELSE 1 END WHERE current_step >= 3;

      INSERT INTO step_states (session_id, step, status, reached)
        SELECT s.id, n.step, CASE WHEN s.current_step > n.step THEN 'skipped' ELSE 'pending' END, 0
        FROM sessions s CROSS JOIN (SELECT 3 AS step UNION ALL SELECT 7 UNION ALL SELECT 8) n;
    `,
  },
  {
    // CHG-006a: Block A steps become a paragraph to say plus options. A proposal is stored
    // as a suggestion of the existing kind 'hypothesis' with its reason, so no CHECK changes.
    // A card records whether the PM asked a question or made a proposal; a proposal card
    // with no answer is the PM's assumption (derived, never stored). Block A steps not yet
    // reached lose their prepared suggestions, so they are generated in the new shape;
    // reached steps keep theirs.
    version: 5,
    sql: `
      ALTER TABLE suggestions ADD COLUMN why TEXT;
      ALTER TABLE step_states ADD COLUMN say TEXT;
      ALTER TABLE cards ADD COLUMN kind TEXT NOT NULL DEFAULT 'question' CHECK (kind IN ('question', 'proposal'));

      DELETE FROM suggestions WHERE step <= 8 AND EXISTS (
        SELECT 1 FROM step_states st
        WHERE st.session_id = suggestions.session_id AND st.step = suggestions.step AND st.reached = 0
      );
      UPDATE step_states SET error_code = NULL, error_message = NULL WHERE step <= 8 AND reached = 0;
    `,
  },
  {
    // CHG-006b: one story line per session (written from the Block A cards after each change)
    // and the Block A closing summary with its stale flag. Nothing existing is rewritten.
    version: 6,
    sql: `
      ALTER TABLE sessions ADD COLUMN story TEXT;
      ALTER TABLE sessions ADD COLUMN summary TEXT;
      ALTER TABLE sessions ADD COLUMN summary_stale INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    // CHG-007: Block B ends with step 12, Opportunities. Suggestions and cards carry a tag
    // (pain, need, desire, idea), the user's exact quote and its source cards. Every session
    // gets a step 12 row: skipped when it was already finished (old 12, now 13), else pending.
    version: 7,
    sql: `
      ALTER TABLE suggestions ADD COLUMN tag TEXT CHECK (tag IS NULL OR tag IN ('pain', 'need', 'desire', 'idea'));
      ALTER TABLE suggestions ADD COLUMN quote TEXT;
      ALTER TABLE suggestions ADD COLUMN source_card_ids TEXT;
      ALTER TABLE cards ADD COLUMN tag TEXT CHECK (tag IS NULL OR tag IN ('pain', 'need', 'desire', 'idea'));
      ALTER TABLE cards ADD COLUMN quote TEXT;
      ALTER TABLE cards ADD COLUMN source_card_ids TEXT;

      INSERT INTO step_states (session_id, step, status, reached)
        SELECT id, 12, CASE WHEN current_step >= 12 THEN 'skipped' ELSE 'pending' END, 0 FROM sessions;
      UPDATE sessions SET current_step = 13 WHERE current_step >= 12;
    `,
  },
  {
    // CHG-008a: one living tree per product, fed by a merge review after each session.
    // Evidence links a node to the card and session it came from; merge_items keep the review
    // resumable. Existing sessions start as open.
    version: 8,
    sql: `
      ALTER TABLE sessions ADD COLUMN closed_at TEXT;
      ALTER TABLE sessions ADD COLUMN merge_state TEXT NOT NULL DEFAULT 'open' CHECK (merge_state IN ('open', 'pending', 'merged'));

      CREATE TABLE tree_nodes (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id),
        parent_id TEXT,
        kind TEXT NOT NULL CHECK (kind IN ('context', 'mission', 'goal', 'rationale', 'outcome', 'user_type', 'suspected', 'idea', 'moment', 'alternative', 'opportunity')),
        text TEXT NOT NULL,
        tag TEXT CHECK (tag IS NULL OR tag IN ('pain', 'need', 'desire', 'idea')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'orphaned')),
        created_at TEXT NOT NULL
      );
      CREATE INDEX tree_nodes_by_product ON tree_nodes(product_id);

      CREATE TABLE evidence (
        id TEXT PRIMARY KEY,
        node_id TEXT NOT NULL REFERENCES tree_nodes(id),
        session_id TEXT NOT NULL,
        card_id TEXT NOT NULL,
        quote TEXT NOT NULL,
        person TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('stakeholder', 'user')),
        mark TEXT NOT NULL CHECK (mark IN ('answered', 'assumption')),
        created_at TEXT NOT NULL
      );
      CREATE INDEX evidence_by_node ON evidence(node_id);
      CREATE INDEX evidence_by_session ON evidence(session_id);

      CREATE TABLE merge_items (
        session_id TEXT NOT NULL,
        card_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        proposal TEXT NOT NULL CHECK (proposal IN ('same', 'new', 'child')),
        target_node_id TEXT,
        parent_node_id TEXT,
        parent_card_id TEXT,
        reason TEXT NOT NULL,
        decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'accepted', 'moved', 'rejected')),
        moved_proposal TEXT CHECK (moved_proposal IS NULL OR moved_proposal IN ('same', 'new', 'child')),
        moved_target_node_id TEXT,
        moved_parent_node_id TEXT,
        moved_parent_card_id TEXT,
        PRIMARY KEY (session_id, card_id)
      );
    `,
  },
  {
    // CHG-008b: suspected pains keep a mark once users confirm them; contradictions are kept as
    // pairs; sessions can name the user type they were held with. merge_items is rebuilt so its
    // proposals also accept 'conflict' (SQLite cannot alter a CHECK); rows are copied as they are.
    version: 9,
    sql: `
      ALTER TABLE tree_nodes ADD COLUMN was_suspected INTEGER NOT NULL DEFAULT 0;
      UPDATE tree_nodes SET was_suspected = 1 WHERE kind = 'suspected';

      CREATE TABLE conflicts (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id),
        node_id TEXT NOT NULL REFERENCES tree_nodes(id),
        other_node_id TEXT NOT NULL REFERENCES tree_nodes(id),
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        CHECK (node_id <> other_node_id)
      );
      CREATE INDEX conflicts_by_product ON conflicts(product_id);

      ALTER TABLE sessions ADD COLUMN user_type_node_id TEXT;

      CREATE TABLE merge_items_v9 (
        session_id TEXT NOT NULL,
        card_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        proposal TEXT NOT NULL CHECK (proposal IN ('same', 'new', 'child', 'conflict')),
        target_node_id TEXT,
        parent_node_id TEXT,
        parent_card_id TEXT,
        reason TEXT NOT NULL,
        decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'accepted', 'moved', 'rejected')),
        moved_proposal TEXT CHECK (moved_proposal IS NULL OR moved_proposal IN ('same', 'new', 'child', 'conflict')),
        moved_target_node_id TEXT,
        moved_parent_node_id TEXT,
        moved_parent_card_id TEXT,
        PRIMARY KEY (session_id, card_id)
      );
      INSERT INTO merge_items_v9 SELECT * FROM merge_items;
      DROP TABLE merge_items;
      ALTER TABLE merge_items_v9 RENAME TO merge_items;
    `,
  },
  {
    // CHG-009: the trio's ratings per opportunity and criterion (no score), and the decision log
    // with an evidence snapshot so a later change can prompt "review the decision?".
    version: 10,
    sql: `
      CREATE TABLE ratings (
        node_id TEXT NOT NULL REFERENCES tree_nodes(id),
        criterion TEXT NOT NULL CHECK (criterion IN ('size', 'market', 'company', 'customer')),
        value TEXT NOT NULL CHECK (value IN ('high', 'medium', 'low')),
        updated_at TEXT NOT NULL,
        PRIMARY KEY (node_id, criterion)
      );

      CREATE TABLE decisions (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id),
        kind TEXT NOT NULL CHECK (kind IN ('target_opportunity', 'solution', 'test_result')),
        node_id TEXT NOT NULL REFERENCES tree_nodes(id),
        reason TEXT NOT NULL,
        evidence_snapshot TEXT NOT NULL,
        created_at TEXT NOT NULL,
        superseded_by TEXT
      );
      CREATE INDEX decisions_by_product ON decisions(product_id);
    `,
  },
  {
    // CHG-010: an idea board per target opportunity, the solutions chosen from it, and their
    // story maps. Drafted fields keep a "suggested" flag until the PM edits them.
    version: 11,
    sql: `
      CREATE TABLE ideas (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id),
        opportunity_id TEXT NOT NULL REFERENCES tree_nodes(id),
        text TEXT NOT NULL,
        type TEXT CHECK (type IS NULL OR type IN ('digital', 'physical', 'process')),
        origin TEXT NOT NULL CHECK (origin IN ('team', 'user', 'stakeholder', 'explorer')),
        author TEXT,
        lens TEXT CHECK (lens IS NULL OR lens IN ('another-industry', 'remove-a-constraint', 'invert-the-problem', 'change-the-business-model')),
        source_node_id TEXT,
        chosen INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX ideas_by_opportunity ON ideas(opportunity_id);

      CREATE TABLE solutions (
        id TEXT PRIMARY KEY,
        idea_id TEXT NOT NULL UNIQUE REFERENCES ideas(id),
        how_it_solves TEXT NOT NULL DEFAULT '',
        how_suggested INTEGER NOT NULL DEFAULT 0,
        guardrail_warning TEXT,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE story_steps (
        id TEXT PRIMARY KEY,
        solution_id TEXT NOT NULL REFERENCES solutions(id),
        position INTEGER NOT NULL,
        text TEXT NOT NULL,
        suggested INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX story_steps_by_solution ON story_steps(solution_id);
    `,
  },
  {
    // CHG-011: assumptions per product, linked to the solutions they matter for (shared ones are
    // tested once). Merged duplicates point at the kept one. Positions on the map come in CHG-012.
    version: 12,
    sql: `
      CREATE TABLE assumptions (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id),
        text TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN ('desirability', 'usability', 'feasibility', 'viability', 'ethics')),
        origin TEXT NOT NULL CHECK (origin IN ('team', 'guide', 'devil', 'strategy')),
        exercise TEXT NOT NULL CHECK (exercise IN ('walk', 'premortem', 'check', 'strategy')),
        story_step_id TEXT,
        source_node_id TEXT,
        merged_into TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX assumptions_by_product ON assumptions(product_id);

      CREATE TABLE assumption_solutions (
        assumption_id TEXT NOT NULL REFERENCES assumptions(id),
        solution_id TEXT NOT NULL REFERENCES solutions(id),
        PRIMARY KEY (assumption_id, solution_id)
      );
    `,
  },
  {
    // CHG-012: one position per assumption on the importance x evidence map (shared assumptions are
    // placed once), the stored evidence hint, and the test-first mark.
    version: 13,
    sql: `
      CREATE TABLE assumption_positions (
        assumption_id TEXT PRIMARY KEY REFERENCES assumptions(id),
        importance TEXT CHECK (importance IN ('high', 'low')),
        evidence TEXT CHECK (evidence IN ('little', 'some')),
        suggested TEXT CHECK (suggested IN ('little', 'some')),
        hint TEXT,
        test_first INTEGER NOT NULL DEFAULT 0 CHECK (test_first IN (0, 1)),
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    // CHG-013b: test and learning cards, the Guide's test ideas (generated once per assumption),
    // and the solution chosen to go forward (decisions of kind 'solution').
    version: 14,
    sql: `
      CREATE TABLE tests (
        id TEXT PRIMARY KEY,
        assumption_id TEXT NOT NULL REFERENCES assumptions(id),
        type TEXT NOT NULL CHECK (type IN ('prototype', 'survey', 'data', 'spike', 'other')),
        plan TEXT NOT NULL,
        participants TEXT NOT NULL,
        criterion_text TEXT NOT NULL,
        criterion_n INTEGER NOT NULL CHECK (criterion_n > 0),
        criterion_m INTEGER NOT NULL CHECK (criterion_m >= criterion_n),
        original_criterion TEXT,
        state TEXT NOT NULL CHECK (state IN ('planned', 'running', 'learned')),
        origin TEXT NOT NULL CHECK (origin IN ('team', 'guide')),
        edited INTEGER NOT NULL DEFAULT 0 CHECK (edited IN (0, 1)),
        result_n INTEGER,
        result_m INTEGER,
        learning TEXT,
        verdict TEXT CHECK (verdict IN ('supported', 'refuted', 'inconclusive')),
        verdict_history TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        started_at TEXT,
        learned_at TEXT
      );
      CREATE INDEX tests_by_assumption ON tests(assumption_id);

      CREATE TABLE test_suggestions (
        assumption_id TEXT PRIMARY KEY REFERENCES assumptions(id),
        ideas TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      ALTER TABLE decisions ADD COLUMN solution_id TEXT;
    `,
  },
  {
    // CHG-014: intent documents, one per solution decision, with their facts snapshot and sections.
    version: 15,
    sql: `
      CREATE TABLE intent_documents (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id),
        decision_id TEXT NOT NULL UNIQUE REFERENCES decisions(id),
        facts TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX intent_documents_by_product ON intent_documents(product_id);

      CREATE TABLE intent_sections (
        document_id TEXT NOT NULL REFERENCES intent_documents(id),
        key TEXT NOT NULL CHECK (key IN ('problem', 'for_whom', 'why', 'direction', 'evidence', 'metrics', 'guardrails', 'risks', 'trail')),
        position INTEGER NOT NULL,
        text TEXT NOT NULL,
        facts TEXT NOT NULL DEFAULT '[]',
        suggested INTEGER NOT NULL DEFAULT 1 CHECK (suggested IN (0, 1)),
        edited_at TEXT,
        PRIMARY KEY (document_id, key)
      );
    `,
  },
  {
    // CHG-015a: the learning card's decision, the "questions the opportunity" flag, and dropped solutions.
    version: 16,
    sql: `
      ALTER TABLE tests ADD COLUMN decision TEXT CHECK (decision IN ('continue', 'adjust', 'drop'));
      ALTER TABLE tests ADD COLUMN questions_opportunity INTEGER NOT NULL DEFAULT 0 CHECK (questions_opportunity IN (0, 1));
      ALTER TABLE tests ADD COLUMN questions_reason TEXT;
      ALTER TABLE solutions ADD COLUMN dropped_at TEXT;
    `,
  },
  {
    // CHG-015b: a session made from what people said during a test (closed, then merged like an interview).
    version: 17,
    sql: `
      ALTER TABLE sessions ADD COLUMN source TEXT NOT NULL DEFAULT 'interview' CHECK (source IN ('interview', 'test'));
      ALTER TABLE sessions ADD COLUMN test_id TEXT;
    `,
  },
  {
    // CHG-018: a card made from a fallback keeps the question of its group.
    version: 18,
    sql: `
      ALTER TABLE cards ADD COLUMN question TEXT;
    `,
    run: backfillFallbackQuestions,
  },
  {
    // CHG-019: a card remembers the option it came from, so the PM can change that pick.
    version: 19,
    sql: `
      ALTER TABLE cards ADD COLUMN suggestion_idx INTEGER;
    `,
  },
  {
    // CHG-020: Rationale parts and the thesis (on options and on the cards made from them).
    version: 20,
    sql: `
      ALTER TABLE suggestions ADD COLUMN part TEXT CHECK (part IS NULL OR part IN ('people', 'now', 'gap', 'us', 'thesis'));
      ALTER TABLE suggestions ADD COLUMN stale INTEGER NOT NULL DEFAULT 0 CHECK (stale IN (0, 1));
      ALTER TABLE cards ADD COLUMN part TEXT CHECK (part IS NULL OR part IN ('people', 'now', 'gap', 'us', 'thesis'));
    `,
  },
  {
    // CHG-022: the originals of spelling fixes made to team-written texts outside session cards.
    version: 21,
    sql: `
      CREATE TABLE spelling_fixes (
        key TEXT NOT NULL,
        id TEXT NOT NULL,
        original TEXT NOT NULL,
        fixed TEXT NOT NULL,
        PRIMARY KEY (key, id)
      );
    `,
  },
  {
    // CHG-025: rounds. A session's round, a step 0–5 card copied into a new round, and a step 6
    // option carried from an earlier round.
    version: 22,
    sql: `
      ALTER TABLE sessions ADD COLUMN round_session_id TEXT;
      ALTER TABLE cards ADD COLUMN copied_from TEXT;
      ALTER TABLE suggestions ADD COLUMN earlier INTEGER NOT NULL DEFAULT 0 CHECK (earlier IN (0, 1));
    `,
  },
  {
    // CHG-026: Block A ends at User types. The stakeholder's note, one per round. Steps 7 and 8
    // are retired: their cards stay (tree evidence refers to them), and a session standing on
    // one of them moves on to step 9, the first Block B step.
    version: 23,
    sql: `
      CREATE TABLE stakeholder_notes (
        round_session_id TEXT PRIMARY KEY REFERENCES sessions(id),
        group_text TEXT NOT NULL,
        pains TEXT NOT NULL DEFAULT '',
        solution TEXT NOT NULL DEFAULT '',
        unknown INTEGER NOT NULL DEFAULT 0 CHECK (unknown IN (0, 1)),
        updated_at TEXT NOT NULL
      );

      UPDATE step_states SET status = 'skipped'
        WHERE step IN (7, 8) AND status IN ('current', 'pending')
        AND session_id IN (SELECT id FROM sessions WHERE current_step IN (7, 8));
      UPDATE step_states SET status = 'current', reached = 1
        WHERE step = 9 AND session_id IN (SELECT id FROM sessions WHERE current_step IN (7, 8));
      UPDATE sessions SET current_step = 9 WHERE current_step IN (7, 8);
    `,
  },
  {
    // CHG-027: grammar suggestions for what the team typed: open until the PM uses or keeps
    // their text; once used, what was typed is kept for Undo.
    version: 24,
    sql: `
      CREATE TABLE grammar_suggestions (
        key TEXT NOT NULL,
        id TEXT NOT NULL,
        typed TEXT NOT NULL,
        suggestion TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('open', 'used')),
        PRIMARY KEY (key, id)
      );
    `,
  },
  {
    // CHG-028: the stakeholder's note is one paragraph. Two fields become one (pains, then the
    // solution, as written); a "they don't know" note becomes empty. Fixes and suggestions on the
    // old fields go.
    version: 25,
    sql: `
      ALTER TABLE stakeholder_notes ADD COLUMN text TEXT NOT NULL DEFAULT '';
      UPDATE stakeholder_notes SET text = CASE
        WHEN unknown = 1 THEN ''
        WHEN trim(pains) <> '' AND trim(solution) <> '' THEN trim(pains) || char(10) || char(10) || trim(solution)
        ELSE trim(pains || solution)
      END;
      ALTER TABLE stakeholder_notes DROP COLUMN pains;
      ALTER TABLE stakeholder_notes DROP COLUMN solution;
      ALTER TABLE stakeholder_notes DROP COLUMN unknown;
      DELETE FROM spelling_fixes WHERE key IN ('note.pains', 'note.solution');
      DELETE FROM grammar_suggestions WHERE key IN ('note.pains', 'note.solution');
    `,
  },
  {
    // CHG-029: the product-sense skill's segmentation, persona and pain points. Options and cards
    // carry a structured part (meta, JSON). The old Block B steps 9 to 12 move to 11 to 14 (kept,
    // retired), so the new steps sit in flow order: 9 Ecosystem and 10 Segments and target close
    // Block A, and 15 Persona, 16 Journey, 17 Pain points and 18 Prioritize are Block B; a finished
    // session (old 13) becomes 19. A session standing on User types or the note (6, 7) moves on to
    // Ecosystem; one standing in the old Block B moves on to Persona. Steps are moved through a
    // +100 offset so no (session, step) key collides on the way.
    version: 26,
    sql: `
      ALTER TABLE suggestions ADD COLUMN meta TEXT;
      ALTER TABLE cards ADD COLUMN meta TEXT;

      UPDATE step_states SET step = step + 102 WHERE step >= 9;
      UPDATE step_states SET step = step - 100 WHERE step >= 100;
      UPDATE suggestions SET step = step + 102 WHERE step >= 9;
      UPDATE suggestions SET step = step - 100 WHERE step >= 100;
      UPDATE cards SET step = step + 2 WHERE step >= 9;

      INSERT INTO step_states (session_id, step, status, reached)
        SELECT s.id, n.step, 'pending', 0
        FROM sessions s CROSS JOIN (SELECT 9 AS step UNION ALL SELECT 10 UNION ALL SELECT 15 UNION ALL SELECT 16 UNION ALL SELECT 17 UNION ALL SELECT 18) n;

      UPDATE step_states SET status = 'skipped'
        WHERE step IN (9, 10, 15, 16, 17, 18) AND session_id IN (SELECT id FROM sessions WHERE current_step >= 13);
      UPDATE step_states SET status = 'skipped'
        WHERE step IN (9, 10) AND session_id IN (SELECT id FROM sessions WHERE current_step BETWEEN 9 AND 12);
      UPDATE step_states SET status = 'current', reached = 1
        WHERE step = 15 AND session_id IN (SELECT id FROM sessions WHERE current_step BETWEEN 9 AND 12);
      UPDATE step_states SET status = 'current', reached = 1
        WHERE step = 9 AND session_id IN (SELECT id FROM sessions WHERE current_step IN (6, 7));
      UPDATE step_states SET status = CASE
          WHEN EXISTS (SELECT 1 FROM cards c WHERE c.session_id = step_states.session_id AND c.step = step_states.step) THEN 'done'
          ELSE 'skipped'
        END
        WHERE status = 'current' AND step IN (6, 7, 8, 11, 12, 13, 14);

      UPDATE sessions SET current_step = CASE
          WHEN current_step >= 13 THEN 19
          WHEN current_step >= 9 THEN 15
          WHEN current_step IN (6, 7) THEN 9
          ELSE current_step
        END;
    `,
  },
  {
    // CHG-030: Block C. A solution's user impact and effort (JSON: level, why, suggested); the
    // trio's MVP for a target (superseded, never deleted, when another one is chosen) and its
    // items: core features, v1 exclusions, risks with their mitigation.
    version: 27,
    sql: `
      ALTER TABLE solutions ADD COLUMN impact TEXT;
      ALTER TABLE solutions ADD COLUMN effort TEXT;

      CREATE TABLE mvps (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id),
        opportunity_id TEXT NOT NULL,
        solution_id TEXT NOT NULL REFERENCES solutions(id),
        reason TEXT NOT NULL,
        segment TEXT,
        closing_line TEXT NOT NULL DEFAULT '',
        closing_edited INTEGER NOT NULL DEFAULT 0 CHECK (closing_edited IN (0, 1)),
        created_at TEXT NOT NULL,
        superseded_at TEXT
      );
      CREATE INDEX mvps_by_opportunity ON mvps(opportunity_id);

      CREATE TABLE mvp_items (
        id TEXT PRIMARY KEY,
        mvp_id TEXT NOT NULL REFERENCES mvps(id),
        kind TEXT NOT NULL CHECK (kind IN ('feature', 'exclusion', 'risk')),
        text TEXT NOT NULL,
        mitigation TEXT,
        position INTEGER NOT NULL,
        suggested INTEGER NOT NULL DEFAULT 1 CHECK (suggested IN (0, 1)),
        assumption_id TEXT
      );
    `,
  },
  {
    // CHG-034: who the PM talks to in Block B of a session that started in Block A (one free
    // line); empty until written. The session's `person` stays the stakeholder.
    version: 28,
    sql: `
      ALTER TABLE sessions ADD COLUMN user_person TEXT;
    `,
  },
  {
    // CHG-038: a writing suggestion is a grammar fix or, for a text not in English, a translation.
    version: 29,
    sql: `
      ALTER TABLE grammar_suggestions ADD COLUMN kind TEXT NOT NULL DEFAULT 'grammar' CHECK (kind IN ('grammar', 'translation'));
    `,
  },
  {
    // CHG-039: the story interview's four parts (judged by the model or set by the PM) and the
    // follow-ups for the missing ones, one row per session.
    version: 30,
    sql: `
      CREATE TABLE story_checks (
        session_id TEXT PRIMARY KEY,
        parts TEXT NOT NULL,
        follow_ups TEXT NOT NULL
      );
    `,
  },
  {
    // CHG-040a: the trio's interview board (stages, facts, opportunities, the ★ top), one per session.
    version: 31,
    sql: `
      CREATE TABLE interview_boards (
        session_id TEXT PRIMARY KEY,
        data TEXT NOT NULL
      );
    `,
  },
  {
    // CHG-040b: the merge board of a session: the model's pick and the opportunity the segment keeps.
    version: 32,
    sql: `
      CREATE TABLE merge_choices (
        session_id TEXT PRIMARY KEY,
        pick TEXT,
        choice TEXT
      );
    `,
  },
  {
    // CHG-042a: the lever wall: each idea's lever, what it answers and the Explorer's fields; and
    // per target, the How-might-we line, whether the Explorer ran, and the model's pick of three.
    version: 33,
    sql: `
      ALTER TABLE ideas ADD COLUMN lever TEXT;
      ALTER TABLE ideas ADD COLUMN answer TEXT;
      ALTER TABLE ideas ADD COLUMN mechanism TEXT;
      ALTER TABLE ideas ADD COLUMN differs TEXT;
      ALTER TABLE ideas ADD COLUMN riskiest TEXT;
      CREATE TABLE ideation_meta (
        opportunity_id TEXT PRIMARY KEY,
        hmw TEXT,
        hmw_by TEXT,
        explored INTEGER NOT NULL DEFAULT 0,
        pick TEXT
      );
    `,
  },
  {
    // CHG-042b: the critic's check on each idea, and whether the wall changed since it last ran.
    version: 34,
    sql: `
      ALTER TABLE ideas ADD COLUMN critic TEXT;
      ALTER TABLE ideation_meta ADD COLUMN critic_stale INTEGER NOT NULL DEFAULT 1;
    `,
  },
  {
    // CHG-043: an experiment's result in the C4 table (what happened, met?), and the model's pick of
    // critical assumptions per product.
    version: 35,
    sql: `
      ALTER TABLE tests ADD COLUMN outcome TEXT;
      ALTER TABLE tests ADD COLUMN met TEXT CHECK (met IS NULL OR met IN ('yes', 'no', 'unclear'));
      CREATE TABLE c4_meta (
        product_id TEXT PRIMARY KEY,
        pick TEXT
      );
    `,
  },
  {
    // CHG-046: C5, the intent.md of a solution decision, as one Markdown text; "Draft again" keeps
    // the earlier text as a superseded version.
    version: 36,
    sql: `
      CREATE TABLE intent_md (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id),
        decision_id TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        superseded_at TEXT
      );
      CREATE INDEX intent_md_by_decision ON intent_md(decision_id);
    `,
  },
  {
    // CHG-050: when a decision stopped being the current one (a newer decision, or Go back, which
    // supersedes it with no new one: superseded_by 'go-back'). Earlier rows have no date.
    version: 37,
    sql: `
      ALTER TABLE decisions ADD COLUMN superseded_at TEXT;
    `,
  },
  {
    // CHG-050 part 3: a node an undone merge made leaves the tree. The row stays (decisions, ideas
    // and ratings may point at it, and history shows its text); the tree no longer lists it.
    version: 38,
    sql: `
      ALTER TABLE tree_nodes ADD COLUMN removed_at TEXT;
    `,
  },
];

/**
 * CHG-018: existing step 0 and 1 cards made from a fallback get their group's question, read from
 * the stored suggestions of their session and step. A card whose group cannot be read (an edited
 * card, a step from before CHG-016/CHG-017) keeps no question.
 */
export function backfillFallbackQuestions(db: Db): void {
  const cards = db
    .prepare("SELECT id, session_id, step, asked FROM cards WHERE step IN (0, 1) AND source = 'suggestion' AND kind = 'proposal'")
    .all() as { id: string; session_id: string; step: number; asked: string }[];
  const suggestionsOf = db.prepare("SELECT idx, kind, text, state FROM suggestions WHERE session_id = ? AND step = ? ORDER BY idx");
  const setQuestion = db.prepare("UPDATE cards SET question = ? WHERE id = ?");
  for (const c of cards) {
    const options = suggestionsOf.all(c.session_id, c.step) as { idx: number; kind: string; text: string; state: string }[];
    const group = fallbackShape(c.step, options, "hypothesis")?.groups.find((g) => g.fallbacks.some((f) => f.text === c.asked));
    if (group) setQuestion.run(group.question.text, c.id);
  }
}
