import { Wire } from "@rollrook-ai/sdk";
import { HealthCodec } from "./health-codec.js";
import { HealthError } from "./health-error.js";
import type { HealthDocument } from "./health-model.js";
import { HealthModel } from "./health-model.js";

/** The file was written by a newer version of the plugin, which this one must not overwrite. */
export class NewerVersionError extends HealthError {
    /**
     * @param version - the file's version
     */
    constructor(version: number) {
        super(`the health data is from a newer version of the plugin (format ${version}); update the plugin to change it`);
        this.name = "NewerVersionError";
    }
}

/** A document read from the file, and whether it had to be brought up to the current format. */
export interface MigratedDocument {
    document: HealthDocument;
    is_upgraded: boolean;
}

/**
 * Brings a kept document up to the current format, one version at a time,
 * before it is read: each step takes the raw JSON of one version to the
 * next. Format 1 is the Workout plugin's `workout.json`; format 2 is
 * Health's `health.json`; format 3 gives every set a duration and a
 * distance, for cardio. A file from a newer plugin is refused rather than
 * rewritten.
 */
export class HealthMigration {
    /** Each step, by the version it upgrades from. */
    private static readonly MAP_STEPS: ReadonlyMap<number, (raw: Record<string, unknown>) => Record<string, unknown>> = new Map([
        [0, (raw: Record<string, unknown>) => HealthMigration.from_unversioned(raw)],
        [1, (raw: Record<string, unknown>) => HealthMigration.from_workout(raw)],
        [2, (raw: Record<string, unknown>) => HealthMigration.with_cardio(raw)],
    ]);

    /**
     * @param raw - the parsed file
     * @returns the document in the current format
     * @throws NewerVersionError for a file from a newer plugin, HealthError for one that is not a health or workout document
     */
    static upgrade(raw: unknown): MigratedDocument {
        if (!Wire.is_record(raw)) {
            throw new HealthError("the health file is not an object");
        }
        let current: Record<string, unknown> = raw;
        let version = HealthMigration.version_of(current);
        if (version > HealthModel.VERSION) {
            throw new NewerVersionError(version);
        }
        const is_upgraded = version < HealthModel.VERSION;
        while (version < HealthModel.VERSION) {
            const step = HealthMigration.MAP_STEPS.get(version);
            if (step === undefined) {
                throw new HealthError(`there is no way from format ${version} to ${version + 1}`);
            }
            current = step(structuredClone(current));
            version += 1;
            current["version"] = version;
        }
        return { document: HealthCodec.document(current), is_upgraded };
    }

    private static version_of(raw: Record<string, unknown>): number {
        const version = raw["version"];
        if (version === undefined) {
            return 0;
        }
        if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
            throw new HealthError(`${String(version)} is not a format version`);
        }
        return version;
    }

    /** A workout document written by hand or by an early build: no version, lists and fields left out. */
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

    /**
     * The Workout plugin's document: its workouts, custom exercises and
     * measurements carry over; templates are dropped, with each workout's
     * link to one; sleep and meals start empty. Deletions in its trash that
     * held only templates or measurements are dropped.
     */
    private static from_workout(raw: Record<string, unknown>): Record<string, unknown> {
        const list_sessions = Array.isArray(raw["list_sessions"]) ? raw["list_sessions"] : [];
        const list_trash = Array.isArray(raw["list_trash"]) ? raw["list_trash"] : [];
        return {
            revision: typeof raw["revision"] === "number" ? raw["revision"] : 0,
            list_sessions: list_sessions.filter(Wire.is_record).map((session: Record<string, unknown>) => HealthMigration.without_template(session)),
            list_exercises: Array.isArray(raw["list_exercises"]) ? raw["list_exercises"] : [],
            list_sleep: [],
            list_meals: [],
            list_measurements: Array.isArray(raw["list_measurements"]) ? raw["list_measurements"] : [],
            list_trash: list_trash
                .filter(Wire.is_record)
                .map((entry: Record<string, unknown>) => ({
                    id: entry["id"],
                    deleted_at: entry["deleted_at"],
                    list_sessions: (Array.isArray(entry["list_sessions"]) ? entry["list_sessions"] : [])
                        .filter(Wire.is_record)
                        .map((session: Record<string, unknown>) => HealthMigration.without_template(session)),
                    list_sleep: [],
                    list_meals: [],
                }))
                .filter((entry) => entry.list_sessions.length > 0),
        };
    }

    /** Format 2: every set, in the workouts and in the trash, gains a duration and a distance, unknown for sets already logged. */
    private static with_cardio(raw: Record<string, unknown>): Record<string, unknown> {
        const timed = (session: unknown): unknown => {
            if (!Wire.is_record(session) || !Array.isArray(session["list_exercises"])) {
                return session;
            }
            return {
                ...session,
                list_exercises: session["list_exercises"].map((item: unknown) => {
                    if (!Wire.is_record(item) || !Array.isArray(item["list_sets"])) {
                        return item;
                    }
                    return {
                        ...item,
                        list_sets: item["list_sets"].map((set: unknown) => Wire.is_record(set) ? { duration_min: null, distance_km: null, ...set } : set),
                    };
                }),
            };
        };
        const sessions = (list: unknown): unknown => Array.isArray(list) ? list.map(timed) : list;
        return {
            ...raw,
            list_sessions: sessions(raw["list_sessions"]),
            list_trash: Array.isArray(raw["list_trash"])
                ? raw["list_trash"].map((entry: unknown) => Wire.is_record(entry) ? { ...entry, list_sessions: sessions(entry["list_sessions"]) } : entry)
                : raw["list_trash"],
        };
    }

    private static without_template(session: Record<string, unknown>): Record<string, unknown> {
        const { template_id: _template_id, ...rest } = session;
        return rest;
    }
}
