import { RatingBadge } from "./rating-badge";
import { RatingInput } from "./rating-input";
import { describeConflictValue } from "@/lib/entry-edit";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppMutationProvider } from "@/hooks/use-app-mutation";
import type { RatingDefinition, Restaurant } from "@/lib/types";
import { RestaurantDetail } from "./restaurant-detail";

const goBackDefinition: RatingDefinition = {
  id: 1,
  listId: null,
  scope: "global",
  presetKey: "go_back",
  name: "Go Back",
  type: "boolean",
  icon: "check-circle",
  options: [],
  min: null,
  max: null,
  active: true,
  sortOrder: 0,
};

const restaurant: Restaurant = {
  id: 1,
  placeId: 1,
  name: "Test Restaurant",
  address: null,
  lat: null,
  lon: null,
  osmType: null,
  osmId: null,
  notes: null,
  googleMapsUrl: null,
  yelpUrl: null,
  ratings: [],
  memberships: [],
  ratingGroups: [],
  latestCheckIn: null,
  checkIns: [],
  checkInCount: 0,
  photos: [],
};

describe("RestaurantDetail", () => {
  it("does not nest interactive rating labels inside a field label", () => {
    const detail = createElement(RestaurantDetail, {
        canWrite: true,
        online: true,
        pending: false,
        entry: restaurant,
        activeListId: null,
        lists: [],
        globalRatingDefinitions: [goBackDefinition],
        ratingDefinitions: [],
        allRatingDefinitions: [],
        noteSections: [],
        initialEdit: true,
        onEditChange: () => {},
        activePhotoId: null,
        onOpenPhoto: () => {},
        onSelectPhoto: () => {},
        onClosePhoto: () => {},
      });
    const markup = renderToStaticMarkup(createElement(
      AppMutationProvider,
      { submit: async () => ({ ok: true as const, redirectTo: "/explore", queued: false }) },
      detail,
    ));

    expect(markup).toContain('<div class="rating-field-row">');
    expect(markup).not.toContain('<label class="rating-field-row">');
  });
});

describe("Return visit", () => {
  it.each([
    ["true", "Would return"],
    ["false", "Wouldn’t return"],
    ["", "Not rated"],
  ])("shows the saved choice %s and distinguishes an empty rating", (value, label) => {
    const input = renderToStaticMarkup(createElement(RatingInput, { definition: goBackDefinition, value, disabled: false }));
    expect(input).toContain(`<option value="${value}" selected="">${label}</option>`);
    const badge = renderToStaticMarkup(createElement(RatingBadge, { definition: goBackDefinition, value }));
    if (value) expect(badge).toContain(label);
    else expect(badge).toBe("");
    expect(describeConflictValue(goBackDefinition, value)).toBe(label);
  });
});
