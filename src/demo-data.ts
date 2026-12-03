import type { Measurement, Session, SessionExercise, Template, WorkoutDocument, WorkSet } from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";
import { WorkoutTime } from "./workout-time.js";

/** One exercise of a made-up program: its sets and reps, starting load and the load it gains every two weeks. */
export interface DemoLift {
    exercise_id: string;
    sets: number;
    reps: number;
    start_kg: number | null;
    step_kg: number;
}

/**
 * Thirteen weeks of made-up training for the mock host and the screenshots:
 * a push, pull and legs split four days a week with loads that creep up,
 * a few missed days, and a body weight drifting upwards. Loaded only in
 * development.
 */
export class DemoData {
    static readonly WEEKS = 13;

    static readonly SEED = 20261227;

    static readonly MAP_PROGRAM: Readonly<Record<string, readonly DemoLift[]>> = {
        Push: [
            { exercise_id: "0025", sets: 4, reps: 6, start_kg: 72.5, step_kg: 2.5 },
            { exercise_id: "0426", sets: 3, reps: 8, start_kg: 18, step_kg: 1 },
            { exercise_id: "0314", sets: 3, reps: 10, start_kg: 22, step_kg: 1 },
            { exercise_id: "0334", sets: 3, reps: 15, start_kg: 8, step_kg: 0.5 },
            { exercise_id: "0201", sets: 3, reps: 12, start_kg: 22.5, step_kg: 1.25 },
        ],
        Pull: [
            { exercise_id: "0652", sets: 4, reps: 7, start_kg: null, step_kg: 0 },
            { exercise_id: "0027", sets: 4, reps: 8, start_kg: 60, step_kg: 2.5 },
            { exercise_id: "0861", sets: 3, reps: 10, start_kg: 50, step_kg: 2.5 },
            { exercise_id: "0203", sets: 3, reps: 15, start_kg: 15, step_kg: 1.25 },
            { exercise_id: "0294", sets: 3, reps: 12, start_kg: 12, step_kg: 0.5 },
        ],
        Legs: [
            { exercise_id: "0043", sets: 4, reps: 6, start_kg: 95, step_kg: 2.5 },
            { exercise_id: "0085", sets: 3, reps: 8, start_kg: 80, step_kg: 2.5 },
            { exercise_id: "0739", sets: 3, reps: 12, start_kg: 140, step_kg: 10 },
            { exercise_id: "0586", sets: 3, reps: 12, start_kg: 35, step_kg: 2.5 },
            { exercise_id: "0605", sets: 4, reps: 15, start_kg: 60, step_kg: 5 },
        ],
        Upper: [
            { exercise_id: "0047", sets: 3, reps: 8, start_kg: 55, step_kg: 2.5 },
            { exercise_id: "0198", sets: 3, reps: 10, start_kg: 55, step_kg: 2.5 },
            { exercise_id: "0405", sets: 3, reps: 10, start_kg: 16, step_kg: 1 },
            { exercise_id: "0292", sets: 3, reps: 10, start_kg: 26, step_kg: 1 },
            { exercise_id: "0251", sets: 3, reps: 10, start_kg: null, step_kg: 0 },
        ],
    };

    /** The weekday (Monday 0) each program day falls on, and the hour it starts. */
    static readonly LIST_WEEK: readonly { day: number; name: string; hour: string }[] = [
        { day: 0, name: "Push", hour: "18:40" },
        { day: 1, name: "Pull", hour: "19:05" },
        { day: 3, name: "Legs", hour: "18:30" },
        { day: 5, name: "Upper", hour: "10:15" },
    ];

    static readonly LIST_NOTES = ["", "", "", "Felt strong", "Short on sleep", "", "Gym was packed", "", "Left shoulder a bit tight", ""];

