import { describe, expect, it } from "vitest";
import { SetNotation } from "../src/set-notation.js";
import { HealthError } from "../src/health-error.js";

const brief = (text: string, unit: "kg" | "lb" = "kg") => SetNotation.parse(text, unit).map((set) => [set.reps, set.weight_kg, set.rir, set.kind]);

describe("SetNotation.parse", () => {
    it("reads sets by reps at a weight in each common order", () => {
        expect(brief("80kg 5x5")).toEqual(Array(5).fill([5, 80, null, "work"]));
        expect(brief("5×5 @ 80")).toEqual(Array(5).fill([5, 80, null, "work"]));
        expect(brief("5组5次 80公斤")).toEqual(Array(5).fill([5, 80, null, "work"]));
    });

    it("takes the middle of a rep range and keeps reps in reserve", () => {
        expect(brief("3x8-12 60 kg rir 2")).toEqual(Array(3).fill([10, 60, 2, "work"]));
    });

    it("reads a list of reps and bodyweight sets", () => {
        expect(brief("12,10,8 @ 20")).toEqual([[12, 20, null, "work"], [10, 20, null, "work"], [8, 20, null, "work"]]);
        expect(brief("bw 3x12")).toEqual(Array(3).fill([12, null, null, "work"]));
    });

    it("reads weight by reps when the first number is a load, and groups in order", () => {
        expect(brief("60x5; 80x3; 100x1")).toEqual([[5, 60, null, "work"], [3, 80, null, "work"], [1, 100, null, "work"]]);
    });

    it("converts pounds to kilograms", () => {
        const list_sets = SetNotation.parse("225 lb 3x5", "kg");
        expect(list_sets).toHaveLength(3);
        expect(list_sets[0]?.weight_kg).toBeCloseTo(102.06, 1);
    });

    it("marks warm-ups", () => {
        expect(brief("warmup 40kg 1x10 + 80kg 3x5").map((set) => set[3])).toEqual(["warmup", "work", "work", "work"]);
    });

    it("refuses text with no sets", () => {
        expect(() => SetNotation.parse("felt good", "kg")).toThrow(HealthError);
    });
});

describe("SetNotation.parse, cardio", () => {
    const timed = (text: string) => SetNotation.parse(text, "kg").map((set) => [set.duration_min, set.distance_km, set.reps, set.weight_kg]);

    it("reads a distance and its time in either order", () => {
        expect(timed("5 km in 28 min")).toEqual([[28, 5, 0, null]]);
        expect(timed("27:30 5k")).toEqual([[27.5, 5, 0, null]]);
        expect(timed("ran 10 km in 1:02:15")).toEqual([[62.25, 10, 0, null]]);
    });

    it("reads a time alone, in hours, minutes or seconds", () => {
        expect(timed("45 min")).toEqual([[45, null, 0, null]]);
        expect(timed("1.5 h")).toEqual([[90, null, 0, null]]);
        expect(timed("3x60s")).toEqual(Array(3).fill([1, null, 0, null]));
    });

    it("reads intervals, metres and miles", () => {
        expect(timed("6x400m")).toEqual(Array(6).fill([null, 0.4, 0, null]));
        expect(timed("4x5min")).toEqual(Array(4).fill([5, null, 0, null]));
        const list_miles = SetNotation.parse("3 mi", "kg");
        expect(list_miles[0]?.distance_km).toBeCloseTo(4.83, 2);
    });

    it("reads Chinese", () => {
        expect(timed("骑车 45 分钟")).toEqual([[45, null, 0, null]]);
        expect(timed("跑步5公里28分钟")).toEqual([[28, 5, 0, null]]);
        expect(timed("4组400米")).toEqual(Array(4).fill([null, 0.4, 0, null]));
    });

    it("keeps a load for a carry, and leaves lifting notation alone", () => {
        expect(timed("farmer walk 40kg 30 m")).toEqual([[null, 0.03, 0, 40]]);
        expect(timed("80kg 5x5")).toEqual(Array(5).fill([null, null, 5, 80]));
    });
});

describe("SetNotation.format", () => {
    it("writes identical sets short and different ones in order", () => {
        expect(SetNotation.format(SetNotation.parse("80kg 5x5", "kg"), "kg")).toBe("5 × 5 @ 80 kg");
        expect(SetNotation.format(SetNotation.parse("80x5, 85x3", "kg"), "kg")).toBe("80 × 5, 85 × 3");
    });

    it("writes cardio by its distance and time", () => {
        expect(SetNotation.format(SetNotation.parse("5 km in 27:30", "kg"), "kg")).toBe("5 km in 27:30");
        expect(SetNotation.format(SetNotation.parse("45 min", "kg"), "kg")).toBe("45 min");
        expect(SetNotation.format(SetNotation.parse("6x400m", "kg"), "kg")).toBe("6 × 400 m");
        expect(SetNotation.format(SetNotation.parse("1 km in 4:30; 1 km in 4:20", "kg"), "kg")).toBe("1 km in 4:30, 1 km in 4:20");
    });

    it("writes times, distances and paces", () => {
        expect(SetNotation.duration_text(45)).toBe("45 min");
        expect(SetNotation.duration_text(65)).toBe("1 h 5 min");
        expect(SetNotation.duration_text(120)).toBe("2 h");
        expect(SetNotation.duration_text(27.5)).toBe("27:30");
        expect(SetNotation.duration_text(0.75)).toBe("45 s");
        expect(SetNotation.distance_text(0.4)).toBe("400 m");
        expect(SetNotation.distance_text(21.0975)).toBe("21.1 km");
        expect(SetNotation.pace_text(28, 5)).toBe("5:36 /km");
    });

    it("reads and writes a set's time field", () => {
        expect(SetNotation.read_clock("28")).toBe(28);
        expect(SetNotation.read_clock("27:30")).toBe(27.5);
        expect(SetNotation.read_clock("1:05:00")).toBe(65);
        expect(SetNotation.read_clock(" ")).toBeNull();
        expect(() => SetNotation.read_clock("half an hour")).toThrow(HealthError);
        expect(() => SetNotation.read_clock("0")).toThrow(HealthError);
        expect(SetNotation.clock_text(27.5)).toBe("27:30");
        expect(SetNotation.clock_text(28)).toBe("28");
        expect(SetNotation.clock_text(65)).toBe("1:05:00");
    });
});
