import { expect, it } from "vitest";
import { analyticsEnvironment } from "./environment";

it("distinguishes Vercel preview/production from local builds and rejects arbitrary labels", () => {
  expect(analyticsEnvironment("preview")).toBe("preview");
  expect(analyticsEnvironment("production")).toBe("production");
  for (const value of [undefined, "development", "private@example.test", ""]) {
    expect(analyticsEnvironment(value)).toBe("development");
  }
});
