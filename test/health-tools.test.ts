import { InvalidParamsError } from "@rollrook-ai/sdk";
import type { JsonObject, ToolResult } from "@rollrook-ai/sdk";
import { beforeEach, describe, expect, it } from "vitest";
import manifest from "../rollrook-plugin.json";
import type { BodyProfile } from "../src/body-scores.js";
import { HealthError } from "../src/health-error.js";
import type { HealthDocument, HealthOp } from "../src/health-model.js";
import { HealthModel } from "../src/health-model.js";
import type { HealthGoals } from "../src/health-sync.js";
import type { HealthRepository } from "../src/health-tools.js";
import { HealthTools } from "../src/health-tools.js";
import type { WeightUnit } from "../src/weight.js";
import { NOW, sample } from "./fixtures.js";

class MemoryRepository implements HealthRepository {
    current: HealthDocument;
    current_goals: HealthGoals = { sleep_min: 480, workouts_per_week: 3, kcal: null, protein_g: null };

    constructor(document: HealthDocument) {
        this.current = document;
    }

    document(): HealthDocument {
        return this.current;
    }

    async apply(op: HealthOp): Promise<HealthDocument> {
        this.current = HealthModel.apply(this.current, op, NOW);
        return this.current;
    }

    now(): Date {
        return NOW;
    }

    weight_unit(): WeightUnit {
        return "kg";
    }

    goals(): HealthGoals {
        return this.current_goals;
    }

    profile(): BodyProfile {
        return { height_cm: 178, age_years: 32, sex: "male", weight_kg: 75 };
    }

    async save_goals(goals: HealthGoals): Promise<HealthGoals> {
        this.current_goals = { ...goals };
        return this.current_goals;
    }
}

let repository = new MemoryRepository(sample());
let tools = new HealthTools(repository);

const undo = async (result: ToolResult): Promise<ToolResult> => {
    if (result.undo === undefined) {
        throw new Error("no undo");
    }
    return tools.run(result.undo.tool, result.undo.input);
};

const records = (value: unknown): JsonObject[] => {
    if (!Array.isArray(value)) {
        throw new Error("not a list");
    }
    return value.filter((entry): entry is JsonObject => typeof entry === "object" && entry !== null && !Array.isArray(entry));
};

const record = (value: unknown): JsonObject => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error("not an object");
    }
    return value as JsonObject;
};

beforeEach(() => {
    repository = new MemoryRepository(sample());
    tools = new HealthTools(repository);
});

describe("the manifest", () => {
    it("declares exactly the tools, asks before the deletions and has only a page", () => {
        const list_declared = manifest.contributes.raven.tools;
        expect(list_declared.map((tool) => tool.name)).toEqual(HealthTools.LIST_TOOLS);
        expect(list_declared.filter((tool) => "confirm" in tool && tool.confirm === true).map((tool) => tool.name)).toEqual(HealthTools.LIST_CONFIRMED_TOOLS);
        expect(manifest.id).toBe("rollrook.health");
        expect(manifest.views.map((view) => view.slot)).toEqual(["sidebar", "background"]);
        expect(manifest.permissions).toEqual(["raven"]);
        for (const tool of list_declared) {
            expect(tool.name).toMatch(/^[a-z][a-z0-9_]{0,31}$/);
        }
    });
});

