import { describe, expect, it } from "vitest";
import { FoodModel } from "../src/food-model.js";
import { HealthCodec } from "../src/health-codec.js";
import { HealthError } from "../src/health-error.js";
import { HealthModel } from "../src/health-model.js";
import { SleepModel } from "../src/sleep-model.js";
import { WorkoutModel } from "../src/workout-model.js";
import { food, item, meal, night, NOW, sample, session, sets } from "./fixtures.js";

describe("HealthModel", () => {
    it("starts a new user with nothing", () => {
        const document = HealthModel.empty();
        expect(document.version).toBe(3);
        expect(document.list_sessions).toEqual([]);
        expect(document.list_sleep).toEqual([]);
        expect(document.list_meals).toEqual([]);
    });

    it("leaves the old document as it was and counts revisions", () => {
        const document = sample();
        const next = HealthModel.apply(document, { kind: "update_session", id: "w1", changes: { title: "Upper" } }, NOW);
        expect(HealthModel.session(document, "w1")?.title).toBe("");
        expect(HealthModel.session(next, "w1")?.title).toBe("Upper");
        expect(next.revision).toBe(document.revision + 1);
    });

    it("moves deleted workouts, nights and meals to the trash and restores them", () => {
        let document = HealthModel.apply(sample(), { kind: "delete_sessions", list_ids: ["w1", "w2"], trash_id: "t1" }, NOW);
        document = HealthModel.apply(document, { kind: "delete_sleep", id: "s1", trash_id: "t2" }, NOW);
        document = HealthModel.apply(document, { kind: "delete_meal", id: "m1", trash_id: "t3" }, NOW);
        expect(document.list_sessions.map((kept) => kept.id)).toEqual(["w3", "w4"]);
        expect(HealthModel.sleep(document, "s1")).toBeUndefined();
        expect(HealthModel.meal(document, "m1")).toBeUndefined();
        expect(document.list_trash.map((entry) => entry.id)).toEqual(["t3", "t2", "t1"]);
        for (const trash_id of ["t1", "t2", "t3"]) {
            document = HealthModel.apply(document, { kind: "restore", trash_id }, NOW);
        }
        expect(document.list_sessions).toHaveLength(4);
        expect(HealthModel.sleep(document, "s1")?.duration_min).toBe(450);
        expect(HealthModel.meal(document, "m1")?.list_items).toHaveLength(2);
        expect(document.list_trash).toEqual([]);
    });

    it("refuses an unknown exercise and a bad date", () => {
        expect(() => HealthModel.apply(sample(), { kind: "add_session", session: session("bad", "2026-12-20", [item("9999", sets(1, 5, 50))]) }, NOW)).toThrow(HealthError);
        expect(() => HealthModel.apply(sample(), { kind: "add_session", session: session("bad", "2026-13-40", [item("0025", sets(1, 5, 50))]) }, NOW)).toThrow(HealthError);
    });

    it("names a workout without a title by its body parts", () => {
        const document = sample();
        const first = HealthModel.session(document, "w1");
        if (first === undefined) {
            throw new Error("no w1");
        }
        expect(WorkoutModel.session_title(document, first)).toBe("Chest · Back");
    });

    it("lists a day's meals in the order eaten", () => {
        expect(HealthModel.meals_on(sample(), "2026-12-24").map((kept) => kept.id)).toEqual(["m1", "m2"]);
    });

    it("merges an imported document without doubling what is already there", () => {
        const incoming = sample();
        incoming.list_sessions.push(session("w9", "2026-12-26", [item("0025", sets(1, 5, 60))]));
        const merged = HealthModel.apply(sample(), { kind: "import", document: incoming }, NOW);
        expect(merged.list_sessions.map((kept) => kept.id).sort()).toEqual(["w1", "w2", "w3", "w4", "w9"]);
        expect(merged.list_sleep).toHaveLength(4);
        expect(merged.list_meals).toHaveLength(4);
    });
});

