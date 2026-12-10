import { describe, expect, it } from "vitest";
import { isGrammarOnlyChange } from "../src/server/engine/spelling-guard.ts";

/** CHG-027: the code check every grammar suggestion must pass before the PM sees it. */

describe("isGrammarOnlyChange (CHG-027)", () => {
  it.each([
    ["there are any evidence?", "Is there any evidence?"],
    ["He don't know", "He doesn't know"],
    ["Where they park?", "Where do they park?"],
    ["they goes to the mall", "they go to the mall"],
    ["Do you can park?", "Can you park?"],
    ["the car red is", "the red car is"],
    ["They want parking near the door", "They want a parking near the door"],
    ["teh car is full", "the car is full"],
    ["Cuando fue la ultima vez que aparcaste?", "¿Cuándo fue la última vez que aparcaste?"],
    ["los visitante llega tarde", "los visitantes llegan tarde"],
  ])("AC-01, AC-12: accepts a grammar fix: %s → %s", (typed, suggestion) => {
    expect(isGrammarOnlyChange(typed, suggestion)).toBe(true);
  });

  it.each([
    ["Is there evidence?", "Is there no evidence?", "adds a negation"],
    ["I can come now", "I can come no", "turns a word into a negation"],
    ["They park 3 times", "They park 4 times", "changes a number"],
    ["What do they want?", "Why do they want it?", "swaps a question word"],
    ["He parks here", "She parks here", "swaps a pronoun for another person"],
    ["coffee and milk", "coffee or milk", "swaps a conjunction"],
    ["Do they like it?", "Do they hate it?", "changes a content word"],
    ["they arrive late", "they arrived late often", "adds a content word"],
    ["they go to the mall", "did they ever go to a shop at the mall", "changes more than three words"],
    ["Is there any evidence?", "   ", "is empty"],
  ])("AC-08: rejects a suggestion that changes the meaning: %s → %s (%s)", (typed, suggestion) => {
    expect(isGrammarOnlyChange(typed, suggestion)).toBe(false);
  });
});
