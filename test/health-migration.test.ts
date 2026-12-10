import { describe, expect, it } from "vitest";
import { HealthError } from "../src/health-error.js";
import { HealthMigration, NewerVersionError } from "../src/health-migration.js";
import { HealthModel } from "../src/health-model.js";
import { sample } from "./fixtures.js";

/** A workout.json as the Workout plugin 1.0.0 wrote it: a template, a workout started from it, a measurement and three deletions. */
const WORKOUT_FILE = {
    version: 1,
    revision: 41,
    list_sessions: [{
        id: "workout-a",
        date: "2026-11-30",
        started_at: "18:40",
        title: "Push",
        duration_min: 62,
        note: "",
        template_id: "template-push",
        list_exercises: [{ id: "item-a", exercise_id: "0025", note: "", list_sets: [{ reps: 5, weight_kg: 80, rir: null, kind: "work", duration_min: null, distance_km: null }] }],
        source: "assistant",
        created_at: "2026-11-30T10:40:00.000Z",
        updated_at: "2026-11-30T10:40:00.000Z",
    }],
    list_templates: [{ id: "template-push", name: "Push", note: "", color: "#8b7cf6", list_items: [], created_at: "x", updated_at: "x" }],
    list_exercises: [{ id: "custom-1", name: "sandbag carry", body_part: "upper legs", equipment: "sandbag", target: "glutes" }],
    list_measurements: [{ id: "measurement-1", date: "2026-11-30", weight_kg: 72.4, body_fat_pct: null, waist_cm: 80, chest_cm: null, arm_cm: null, thigh_cm: null, note: "" }],
    list_trash: [
        { id: "trash-template", deleted_at: "x", list_sessions: [], list_templates: [{ id: "template-old" }], list_measurements: [] },
        { id: "trash-measurement", deleted_at: "x", list_sessions: [], list_templates: [], list_measurements: [{ id: "m-old" }] },
        {
            id: "trash-workout",
            deleted_at: "2026-12-01T00:00:00.000Z",
            list_sessions: [{
                id: "workout-gone",
                date: "2026-11-28",
                started_at: null,
                title: "",
                duration_min: null,
                note: "",
                template_id: null,
                list_exercises: [],
                source: "manual",
                created_at: "2026-11-28T10:00:00.000Z",
                updated_at: "2026-11-28T10:00:00.000Z",
            }],
            list_templates: [],
            list_measurements: [],
        },
    ],
};

describe("HealthMigration", () => {
    it("carries the Workout plugin's workouts, exercises and measurements over and drops its templates", () => {
        const migrated = HealthMigration.upgrade(structuredClone(WORKOUT_FILE));
        expect(migrated.is_upgraded).toBe(true);
        const document = migrated.document;
        expect(document.version).toBe(HealthModel.VERSION);
        expect(document.revision).toBe(41);
        expect(document.list_sessions).toHaveLength(1);
        expect(document.list_sessions[0]?.title).toBe("Push");
        expect(document.list_sessions[0]).not.toHaveProperty("template_id");
        expect(document).not.toHaveProperty("list_templates");
        expect(document.list_exercises[0]?.id).toBe("custom-1");
        expect(document.list_measurements[0]?.weight_kg).toBe(72.4);
        expect(document.list_sleep).toEqual([]);
        expect(document.list_meals).toEqual([]);
        expect(document.list_trash.map((entry) => entry.id)).toEqual(["trash-workout"]);
        expect(HealthModel.apply(document, { kind: "restore", trash_id: "trash-workout" }, new Date()).list_sessions).toHaveLength(2);
    });

    it("brings an unversioned workout file all the way up", () => {
        const migrated = HealthMigration.upgrade({
            list_sessions: [{ id: "old", date: "2026-10-01", list_exercises: [{ exercise_id: "0025", list_sets: [{ reps: 5, weight_kg: 60 }] }] }],
        });
        expect(migrated.document.version).toBe(HealthModel.VERSION);
        const old = migrated.document.list_sessions[0];
        expect(old?.list_exercises[0]?.list_sets[0]).toEqual({ reps: 5, weight_kg: 60, rir: null, kind: "work", duration_min: null, distance_km: null });
        expect(old?.source).toBe("manual");
    });

    it("gives every set of a format 2 file a duration and a distance, in the trash too", () => {
        const set = { reps: 5, weight_kg: 80, rir: null, kind: "work" };
        const workout = {
            id: "w-old",
            date: "2026-12-01",
            started_at: null,
            title: "",
            duration_min: 40,
            note: "",
            list_exercises: [{ id: "i-old", exercise_id: "0025", note: "", list_sets: [set, { ...set, kind: "warmup" }] }],
            source: "manual",
            created_at: "2026-12-01T10:00:00.000Z",
            updated_at: "2026-12-01T10:00:00.000Z",
        };
        const migrated = HealthMigration.upgrade({
            version: 2,
            revision: 7,
            list_sessions: [workout],
            list_exercises: [],
            list_sleep: [],
            list_meals: [],
            list_measurements: [],
            list_trash: [{ id: "trash-a", deleted_at: "2026-12-02T00:00:00.000Z", list_sessions: [{ ...workout, id: "w-gone" }], list_sleep: [], list_meals: [] }],
        });
        expect(migrated.is_upgraded).toBe(true);
        expect(migrated.document.version).toBe(3);
        expect(migrated.document.revision).toBe(7);
        expect(migrated.document.list_sessions[0]?.list_exercises[0]?.list_sets).toEqual([
            { reps: 5, weight_kg: 80, rir: null, kind: "work", duration_min: null, distance_km: null },
            { reps: 5, weight_kg: 80, rir: null, kind: "warmup", duration_min: null, distance_km: null },
        ]);
        expect(migrated.document.list_trash[0]?.list_sessions[0]?.list_exercises[0]?.list_sets[0]?.duration_min).toBeNull();
    });

    it("reads a current file as it is", () => {
        const document = sample();
        const migrated = HealthMigration.upgrade(JSON.parse(JSON.stringify(document)));
        expect(migrated.is_upgraded).toBe(false);
        expect(migrated.document).toEqual(document);
    });

    it("refuses a file from a newer plugin, and one that is not a document", () => {
        expect(() => HealthMigration.upgrade({ ...sample(), version: HealthModel.VERSION + 1 })).toThrow(NewerVersionError);
        expect(() => HealthMigration.upgrade([1, 2])).toThrow(HealthError);
        expect(() => HealthMigration.upgrade({ version: "one" })).toThrow(HealthError);
        expect(() => HealthMigration.upgrade({ version: 2, list_sessions: [{ id: 3 }] })).toThrow(HealthError);
    });
});
