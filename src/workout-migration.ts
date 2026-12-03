import { Wire } from "@rollrook-ai/sdk";
import { WorkoutCodec } from "./workout-codec.js";
import { WorkoutError } from "./workout-error.js";
import type { WorkoutDocument } from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";

/** The file was written by a newer version of the plugin, which this one must not overwrite. */
export class NewerVersionError extends WorkoutError {
    /**
     * @param version - the file's version
     */
    constructor(version: number) {
        super(`the workout data is from a newer version of the plugin (format ${version}); update the plugin to change it`);
        this.name = "NewerVersionError";
    }
}

/** A document read from the file, and whether it had to be brought up to the current format. */
export interface MigratedDocument {
    document: WorkoutDocument;
    is_upgraded: boolean;
}

/**
 * Brings a kept document up to the current format, one version at a time,
 * before it is read: each step takes the raw JSON of one version to the
 * next. A file from a newer plugin is refused rather than rewritten.
 */
export class WorkoutMigration {
    /** Each step, by the version it upgrades from. */
    private static readonly MAP_STEPS: ReadonlyMap<number, (raw: Record<string, unknown>) => Record<string, unknown>> = new Map([
        [0, (raw: Record<string, unknown>) => WorkoutMigration.from_unversioned(raw)],
    ]);

    /**
     * @param raw - the parsed file
     * @returns the document in the current format
     * @throws NewerVersionError for a file from a newer plugin, WorkoutError for one that is not a workout document
     */
    static upgrade(raw: unknown): MigratedDocument {
        if (!Wire.is_record(raw)) {
            throw new WorkoutError("the workout file is not an object");
        }
        let current: Record<string, unknown> = raw;
        let version = WorkoutMigration.version_of(current);
        if (version > WorkoutModel.VERSION) {
            throw new NewerVersionError(version);
        }
        const is_upgraded = version < WorkoutModel.VERSION;
        while (version < WorkoutModel.VERSION) {
            const step = WorkoutMigration.MAP_STEPS.get(version);
            if (step === undefined) {
                throw new WorkoutError(`there is no way from format ${version} to ${version + 1}`);
            }
            current = step(structuredClone(current));
            version += 1;
            current["version"] = version;
        }
        return { document: WorkoutCodec.document(current), is_upgraded };
    }

    private static version_of(raw: Record<string, unknown>): number {
        const version = raw["version"];
        if (version === undefined) {
            return 0;
        }
        if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
            throw new WorkoutError(`${String(version)} is not a format version`);
        }
        return version;
    }

    /** A document written by hand or by an early build: no version, lists and fields left out. */
    private static from_unversioned(raw: Record<string, unknown>): Record<string, unknown> {
        const list_sessions = Array.isArray(raw["list_sessions"]) ? raw["list_sessions"] : [];
        const stamp = new Date(0).toISOString();
        return {
            revision: typeof raw["revision"] === "number" ? raw["revision"] : 0,
            list_sessions: list_sessions.filter(Wire.is_record).map((session: Record<string, unknown>) => ({
                started_at: null,
                title: "",
                duration_min: null,
                note: "",
                template_id: null,
                source: "manual",
                created_at: stamp,
                ...session,
                updated_at: session["updated_at"] ?? session["created_at"] ?? stamp,
                list_exercises: (Array.isArray(session["list_exercises"]) ? session["list_exercises"] : []).filter(Wire.is_record).map((item: Record<string, unknown>, index: number) => ({
                    id: `${String(session["id"])}-${index}`,
                    note: "",
                    ...item,
                    list_sets: (Array.isArray(item["list_sets"]) ? item["list_sets"] : []).filter(Wire.is_record).map((set: Record<string, unknown>) => ({
                        weight_kg: null,
                        rir: null,
                        kind: "work",
                        ...set,
                    })),
                })),
            })),
            list_templates: Array.isArray(raw["list_templates"]) ? raw["list_templates"] : [],
            list_exercises: Array.isArray(raw["list_exercises"]) ? raw["list_exercises"] : [],
            list_measurements: Array.isArray(raw["list_measurements"]) ? raw["list_measurements"] : [],
            list_trash: [],
        };
    }
}