describe("SleepModel", () => {
    it("puts a bedtime later on the clock than waking on the evening before", () => {
        expect(SleepModel.night("2026-12-27", "23:40", "07:10")).toEqual({ bed_at: "2026-12-26T23:40", wake_at: "2026-12-27T07:10" });
        expect(SleepModel.night("2026-12-27", "00:30", "07:10")).toEqual({ bed_at: "2026-12-27T00:30", wake_at: "2026-12-27T07:10" });
    });

    it("keeps one night a day and takes the day from the wake time", () => {
        const document = sample();
        expect(() => HealthModel.apply(document, { kind: "add_sleep", entry: night("dup", "2026-12-21", "22:00", "06:00", 400) }, NOW)).toThrow(/logged already/);
        const moved = HealthModel.apply(document, { kind: "update_sleep", id: "s4", changes: { wake_at: "2026-12-26T07:30", bed_at: "2026-12-25T22:30" } }, NOW);
        expect(HealthModel.sleep(moved, "s4")?.date).toBe("2026-12-26");
    });

    it("refuses time asleep longer than time in bed, a night backwards and a bad quality", () => {
        const document = sample();
        expect(() => HealthModel.apply(document, { kind: "add_sleep", entry: night("long", "2026-12-26", "23:00", "06:00", 480) }, NOW)).toThrow(/longer than/);
        expect(() => HealthModel.apply(document, { kind: "add_sleep", entry: { ...night("back", "2026-12-26", "23:00", "06:00", 300), bed_at: "2026-12-26T08:00" } }, NOW)).toThrow(/not a night/);
        expect(() => HealthModel.apply(document, { kind: "add_sleep", entry: { ...night("q", "2026-12-26", "23:00", "06:00", 300), quality: 7 } }, NOW)).toThrow(/quality/);
    });

    it("keeps a night with only its length", () => {
        const entry = { ...night("short", "2026-12-26", "23:00", "06:00", 420), bed_at: null, wake_at: null };
        const document = HealthModel.apply(sample(), { kind: "add_sleep", entry }, NOW);
        expect(HealthModel.sleep_on(document, "2026-12-26")?.duration_min).toBe(420);
    });
});

describe("FoodModel", () => {
    it("adds up calories, taking them from the macros when a food names only those", () => {
        const totals = FoodModel.totals([food("rice", 260, 5), { name: "eggs", portion: "", kcal: null, protein_g: 19, carbs_g: 1, fat_g: 15 }, food("tea", null, null)]);
        expect(totals.kcal).toBe(260 + 19 * 4 + 1 * 4 + 15 * 9);
        expect(totals.protein_g).toBe(24);
        expect(totals.fat_g).toBe(15);
    });

    it("leaves a total unknown when no food knows it", () => {
        expect(FoodModel.totals([food("tea", null, null)])).toEqual({ kcal: null, protein_g: null, carbs_g: null, fat_g: null });
    });

    it("guesses the meal from the time of day", () => {
        expect(FoodModel.kind_at("07:30")).toBe("breakfast");
        expect(FoodModel.kind_at("12:45")).toBe("lunch");
        expect(FoodModel.kind_at("16:00")).toBe("snack");
        expect(FoodModel.kind_at("19:30")).toBe("dinner");
    });

    it("refuses a meal with no food and negative grams, and drops blank rows", () => {
        expect(() => HealthModel.apply(sample(), { kind: "add_meal", meal: meal("empty", "2026-12-26", []) }, NOW)).toThrow(/at least one food/);
        expect(() => HealthModel.apply(sample(), { kind: "add_meal", meal: meal("neg", "2026-12-26", [food("x", 100, -2)]) }, NOW)).toThrow(HealthError);
        const document = HealthModel.apply(sample(), { kind: "add_meal", meal: meal("blank", "2026-12-26", [food("toast", 160, 6), food("", null, null)]) }, NOW);
        expect(HealthModel.meal(document, "blank")?.list_items).toHaveLength(1);
    });
});

describe("HealthCodec", () => {
    it("reads back the changes it was sent", () => {
        const list_ops = [
            { kind: "add_session" as const, session: session("w9", "2026-12-26", [item("0025", sets(2, 5, 70))]) },
            { kind: "add_sleep" as const, entry: night("s9", "2026-12-26", "23:00", "07:00", 420) },
            { kind: "update_meal" as const, id: "m1", changes: { time: null, list_items: [food("rice", 260, 5)] } },
        ];
        for (const op of list_ops) {
            expect(HealthCodec.op(JSON.parse(JSON.stringify(op)))).toEqual(op);
        }
    });

    it("refuses a set with a negative weight and a meal of no known kind", () => {
        expect(() => HealthCodec.work_set({ reps: 5, weight_kg: -3, rir: null, kind: "work", duration_min: null, distance_km: null })).toThrow(HealthError);
        expect(() => HealthCodec.meal({ ...meal("m", "2026-12-26", []), kind: "brunch" })).toThrow(HealthError);
    });
});
