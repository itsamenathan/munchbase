import { describe, expect, it } from "vitest";
import { ratingSentence, ratingText, ratingTitle } from "./rating-text";

const multi = { type: "multi", presetKey: null, name: "Seating" } as const;
const yesNo = { type: "boolean", presetKey: null, name: "Parking" } as const;
const goBack = { type: "boolean", presetKey: "go_back", name: "Go Back" } as const;

describe("rating text", () => {
  it("reads Multiple choice as labels, not stored JSON", () => {
    expect(ratingText(multi, '["Patio","Dogs"]')).toBe("Patio, Dogs");
    expect(ratingSentence(multi, '["Patio","Dogs"]')).toBe("Seating: Patio, Dogs");
  });

  it("reads yes/no and Return visit", () => {
    expect(ratingSentence(yesNo, "false")).toBe("Parking: No");
    expect(ratingTitle(goBack)).toBe("Return visit");
    expect(ratingSentence(goBack, "true")).toBe("Would return");
  });

  it("is empty when nothing is rated", () => {
    for (const definition of [multi, yesNo, goBack]) {
      expect(ratingText(definition, "")).toBe("");
      expect(ratingText(definition, undefined)).toBe("");
    }
    expect(ratingText(multi, "[]")).toBe("");
  });
});
