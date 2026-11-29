import { expect, it } from "vitest";
import { browserBlocksCollection, denied, effectivePreferences, parseConsent } from "./consent";

it("requires a saved, versioned choice with two explicit independent booleans", () => {
  for (const raw of [
    null,
    "",
    "{",
    "{}",
    "true",
    '{"version":1,"analytics":true}',
    '{"version":2,"analytics":true,"replay":true}',
    '{"version":1,"analytics":"false","replay":true}',
  ]) {
    expect(parseConsent(raw)).toBeNull();
  }
  for (const analytics of [false, true])
    for (const replay of [false, true]) {
      expect(parseConsent(JSON.stringify({ version: 1, analytics, replay }))).toEqual({
        analytics,
        replay,
      });
    }
});
it("fails closed for pending consent, failed storage and browser privacy signals", () => {
  for (const blocked of [false, true])
    for (const storageError of [false, true])
      for (const decided of [false, true]) {
        expect(
          effectivePreferences({
            preferences: { analytics: true, replay: true },
            blocked,
            storageError,
            decided,
          }),
        ).toEqual(
          !blocked && !storageError && decided ? { analytics: true, replay: true } : denied,
        );
      }
  expect(browserBlocksCollection({ globalPrivacyControl: true, doNotTrack: "0" })).toBe(true);
  for (const doNotTrack of ["1", "yes"]) expect(browserBlocksCollection({ doNotTrack })).toBe(true);
  for (const doNotTrack of [undefined, null, "0"])
    expect(browserBlocksCollection({ doNotTrack })).toBe(false);
});