    /**
     * @param now - the current moment; the history ends here
     * @returns a document full of made-up training
     */
    static document(now: Date): WorkoutDocument {
        const document = WorkoutModel.initial(now);
        const random = DemoData.random(DemoData.SEED);
        const today = WorkoutTime.date_key(now);
        const this_monday = WorkoutTime.period("week", now).start;
        const list_sessions: Session[] = [];
        for (let week = DemoData.WEEKS - 1; week >= 0; week -= 1) {
            const monday = WorkoutTime.add_days(this_monday, -7 * week);
            const block = Math.floor((DemoData.WEEKS - 1 - week) / 2);
            for (const slot of DemoData.LIST_WEEK) {
                const date = WorkoutTime.date_key(WorkoutTime.add_days(monday, slot.day));
                if (date > today || (week > 0 && random() < 0.1)) {
                    continue;
                }
                list_sessions.push(DemoData.session(document, slot.name, date, slot.hour, block, random, list_sessions.length));
            }
        }
        document.list_sessions = list_sessions;
        document.list_measurements = DemoData.measurements(now, random);
        document.revision = list_sessions.length;
        return document;
    }

    private static session(
        document: WorkoutDocument,
        name: string,
        date: string,
        hour: string,
        block: number,
        random: () => number,
        index: number,
    ): Session {
        const list_lifts = DemoData.MAP_PROGRAM[name] ?? [];
        const template = document.list_templates.find((candidate: Template) => candidate.name === name);
        const list_exercises: SessionExercise[] = list_lifts.map((lift: DemoLift, lift_index: number) => ({
            id: `demo-item-${index}-${lift_index}`,
            exercise_id: lift.exercise_id,
            note: "",
            list_sets: DemoData.sets(lift, block, random),
        }));
        const stamp = `${date}T${hour}:00+08:00`;
        return {
            id: `demo-workout-${index + 1}`,
            date,
            started_at: hour,
            title: name,
            duration_min: 52 + Math.round(random() * 30),
            note: DemoData.LIST_NOTES[Math.floor(random() * DemoData.LIST_NOTES.length)] ?? "",
            template_id: template?.id ?? null,
            list_exercises,
            source: random() < 0.55 ? "assistant" : "manual",
            created_at: stamp,
            updated_at: stamp,
        };
    }

    private static sets(lift: DemoLift, block: number, random: () => number): WorkSet[] {
        const list_sets: WorkSet[] = [];
        const load = lift.start_kg === null ? null : lift.start_kg + lift.step_kg * block;
        if (load !== null && lift.start_kg !== null && lift.start_kg >= 60) {
            list_sets.push({ reps: 8, weight_kg: Math.round(load * 0.5 / 2.5) * 2.5, rir: null, kind: "warmup" });
        }
        for (let set_index = 0; set_index < lift.sets; set_index += 1) {
            const fatigue = set_index >= lift.sets - 1 && random() < 0.35 ? 1 : 0;
            const extra = lift.start_kg === null ? Math.floor(block / 2) : 0;
            list_sets.push({
                reps: Math.max(1, lift.reps + extra - fatigue - (random() < 0.12 ? 1 : 0)),
                weight_kg: load,
                rir: set_index === lift.sets - 1 && random() < 0.4 ? 1 : null,
                kind: "work",
            });
        }
        return list_sets;
    }

    private static measurements(now: Date, random: () => number): Measurement[] {
        const list_measurements: Measurement[] = [];
        const days = DemoData.WEEKS * 7;
        for (let back = days; back >= 0; back -= 3) {
            const progress = (days - back) / days;
            const weight = 71.2 + progress * 2.1 + (random() - 0.5) * 0.6;
            list_measurements.push({
                id: `demo-measurement-${list_measurements.length + 1}`,
                date: WorkoutTime.date_key(WorkoutTime.add_days(now, -back)),
                weight_kg: Math.round(weight * 10) / 10,
                body_fat_pct: back % 15 === 0 ? Math.round((15.8 - progress * 0.6) * 10) / 10 : null,
                waist_cm: back % 15 === 0 ? Math.round((80.5 + progress * 0.4) * 10) / 10 : null,
                chest_cm: null,
                arm_cm: back % 15 === 0 ? Math.round((34.2 + progress * 0.9) * 10) / 10 : null,
                thigh_cm: null,
                note: "",
            });
        }
        return list_measurements;
    }

    private static random(seed: number): () => number {
        let state = seed >>> 0;
        return () => {
            state = (state + 0x6d2b79f5) >>> 0;
            let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
            mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
            return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
        };
    }
}
