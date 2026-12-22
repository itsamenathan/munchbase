import { expect, it } from "vitest";
import { notesText } from "./note-sections";
import { restaurantSearch } from "./restaurant-search";

it("searches what was written, not the hidden heading markers", () => {
  const text = notesText("<!--section:7-->\nGreat dumplings\n\n<!--section:2-->\nSkip the tea");
  expect(restaurantSearch("dumplings")(text)).toBe(true);
  expect(restaurantSearch("tea")(text)).toBe(true);
  expect(restaurantSearch("section")(text)).toBe(false);
  expect(restaurantSearch("7")(text)).toBe(false);
  expect(notesText(null)).toBe("");
});
