import { describe, expect, it } from "vitest";
import { chatPositionSchema } from "./chat";

describe("a message's position", () => {
  it("is a positive bigint, as digits", () => {
    for (const position of ["1", "105", "9223372036854775807"]) {
      expect(chatPositionSchema.safeParse(position).success).toBe(true);
    }
    for (const position of [
      "0",
      "-1",
      "01",
      "1.5",
      "",
      "9223372036854775808",
      "9999999999999999999",
    ]) {
      expect(chatPositionSchema.safeParse(position).success, position).toBe(
        false,
      );
    }
  });
});
