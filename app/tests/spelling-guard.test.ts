import { describe, expect, it } from "vitest";
import { isSpellingOnlyChange } from "../src/server/engine/spelling-guard.ts";

describe("spelling-only safety check (CHG-004)", () => {
  it.each([
    ["We wnat to make mony with the land", "We want to make money with the land"],
    ["Queremos ganar dinero con el terreno de alado", "Queremos ganar dinero con el terreno de al lado"],
    ["el aparcamiento esta lleno", "el aparcamiento está lleno"],
    ["i didnt know if there was space", "I didn't know if there was space"],
    ["We need it by 2027, around 300 spots", "We need it by 2027, around 300 spots"],
    ["the car park is to far", "the car park is too far"],
    ["parking lot next to the mal", "parking lot next to the mall"],
    ["a  big   problem", "a big problem"],
  ])("accepts %j → %j", (typed, corrected) => {
    expect(isSpellingOnlyChange(typed, corrected)).toBe(true);
  });

  it.each([
    ["We want to make money", "We want to lose money"],
    ["We want to make money", "We want to make more money"],
    ["We want to make money", "We want money"],
    ["money first, visitors later", "visitors first, money later"],
    ["We need 300 spots", "We need 30 spots"],
    ["We need 300 spots", "We need three hundred spots"],
    ["Gonna ask Ikea's PM, 20 min tops", "I am going to ask the Ikea PM, 20 minutes at most"],
    ["I circled for twenty minutes", "I drove around for twenty minutes"],
    ["some answer", ""],
    // Seen with a real model: "de" dropped while fixing "alado".
    ["Queremos ganar dinero con el terreno de alado", "Queremos ganar dinero con el terreno al lado"],
    ["the car park next to the mall", "the car park next the mall"],
  ])("rejects %j → %j", (typed, corrected) => {
    expect(isSpellingOnlyChange(typed, corrected)).toBe(false);
  });
});
