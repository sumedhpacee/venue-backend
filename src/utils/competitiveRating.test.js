import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateEloChange,
  isRatingSupported,
  STARTING_RATING,
  K_FACTOR,
  PLACEMENT_GAMES,
  ALGORITHM_VERSION,
  SPORT_RATING_FORMATS,
  SIDE_SIZE_BY_FORMAT,
} from "./competitiveRating.js";

describe("competitiveRating utility", () => {
  it("exports standard Elo-v1 constants", () => {
    assert.equal(STARTING_RATING, 1200);
    assert.equal(K_FACTOR, 32);
    assert.equal(PLACEMENT_GAMES, 5);
    assert.equal(ALGORITHM_VERSION, "elo-v1");
  });

  it("defines format side sizes accurately", () => {
    assert.equal(SIDE_SIZE_BY_FORMAT.singles, 1);
    assert.equal(SIDE_SIZE_BY_FORMAT.doubles, 2);
    assert.equal(SIDE_SIZE_BY_FORMAT.five_a_side, 5);
  });

  it("checks supported sport and format pairs correctly", () => {
    assert.equal(isRatingSupported("Badminton", "singles"), true);
    assert.equal(isRatingSupported("Badminton", "doubles"), true);
    assert.equal(isRatingSupported("Badminton", "five_a_side"), false);

    assert.equal(isRatingSupported("Tennis", "singles"), true);
    assert.equal(isRatingSupported("Tennis", "doubles"), true);

    assert.equal(isRatingSupported("Table Tennis", "singles"), true);
    assert.equal(isRatingSupported("Table Tennis", "doubles"), true);

    assert.equal(isRatingSupported("Football", "five_a_side"), true);
    assert.equal(isRatingSupported("Football", "singles"), false);

    assert.equal(isRatingSupported("Cricket", "singles"), false);
    assert.equal(isRatingSupported("Basketball", "five_a_side"), false);
  });

  describe("calculateEloChange", () => {
    it("returns symmetric +16/-16 for equal ratings on decisive result", () => {
      const result = calculateEloChange(1200, 1200, 1);
      assert.equal(result.expectedA, 0.5);
      assert.equal(result.changeA, 16);

      const resultB = calculateEloChange(1200, 1200, 0);
      assert.equal(resultB.expectedA, 0.5);
      assert.equal(resultB.changeA, -16);
    });

    it("returns 0 change for a draw between equal ratings", () => {
      const result = calculateEloChange(1200, 1200, 0.5);
      assert.equal(result.expectedA, 0.5);
      assert.equal(result.changeA, 0);
    });

    it("favors higher rated player with smaller gains on victory", () => {
      // 1600 vs 1200: Favorite wins
      const favWin = calculateEloChange(1600, 1200, 1);
      assert.ok(favWin.expectedA > 0.9);
      assert.ok(favWin.changeA < 4);

      // Underdog wins (1200 defeats 1600)
      const underdogWin = calculateEloChange(1200, 1600, 1);
      assert.ok(underdogWin.expectedA < 0.1);
      assert.ok(underdogWin.changeA > 28);
    });

    it("respects custom K-factor when provided", () => {
      const customK = calculateEloChange(1200, 1200, 1, 64);
      assert.equal(customK.changeA, 32);
    });
  });
});
