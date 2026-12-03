import { describe, expect, it } from "vitest";
import { WorkoutStats } from "../src/workout-stats.js";
import { HealthTime } from "../src/health-time.js";
import { build, item, NOW, sample, session, sets } from "./fixtures.js";

describe("WorkoutStats", () => {
    it("counts volume from loaded work sets only", () => {
        const list_sets = [...sets(3, 5, 80), { reps: 10, weight_kg: 40, rir: null, kind: "warmup" as const }, ...sets(2, 10, null)];
        expect(WorkoutStats.volume(list_sets)).toBe(1200);
    });

    it("estimates a one-rep max by Epley within twelve reps", () => {
        expect(WorkoutStats.e1rm(100, 1)).toBe(100);
        expect(WorkoutStats.e1rm(100, 5)).toBeCloseTo(116.7, 1);
        expect(WorkoutStats.e1rm(100, 15)).toBeNull();
        expect(WorkoutStats.e1rm(null, 5)).toBeNull();
    });

    it("compares an exercise with the last time it was done", () => {
        const document = sample();
        const at = (id: string) => {
            const found = document.list_sessions.find((candidate) => candidate.id === id);
            const first = found?.list_exercises[0];
            if (found === undefined || first === undefined) {
                throw new Error(`no ${id}`);
            }
            return WorkoutStats.progression(document, found, first);
        };
        expect(at("w1").direction).toBe("first");
        expect(at("w2").direction).toBe("up");
        expect(at("w2").change).toBeCloseTo(0.03125, 4);
        expect(at("w3").direction).toBe("same");
    });

    it("counts bodyweight progression by reps", () => {
        const document = sample();
        const found = document.list_sessions.find((candidate) => candidate.id === "w2");
        const pull_ups = found?.list_exercises[1];
        if (found === undefined || pull_ups === undefined) {
            throw new Error("no w2");
        }
        const progression = WorkoutStats.progression(document, found, pull_ups);
        expect(progression.basis).toBe("reps");
        expect(progression.direction).toBe("up");
    });

    it("finds records after the first workout and not on a repeat", () => {
        const list_events = WorkoutStats.record_events(sample());
        expect(list_events.some((event) => event.session_id === "w1")).toBe(false);
        expect(list_events.some((event) => event.session_id === "w4")).toBe(false);
        const bench = list_events.filter((event) => event.session_id === "w2" && event.exercise_id === "0025");
        expect(bench.map((event) => event.metric).sort()).toEqual(["e1rm", "set_volume", "weight"]);
        expect(bench.find((event) => event.metric === "weight")?.previous).toBe(80);
        expect(list_events.some((event) => event.session_id === "w3")).toBe(false);
        expect(list_events.some((event) => event.session_id === "w2" && event.metric === "reps")).toBe(true);
    });

    it("keeps each exercise's bests", () => {
        const bench = WorkoutStats.records(sample()).find((records) => records.exercise_id === "0025");
        expect(bench?.weight?.value).toBe(82.5);
        expect(bench?.weight?.date).toBe("2026-12-14");
        expect(bench?.sessions).toBe(3);
    });

    it("sums a month beside the one before, by body part and muscle", () => {
        const summary = WorkoutStats.summary(sample(), HealthTime.period("month", NOW));
        expect(summary.sessions).toBe(4);
        expect(summary.volume).toBe(1200 + 1237.5 + 1237.5 + 2400);
        expect(summary.previous_sessions).toBe(0);
        expect(summary.list_body_parts[0]?.body_part).toBe("chest");
        expect(summary.map_muscle_sets.get("pectorals")).toBe(9);
        expect(summary.list_points[summary.list_points.length - 1]?.cumulative).toBe(summary.volume);
    });

    it("counts weeks in a row with a workout", () => {
        expect(WorkoutStats.week_streak(sample(), NOW)).toBe(3);
        const lonely = build([{ kind: "add_session", session: session("old", "2026-11-02", [item("0025", sets(1, 5, 60))]) }]);
        expect(WorkoutStats.week_streak(lonely, NOW)).toBe(0);
    });
});
