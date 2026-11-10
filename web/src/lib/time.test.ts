import { describe, expect, test } from "vitest";
import { addDays, between, clock, formatMinutes, parseDuration, workingDays } from "./time";

describe("time helpers", () => {
  test("clock", () => {
    expect(clock("9")).toBe("09:00");
    expect(clock("9.30")).toBe("09:30");
    expect(clock("25:00")).toBeNull();
    expect(clock("abc")).toBeNull();
  });
  test("between", () => {
    expect(between("8:30", "12:00")).toBe(210);
    expect(between("12:00", "11:00")).toBeNull();
  });
  test("parseDuration", () => {
    expect(parseDuration("3:30")).toBe(210);
    expect(parseDuration("3,5")).toBe(210);
    expect(parseDuration("8")).toBe(480);
    expect(parseDuration("1:75")).toBeNull();
  });
  test("formatMinutes / addDays / workingDays", () => {
    expect(formatMinutes(425)).toBe("07:05");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(workingDays("2026-11-06", "2026-11-10")).toBe(3); // Fri, Mon, Tue
  });
});