describe("log_workout", () => {
    it("logs Chinese names and notation into today's workout, and compares with last time", async () => {
        const result = await tools.run("log_workout", {
            title: "胸",
            duration_min: 70,
            exercises: [
                { exercise: "卧推", notation: "85kg 3x5" },
                { exercise: "引体向上", sets: [{ reps: 10 }, { reps: 9 }] },
            ],
        });
        const workout = record(result["workout"]);
        expect(workout["date"]).toBe("2026-12-27");
        expect(workout["title"]).toBe("胸");
        expect(result["was_added_to_existing"]).toBe(false);
        const list_exercises = records(workout["exercises"]);
        expect(list_exercises[0]?.["exercise_id"]).toBe("0025");
        expect(record(list_exercises[0]?.["against_last_time"])["direction"]).toBe("up");
        expect(records(workout["records"]).some((entry) => entry["metric"] === "weight" && entry["value"] === 85)).toBe(true);
        expect(repository.current.list_sessions.at(-1)?.source).toBe("assistant");
        await undo(result);
        expect(repository.current.list_sessions).toHaveLength(4);
    });

    it("adds to the day's workout, and undoes back to what it had", async () => {
        const result = await tools.run("log_workout", { date: "2026-12-24", exercises: [{ exercise: "0025", notation: "60kg 2x10" }] });
        expect(result["was_added_to_existing"]).toBe(true);
        expect(repository.current.list_sessions).toHaveLength(4);
        expect(HealthModel.session(repository.current, "w4")?.list_exercises.map((entry) => entry.exercise_id)).toEqual(["0043", "0025"]);
        await undo(result);
        expect(HealthModel.session(repository.current, "w4")?.list_exercises.map((entry) => entry.exercise_id)).toEqual(["0043"]);
        await tools.run("log_workout", { date: "2026-12-24", new_workout: true, exercises: [{ exercise: "0025", notation: "60kg 2x10" }] });
        expect(repository.current.list_sessions).toHaveLength(5);
    });

    it("logs cardio by time and distance, from sets or notation, and returns it with its pace", async () => {
        const result = await tools.run("log_workout", {
            exercises: [
                { exercise: "0685", sets: [{ duration_min: 28, distance_km: 5 }] },
                { exercise: "0798", notation: "骑车 45 分钟" },
            ],
        });
        const list_exercises = records(record(result["workout"])["exercises"]);
        expect(list_exercises[0]?.["summary"]).toBe("5 km in 28 min");
        expect(records(list_exercises[0]?.["sets"])[0]).toEqual({ weight_kg: null, duration_min: 28, distance_km: 5, pace: "5:36 /km" });
        expect(list_exercises[1]?.["summary"]).toBe("45 min");
        const kept = repository.current.list_sessions.at(-1)?.list_exercises[1]?.list_sets[0];
        expect(kept?.duration_min).toBe(45);
        expect(kept?.reps).toBe(0);
        await expect(tools.run("log_workout", { exercises: [{ exercise: "0025", sets: [{ weight: 60 }] }] })).rejects.toThrow(InvalidParamsError);
        const summary = await tools.run("training_summary", { period: "week" });
        expect(summary["cardio_minutes"]).toBe(73);
        expect(summary["distance_km"]).toBe(5);
    });

    it("converts pounds", async () => {
        await tools.run("log_workout", { unit: "lb", exercises: [{ exercise: "0025", sets: [{ reps: 5, weight: 185 }] }] });
        expect(repository.current.list_sessions.at(-1)?.list_exercises[0]?.list_sets[0]?.weight_kg).toBeCloseTo(83.91, 1);
    });

    it("asks for the one meant when a name is ambiguous, and refuses no exercises", async () => {
        await expect(tools.run("log_workout", { exercises: [{ exercise: "哑铃推", notation: "3x10 20" }] })).rejects.toThrow(HealthError);
        await expect(tools.run("log_workout", {})).rejects.toThrow(InvalidParamsError);
    });
});

describe("update_workout", () => {
    it("adds and removes exercises, and undoes to what it was", async () => {
        const result = await tools.run("update_workout", { id: "w3", add_exercises: [{ exercise: "弯举", notation: "3x12 12" }], note: "late" });
        expect(HealthModel.session(repository.current, "w3")?.list_exercises.map((entry) => entry.exercise_id)).toEqual(["0025", "0294"]);
        await tools.run("update_workout", { id: "w3", remove_exercises: ["卧推"] });
        expect(HealthModel.session(repository.current, "w3")?.list_exercises.map((entry) => entry.exercise_id)).toEqual(["0294"]);
        await undo(result);
        const restored = HealthModel.session(repository.current, "w3");
        expect(restored?.list_exercises.map((entry) => entry.exercise_id)).toEqual(["0025"]);
        expect(restored?.list_exercises[0]?.list_sets[0]?.weight_kg).toBe(82.5);
        expect(restored?.note).toBe("");
    });
});

