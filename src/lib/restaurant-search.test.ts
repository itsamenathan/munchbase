import { expect, it } from "vitest";
import { restaurantSearch } from "./restaurant-search";

it("keeps non-Latin queries selective", () => {
  expect(restaurantSearch("寿司")("Harbor & Pine")).toBe(false);
  expect(restaurantSearch("寿司")("東京寿司")).toBe(true);
  expect(restaurantSearch("काला")("किला")).toBe(false);
});

it("matches accents, punctuation and reordered words", () => {
  expect(restaurantSearch("cafe")("Café")).toBe(true);
  expect(restaurantSearch("CAFÉ")("Cafe")).toBe(true);
  expect(restaurantSearch("pine harbor")("Harbor & Pine")).toBe(true);
  expect(restaurantSearch("oliveandrye")("Olive-and-Rye")).toBe(true);
  expect(restaurantSearch("")("Anything")).toBe(true);
});
