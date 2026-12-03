import { InvalidParamsError } from "@rollrook-ai/sdk";
import type { JsonObject, ToolResult } from "@rollrook-ai/sdk";
import { beforeEach, describe, expect, it } from "vitest";
import manifest from "../rollrook-plugin.json";
import type { WeightUnit } from "../src/weight.js";
import { WorkoutError } from "../src/workout-error.js";
import type { WorkoutDocument, WorkoutOp } from "../src/workout-model.js";
import { WorkoutModel } from "../src/workout-model.js";
import type { WorkoutRepository } from "../src/workout-tools.js";
import { WorkoutTools } from "../src/workout-tools.js";
import { NOW, sample } from "./fixtures.js";

class MemoryRepository implements WorkoutRepository {
    current: WorkoutDocument;

    constructor(document: WorkoutDocument) {
        this.current = document;
    }

    document(): WorkoutDocument {
        return this.current;
    }

    async apply(op: WorkoutOp): Promise<WorkoutDocument> {
        this.current = WorkoutModel.apply(this.current, op, NOW);
        return this.current;
    }

    now(): Date {
        return NOW;
    }

    weight_unit(): WeightUnit {
        return "kg";
    }
}

let repository = new MemoryRepository(sample());
let tools = new WorkoutTools(repository);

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
    tools = new WorkoutTools(repository);
});

describe("the manifest", () => {
    it("declares exactly the tools, and asks before the deletions", () => {
        const list_declared = manifest.contributes.raven.tools;
        expect(list_declared.map((tool) => tool.name)).toEqual(WorkoutTools.LIST_TOOLS);
        expect(list_declared.filter((tool) => "confirm" in tool && tool.confirm === true).map((tool) => tool.name)).toEqual(WorkoutTools.LIST_CONFIRMED_TOOLS);
        expect(manifest.permissions).toEqual(["raven"]);
    });
});

describe("log_workout", () => {
    it("logs Chinese names and notation, and compares with last time", async () => {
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
        const list_exercises = records(workout["exercises"]);
        expect(list_exercises[0]?.["exercise_id"]).toBe("0025");
        expect(record(list_exercises[0]?.["against_last_time"])["direction"]).toBe("up");
        expect(records(workout["records"]).some((entry) => entry["metric"] === "weight" && entry["value"] === 85)).toBe(true);
        expect(repository.current.list_sessions.at(-1)?.source).toBe("assistant");
        await undo(result);
        expect(repository.current.list_sessions).toHaveLength(4);
    });

    it("converts pounds and logs a template as planned", async () => {
        await tools.run("log_workout", { unit: "lb", exercises: [{ exercise: "0025", sets: [{ reps: 5, weight: 185 }] }] });
        expect(repository.current.list_sessions.at(-1)?.list_exercises[0]?.list_sets[0]?.weight_kg).toBeCloseTo(83.91, 1);
        const result = await tools.run("log_workout", { template: "legs", date: "2026-12-26" });
        const workout = record(result["workout"]);
        expect(workout["template"]).toBe("Legs");
        expect(records(workout["exercises"])).toHaveLength(5);
    });

    it("asks for the one meant when a name is ambiguous, and refuses no exercises", async () => {
        await expect(tools.run("log_workout", { exercises: [{ exercise: "哑铃推", notation: "3x10 20" }] })).rejects.toThrow(WorkoutError);
        await expect(tools.run("log_workout", {})).rejects.toThrow(InvalidParamsError);
    });
});

describe("update_workout", () => {
    it("adds and removes exercises, and undoes to what it was", async () => {
        const result = await tools.run("update_workout", { id: "w3", add_exercises: [{ exercise: "弯举", notation: "3x12 12" }], note: "late" });
        expect(repository.current.list_sessions.find((kept) => kept.id === "w3")?.list_exercises.map((entry) => entry.exercise_id)).toEqual(["0025", "0294"]);
        await tools.run("update_workout", { id: "w3", remove_exercises: ["卧推"] });
        expect(repository.current.list_sessions.find((kept) => kept.id === "w3")?.list_exercises.map((entry) => entry.exercise_id)).toEqual(["0294"]);
        await undo(result);
        const restored = repository.current.list_sessions.find((kept) => kept.id === "w3");
        expect(restored?.list_exercises.map((entry) => entry.exercise_id)).toEqual(["0025"]);
        expect(restored?.list_exercises[0]?.list_sets[0]?.weight_kg).toBe(82.5);
        expect(restored?.note).toBe("");
    });
});

describe("deleting", () => {
    it("previews, deletes to the trash and restores", async () => {
        expect(tools.preview("delete_workout", { id: "w2" }).summary).toContain("Dec");
        const result = await tools.run("delete_workout", { ids: ["w1", "w2"] });
        expect(repository.current.list_sessions).toHaveLength(2);
        await undo(result);
        expect(repository.current.list_sessions).toHaveLength(4);
    });

    it("deletes a template by name and brings it back", async () => {
        expect(tools.preview("delete_template", { template: "Pull" }).summary).toBe("Delete the template Pull.");
        const result = await tools.run("delete_template", { template: "Pull" });
        expect(repository.current.list_templates.some((template) => template.name === "Pull")).toBe(false);
        await undo(result);
        expect(repository.current.list_templates.some((template) => template.name === "Pull")).toBe(true);
    });
});

describe("questions", () => {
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

describe("templates and measurements", () => {
    it("saves a template from a workout and undoes it", async () => {
        const result = await tools.run("save_template", { name: "Bench day", from_workout: "w2" });
        const template = record(result["template"]);
        expect(records(template["exercises"]).map((entry) => entry["weight_kg"])).toEqual([82.5, null]);
        await undo(result);
        expect(repository.current.list_templates.some((kept) => kept.name === "Bench day")).toBe(false);
    });

    it("keeps one measurement a day, changing only the numbers given", async () => {
        await tools.run("log_measurement", { weight: 72.4, waist_cm: 80 });
        const second = await tools.run("log_measurement", { weight: 72.1 });
        expect(repository.current.list_measurements).toHaveLength(1);
        expect(repository.current.list_measurements[0]?.waist_cm).toBe(80);
        await undo(second);
        expect(repository.current.list_measurements[0]?.weight_kg).toBe(72.4);
    });
});

describe("measurement undo", () => {
    it("clears a number the undone entry added", async () => {
        await tools.run("log_measurement", { weight: 72.4 });
        const second = await tools.run("log_measurement", { waist_cm: 80 });
        await undo(second);
        expect(repository.current.list_measurements[0]?.waist_cm).toBeNull();
        expect(repository.current.list_measurements[0]?.weight_kg).toBe(72.4);
    });
});