describe("workout questions", () => {
    it("sums a week beside the one before", async () => {
        const result = await tools.run("training_summary", { period: "week" });
        expect(result["from"]).toBe("2026-12-21");
        expect(result["to"]).toBe("2026-12-27");
        expect(result["workouts"]).toBe(2);
        expect(record(result["previous"])["workouts"]).toBe(1);
        expect(result["week_streak"]).toBe(3);
    });

    it("gives one exercise's history and bests, and the records lately", async () => {
        const history = await tools.run("exercise_history", { exercise: "bench press" });
        expect(history["times_done"]).toBe(3);
        expect(records(history["history"])[0]?.["date"]).toBe("2026-12-21");
        const bests = await tools.run("personal_records", { exercise: "卧推" });
        expect(records(bests["recent_records"]).every((entry) => entry["date"] === "2026-12-14")).toBe(true);
    });

    it("finds workouts by exercise", async () => {
        const result = await tools.run("list_workouts", { exercise: "pull-up" });
        expect(records(result["workouts"]).map((entry) => entry["id"])).toEqual(["w2", "w1"]);
    });
});

describe("sleep", () => {
    it("logs a night from times of day, putting bed on the evening before", async () => {
        const result = await tools.run("log_sleep", { date: "2026-12-26", bed_at: "23:40", wake_at: "07:10", quality: 4 });
        const night = record(result["night"]);
        expect(night["bed_at"]).toBe("2026-12-25T23:40");
        expect(night["duration_min"]).toBe(450);
        expect(night["against_goal_min"]).toBe(-30);
        await undo(result);
        expect(HealthModel.sleep_on(repository.current, "2026-12-26")).toBeUndefined();
    });

    it("changes the day's night when logged again, and undoes the change", async () => {
        const result = await tools.run("log_sleep", { date: "2026-12-27", hours: 7.5, note: "woke once" });
        expect(repository.current.list_sleep).toHaveLength(4);
        expect(HealthModel.sleep_on(repository.current, "2026-12-27")?.duration_min).toBe(450);
        expect(HealthModel.sleep_on(repository.current, "2026-12-27")?.bed_at).toBe("2026-12-26T22:30");
        await undo(result);
        expect(HealthModel.sleep_on(repository.current, "2026-12-27")?.duration_min).toBe(510);
        expect(HealthModel.sleep_on(repository.current, "2026-12-27")?.note).toBe("");
    });

    it("moves the time asleep with new times, and refuses a night without its length", async () => {
        await tools.run("update_sleep", { date: "2026-12-22", bed_at: "22:00" });
        expect(HealthModel.sleep(repository.current, "s2")?.duration_min).toBe(540);
        await expect(tools.run("log_sleep", { date: "2026-12-20", quality: 3 })).rejects.toThrow(InvalidParamsError);
    });

    it("previews, deletes by day and restores", async () => {
        expect(tools.preview("delete_sleep", { date: "2026-12-24" }).summary).toBe("Delete the night up to 24 Dec (6h).");
        const result = await tools.run("delete_sleep", { date: "2026-12-24" });
        expect(repository.current.list_sleep).toHaveLength(3);
        await undo(result);
        expect(repository.current.list_sleep).toHaveLength(4);
    });

    it("sums the week's sleep", async () => {
        const result = await tools.run("sleep_summary", {});
        expect(result["nights"]).toBe(4);
        expect(result["avg_duration_min"]).toBe(435);
        expect(records(result["by_night"])).toHaveLength(4);
    });
});

