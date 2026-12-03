import { describe, expect, it } from "vitest";
import { SetNotation } from "../src/set-notation.js";
import { WorkoutError } from "../src/workout-error.js";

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
        expect(() => SetNotation.parse("felt good", "kg")).toThrow(WorkoutError);
    });
});

describe("SetNotation.format", () => {
    it("writes identical sets short and different ones in order", () => {
        expect(SetNotation.format(SetNotation.parse("80kg 5x5", "kg"), "kg")).toBe("5 × 5 @ 80 kg");
        expect(SetNotation.format(SetNotation.parse("80x5, 85x3", "kg"), "kg")).toBe("80 × 5, 85 × 3");
    });
});
