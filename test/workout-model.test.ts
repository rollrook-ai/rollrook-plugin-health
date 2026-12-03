import { describe, expect, it } from "vitest";
import { WorkoutCodec } from "../src/workout-codec.js";
import { WorkoutError } from "../src/workout-error.js";
import { NewerVersionError, WorkoutMigration } from "../src/workout-migration.js";
import { WorkoutModel } from "../src/workout-model.js";
import { item, NOW, sample, session, sets } from "./fixtures.js";

describe("WorkoutModel", () => {
    it("starts a new user with the four seed templates", () => {
        const document = WorkoutModel.initial(NOW);
        expect(document.list_templates.map((template) => template.name)).toEqual(["Push", "Pull", "Legs", "Full body"]);
        expect(document.list_sessions).toEqual([]);
    });

    it("leaves the old document as it was and counts revisions", () => {
        const document = sample();
        const next = WorkoutModel.apply(document, { kind: "update_session", id: "w1", changes: { title: "Upper" } }, NOW);
        expect(WorkoutModel.session(document, "w1")?.title).toBe("");
        expect(WorkoutModel.session(next, "w1")?.title).toBe("Upper");
        expect(next.revision).toBe(document.revision + 1);
    });

    it("moves deleted workouts to the trash and restores them", () => {
        const deleted = WorkoutModel.apply(sample(), { kind: "delete_sessions", list_ids: ["w1", "w2"], trash_id: "t1" }, NOW);
        expect(deleted.list_sessions.map((kept) => kept.id)).toEqual(["w3", "w4"]);
        expect(deleted.list_trash[0]?.list_sessions).toHaveLength(2);
        const restored = WorkoutModel.apply(deleted, { kind: "restore", trash_id: "t1" }, NOW);
        expect(restored.list_sessions.map((kept) => kept.id).sort()).toEqual(["w1", "w2", "w3", "w4"]);
        expect(restored.list_trash).toEqual([]);
    });

    it("refuses an unknown exercise, a bad date and a duplicate template name", () => {
        expect(() => WorkoutModel.apply(sample(), { kind: "add_session", session: session("bad", "2026-12-20", [item("9999", sets(1, 5, 50))]) }, NOW)).toThrow(WorkoutError);
        expect(() => WorkoutModel.apply(sample(), { kind: "add_session", session: session("bad", "2026-13-40", [item("0025", sets(1, 5, 50))]) }, NOW)).toThrow(WorkoutError);
        const seed = WorkoutModel.initial(NOW).list_templates[0];
        if (seed === undefined) {
            throw new Error("no seed");
        }
        expect(() => WorkoutModel.apply(sample(), { kind: "add_template", template: { ...seed, id: "copy" } }, NOW)).toThrow(WorkoutError);
    });

    it("names a workout without a title by its body parts", () => {
        const document = sample();
        const first = WorkoutModel.session(document, "w1");
        if (first === undefined) {
            throw new Error("no w1");
        }
        expect(WorkoutModel.session_title(document, first)).toBe("Chest · Back");
    });

    it("clears a template link that no longer exists when a template is deleted", () => {
        const document = WorkoutModel.apply(sample(), { kind: "delete_template", id: "template-push", trash_id: "t2" }, NOW);
        expect(WorkoutModel.template(document, "template-push")).toBeUndefined();
        expect(document.list_trash[0]?.list_templates[0]?.name).toBe("Push");
    });
});

describe("WorkoutMigration", () => {
    it("brings an unversioned file up to the current format", () => {
        const migrated = WorkoutMigration.upgrade({
            list_sessions: [{ id: "old", date: "2026-10-01", list_exercises: [{ exercise_id: "0025", list_sets: [{ reps: 5, weight_kg: 60 }] }] }],
        });
        expect(migrated.is_upgraded).toBe(true);
        expect(migrated.document.version).toBe(WorkoutModel.VERSION);
        const old = migrated.document.list_sessions[0];
        expect(old?.list_exercises[0]?.list_sets[0]).toEqual({ reps: 5, weight_kg: 60, rir: null, kind: "work" });
        expect(old?.source).toBe("manual");
        expect(migrated.document.list_trash).toEqual([]);
    });

    it("reads a current file as it is", () => {
        const document = sample();
        const migrated = WorkoutMigration.upgrade(JSON.parse(JSON.stringify(document)));
        expect(migrated.is_upgraded).toBe(false);
        expect(migrated.document).toEqual(document);
    });

    it("refuses a file from a newer plugin", () => {
        expect(() => WorkoutMigration.upgrade({ ...sample(), version: WorkoutModel.VERSION + 1 })).toThrow(NewerVersionError);
    });

    it("refuses a file that is not a workout document", () => {
        expect(() => WorkoutMigration.upgrade([1, 2])).toThrow(WorkoutError);
        expect(() => WorkoutMigration.upgrade({ version: "one" })).toThrow(WorkoutError);
        expect(() => WorkoutMigration.upgrade({ version: 1, list_sessions: [{ id: 3 }] })).toThrow(WorkoutError);
    });
});

describe("WorkoutCodec", () => {
    it("reads back an op it was sent", () => {
        const op = { kind: "add_session" as const, session: session("w9", "2026-12-26", [item("0025", sets(2, 5, 70))]) };
        expect(WorkoutCodec.op(JSON.parse(JSON.stringify(op)))).toEqual(op);
    });

    it("refuses a set with a negative weight", () => {
        expect(() => WorkoutCodec.work_set({ reps: 5, weight_kg: -3, rir: null, kind: "work" })).toThrow(WorkoutError);
    });
});