describe("food", () => {
    it("logs a meal, guessing its kind from the time, with the day's totals", async () => {
        const result = await tools.run("log_meal", { time: "08:00", items: [{ name: "oats", portion: "1 bowl", kcal: 380, protein_g: 12 }] });
        expect(record(result["meal"])["kind"]).toBe("breakfast");
        expect(record(result["day"])["kcal"]).toBe(940);
        await undo(result);
        expect(repository.current.list_meals).toHaveLength(4);
    });

    it("adds and removes foods by name, and undoes to what it was", async () => {
        const result = await tools.run("update_meal", { id: "m1", remove_items: ["Tea"], add_items: [{ name: "soup", kcal: 80 }] });
        expect(HealthModel.meal(repository.current, "m1")?.list_items.map((entry) => entry.name)).toEqual(["chicken rice", "soup"]);
        await undo(result);
        expect(HealthModel.meal(repository.current, "m1")?.list_items.map((entry) => entry.name)).toEqual(["chicken rice", "tea"]);
        await expect(tools.run("update_meal", { id: "m1", remove_items: ["cake"] })).rejects.toThrow(HealthError);
    });

    it("previews, deletes and restores a meal", async () => {
        expect(tools.preview("delete_meal", { id: "m2" }).summary).toBe("Delete dinner on 24 Dec: steak (700 kcal).");
        const result = await tools.run("delete_meal", { id: "m2" });
        expect(HealthModel.meal(repository.current, "m2")).toBeUndefined();
        await undo(result);
        expect(HealthModel.meal(repository.current, "m2")).toBeDefined();
    });

    it("averages the week's days against the goals", async () => {
        repository.current_goals = { ...repository.current_goals, kcal: 1300, protein_g: 90 };
        const result = await tools.run("nutrition_summary", {});
        expect(result["days_logged"]).toBe(3);
        expect(result["days_on_protein_goal"]).toBe(1);
        expect(records(result["by_day"])).toHaveLength(3);
    });
});

describe("across health", () => {
    it("sets goals and undoes them", async () => {
        const result = await tools.run("set_goals", { sleep_hours: 7.5, protein_g: 130 });
        expect(repository.current_goals).toEqual({ sleep_min: 450, workouts_per_week: 3, kcal: null, protein_g: 130 });
        await undo(result);
        expect(repository.current_goals).toEqual({ sleep_min: 480, workouts_per_week: 3, kcal: null, protein_g: null });
        await expect(tools.run("set_goals", { workouts_per_week: 2.5 })).rejects.toThrow(InvalidParamsError);
    });

    it("gives the recent weeks with the goals", async () => {
        const result = await tools.run("overview", {});
        expect(record(result["goals"])["sleep_min"]).toBe(480);
        expect(record(result["training"])["workouts_7d"]).toBe(2);
        expect(record(result["sleep"])["avg_min_before_training_28d"]).toBe(405);
    });

    it("scores the body for a day, with each region's contributors, and refuses a day to come", async () => {
        const result = await tools.run("body_scores", { date: "2026-12-24" });
        expect(result["date"]).toBe("2026-12-24");
        expect(result["is_in_progress"]).toBe(false);
        expect(typeof result["overall"]).toBe("number");
        const list_regions = records(result["regions"]);
        expect(list_regions.map((region: JsonObject) => region["region"])).toEqual(["head", "torso", "heart", "abdomen", "arms", "legs"]);
        const heart = list_regions.find((region: JsonObject) => region["region"] === "heart");
        expect(heart?.["is_estimated"]).toBe(true);
        const abdomen = list_regions.find((region: JsonObject) => region["region"] === "abdomen");
        const protein = records(abdomen?.["contributors"]).find((contributor: JsonObject) => contributor["key"] === "protein");
        expect(protein?.["value"]).toBe("96 of 120 g");
        expect(record((await tools.run("body_scores", {}))["profile"])["weight_kg"]).toBe(75);
        expect((await tools.run("body_scores", {}))["is_in_progress"]).toBe(true);
        await expect(tools.run("body_scores", { date: "2026-12-28" })).rejects.toThrow(InvalidParamsError);
    });

    it("refuses a tool it does not have and a preview for a tool that needs none", async () => {
        await expect(tools.run("log_template", {})).rejects.toThrow(InvalidParamsError);
        expect(() => tools.preview("log_meal", {})).toThrow(InvalidParamsError);
    });
});
