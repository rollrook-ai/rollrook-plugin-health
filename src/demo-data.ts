import type { FoodItem, Meal, MealKind } from "./food-model.js";
import type { HealthDocument } from "./health-model.js";
import { HealthModel } from "./health-model.js";
import { HealthTime } from "./health-time.js";
import type { SleepEntry } from "./sleep-model.js";
import type { Session, SessionExercise, WorkSet } from "./workout-model.js";

/** One exercise of a made-up program: its sets and reps, starting load and the load it gains every two weeks. */
export interface DemoLift {
    exercise_id: string;
    sets: number;
    reps: number;
    start_kg: number | null;
    step_kg: number;
}

/** A made-up meal: its kind, the hour it is eaten, and its foods. */
export interface DemoMeal {
    kind: MealKind;
    time: string;
    list_items: FoodItem[];
}

/**
 * Thirteen weeks of made-up health for the mock host and the screenshots:
 * a four-day split whose loads creep up, a run and a ride each week, nights that run short midweek
 * and long at weekends, and three meals most days with a snack on some.
 * Loaded only in development.
 */
export class DemoData {
    static readonly WEEKS = 13;

    static readonly SEED = 20261227;

    /** The share of days without a night or a meal logged. */
    static readonly SKIP_SHARE = 0.08;

    /** The demo's cardio, by exercise, at its pace in minutes per kilometre: an easy run and a steady ride. */
    static readonly MAP_CARDIO_PACE: Readonly<Record<string, number>> = { "0685": 5.6, "2138": 2.2 };

    /** How far a cardio session's pace strays either way, as a share. */
    static readonly PACE_SPREAD = 0.06;

    static readonly MAP_PROGRAM: Readonly<Record<string, readonly DemoLift[]>> = {
        Push: [
            { exercise_id: "0025", sets: 4, reps: 6, start_kg: 72.5, step_kg: 2.5 },
            { exercise_id: "0426", sets: 3, reps: 8, start_kg: 18, step_kg: 1 },
            { exercise_id: "0314", sets: 3, reps: 10, start_kg: 22, step_kg: 1 },
            { exercise_id: "0334", sets: 3, reps: 15, start_kg: 8, step_kg: 0.5 },
        ],
        Pull: [
            { exercise_id: "0652", sets: 4, reps: 7, start_kg: null, step_kg: 0 },
            { exercise_id: "0027", sets: 4, reps: 8, start_kg: 60, step_kg: 2.5 },
            { exercise_id: "0861", sets: 3, reps: 10, start_kg: 50, step_kg: 2.5 },
            { exercise_id: "0294", sets: 3, reps: 12, start_kg: 12, step_kg: 0.5 },
        ],
        Legs: [
            { exercise_id: "0043", sets: 4, reps: 6, start_kg: 95, step_kg: 2.5 },
            { exercise_id: "0085", sets: 3, reps: 8, start_kg: 80, step_kg: 2.5 },
            { exercise_id: "0739", sets: 3, reps: 12, start_kg: 140, step_kg: 10 },
            { exercise_id: "0605", sets: 4, reps: 15, start_kg: 60, step_kg: 5 },
        ],
        Upper: [
            { exercise_id: "0047", sets: 3, reps: 8, start_kg: 55, step_kg: 2.5 },
            { exercise_id: "0198", sets: 3, reps: 10, start_kg: 55, step_kg: 2.5 },
            { exercise_id: "0405", sets: 3, reps: 10, start_kg: 16, step_kg: 1 },
            { exercise_id: "0251", sets: 3, reps: 10, start_kg: null, step_kg: 0 },
        ],
        Run: [
            { exercise_id: "0685", sets: 1, reps: 0, start_kg: null, step_kg: 0 },
        ],
        Ride: [
            { exercise_id: "2138", sets: 1, reps: 0, start_kg: null, step_kg: 0 },
        ],
    };

    /** The weekday (Monday 0) each program day falls on, the hour it starts, and its shortest and longest length in minutes. */
    static readonly LIST_WEEK: readonly { day: number; name: string; hour: string; min_minutes: number; max_minutes: number }[] = [
        { day: 0, name: "Push", hour: "18:40", min_minutes: 52, max_minutes: 82 },
        { day: 1, name: "Pull", hour: "19:05", min_minutes: 52, max_minutes: 82 },
        { day: 2, name: "Run", hour: "07:10", min_minutes: 28, max_minutes: 38 },
        { day: 3, name: "Legs", hour: "18:30", min_minutes: 52, max_minutes: 82 },
        { day: 5, name: "Upper", hour: "10:15", min_minutes: 52, max_minutes: 82 },
        { day: 6, name: "Ride", hour: "08:00", min_minutes: 40, max_minutes: 55 },
    ];

    static readonly LIST_BREAKFASTS: readonly FoodItem[][] = [
        [{ name: "Oats with banana", portion: "1 bowl", kcal: 380, protein_g: 12, carbs_g: 68, fat_g: 7 }, { name: "Greek yoghurt", portion: "170 g", kcal: 100, protein_g: 17, carbs_g: 6, fat_g: 0 }],
        [{ name: "Eggs", portion: "3", kcal: 215, protein_g: 19, carbs_g: 1, fat_g: 15 }, { name: "Wholemeal toast", portion: "2 slices", kcal: 160, protein_g: 8, carbs_g: 28, fat_g: 2 }],
        [{ name: "Soy milk", portion: "300 ml", kcal: 130, protein_g: 9, carbs_g: 10, fat_g: 6 }, { name: "Steamed buns", portion: "2", kcal: 340, protein_g: 10, carbs_g: 60, fat_g: 6 }],
    ];

    static readonly LIST_LUNCHES: readonly FoodItem[][] = [
        [{ name: "Chicken rice", portion: "1 plate", kcal: 620, protein_g: 36, carbs_g: 74, fat_g: 18 }],
        [{ name: "Beef noodle soup", portion: "1 bowl", kcal: 560, protein_g: 32, carbs_g: 70, fat_g: 14 }],
        [{ name: "Salmon poke bowl", portion: "1 bowl", kcal: 640, protein_g: 34, carbs_g: 72, fat_g: 20 }],
        [{ name: "Tofu and vegetable stir-fry", portion: "1 plate", kcal: 420, protein_g: 22, carbs_g: 30, fat_g: 22 }, { name: "Rice", portion: "1 bowl", kcal: 260, protein_g: 5, carbs_g: 57, fat_g: 1 }],
    ];

    static readonly LIST_DINNERS: readonly FoodItem[][] = [
        [{ name: "Grilled chicken breast", portion: "200 g", kcal: 330, protein_g: 62, carbs_g: 0, fat_g: 7 }, { name: "Sweet potato", portion: "250 g", kcal: 215, protein_g: 4, carbs_g: 50, fat_g: 0 }, { name: "Broccoli", portion: "150 g", kcal: 50, protein_g: 4, carbs_g: 10, fat_g: 1 }],
        [{ name: "Steamed fish", portion: "180 g", kcal: 220, protein_g: 40, carbs_g: 0, fat_g: 6 }, { name: "Rice", portion: "1 bowl", kcal: 260, protein_g: 5, carbs_g: 57, fat_g: 1 }, { name: "Bok choy", portion: "1 plate", kcal: 60, protein_g: 3, carbs_g: 6, fat_g: 3 }],
        [{ name: "Pasta bolognese", portion: "1 plate", kcal: 720, protein_g: 34, carbs_g: 88, fat_g: 24 }],
        [{ name: "Lean beef stir-fry", portion: "1 plate", kcal: 480, protein_g: 42, carbs_g: 18, fat_g: 26 }, { name: "Rice", portion: "1 bowl", kcal: 260, protein_g: 5, carbs_g: 57, fat_g: 1 }],
    ];

    static readonly LIST_SNACKS: readonly FoodItem[][] = [
        [{ name: "Whey protein shake", portion: "1 scoop", kcal: 120, protein_g: 24, carbs_g: 3, fat_g: 2 }],
        [{ name: "Apple", portion: "1", kcal: 95, protein_g: 0, carbs_g: 25, fat_g: 0 }, { name: "Almonds", portion: "30 g", kcal: 175, protein_g: 6, carbs_g: 6, fat_g: 15 }],
        [{ name: "Milk", portion: "250 ml", kcal: 160, protein_g: 8, carbs_g: 12, fat_g: 9 }],
    ];

    static readonly LIST_SLEEP_NOTES = ["", "", "", "", "Woke once", "Late coffee", "", "Slept through"];

    /**
     * @param now - the current moment; the history ends here
     * @returns a document full of made-up health
     */
    static document(now: Date): HealthDocument {
        const document = HealthModel.empty();
        const random = DemoData.random(DemoData.SEED);
        document.list_sessions = DemoData.sessions(now, random);
        document.list_sleep = DemoData.nights(now, random);
        document.list_meals = DemoData.meals(now, random);
        document.revision = document.list_sessions.length + document.list_sleep.length + document.list_meals.length;
        return document;
    }

    private static sessions(now: Date, random: () => number): Session[] {
        const today = HealthTime.date_key(now);
        const this_monday = HealthTime.period("week", now).start;
        const list_sessions: Session[] = [];
        for (let week = DemoData.WEEKS - 1; week >= 0; week -= 1) {
            const monday = HealthTime.add_days(this_monday, -7 * week);
            const block = Math.floor((DemoData.WEEKS - 1 - week) / 2);
            for (const slot of DemoData.LIST_WEEK) {
                const date = HealthTime.date_key(HealthTime.add_days(monday, slot.day));
                if (date > today || (week > 0 && random() < 0.1)) {
                    continue;
                }
                const index = list_sessions.length;
                const duration_min = slot.min_minutes + Math.round(random() * (slot.max_minutes - slot.min_minutes));
                const list_exercises: SessionExercise[] = (DemoData.MAP_PROGRAM[slot.name] ?? []).map((lift: DemoLift, lift_index: number) => ({
                    id: `demo-item-${index}-${lift_index}`,
                    exercise_id: lift.exercise_id,
                    note: "",
                    list_sets: DemoData.sets(lift, block, random, duration_min),
                }));
                const stamp = `${date}T${slot.hour}:00+08:00`;
                list_sessions.push({
                    id: `demo-workout-${index + 1}`,
                    date,
                    started_at: slot.hour,
                    title: slot.name,
                    duration_min,
                    note: "",
                    list_exercises,
                    source: random() < 0.55 ? "assistant" : "manual",
                    created_at: stamp,
                    updated_at: stamp,
                });
            }
        }
        return list_sessions;
    }

    private static sets(lift: DemoLift, block: number, random: () => number, duration_min: number): WorkSet[] {
        const pace = DemoData.MAP_CARDIO_PACE[lift.exercise_id];
        if (pace !== undefined) {
            const distance_km = Math.round((duration_min / (pace * (1 + DemoData.PACE_SPREAD * (2 * random() - 1)))) * 100) / 100;
            return [{ reps: 0, weight_kg: null, rir: null, kind: "work", duration_min, distance_km }];
        }
        const list_sets: WorkSet[] = [];
        const load = lift.start_kg === null ? null : lift.start_kg + lift.step_kg * block;
        if (load !== null && lift.start_kg !== null && lift.start_kg >= 60) {
            list_sets.push({ reps: 8, weight_kg: Math.round(load * 0.5 / 2.5) * 2.5, rir: null, kind: "warmup", duration_min: null, distance_km: null });
        }
        for (let set_index = 0; set_index < lift.sets; set_index += 1) {
            const fatigue = set_index >= lift.sets - 1 && random() < 0.35 ? 1 : 0;
            const extra = lift.start_kg === null ? Math.floor(block / 2) : 0;
            list_sets.push({
                reps: Math.max(1, lift.reps + extra - fatigue - (random() < 0.12 ? 1 : 0)),
                weight_kg: load,
                rir: null,
                kind: "work",
                duration_min: null,
                distance_km: null,
            });
        }
        return list_sets;
    }

    private static nights(now: Date, random: () => number): SleepEntry[] {
        const list_nights: SleepEntry[] = [];
        const days = DemoData.WEEKS * HealthTime.DAYS_PER_WEEK;
        for (let back = days; back >= 0; back -= 1) {
            if (back > 0 && random() < DemoData.SKIP_SHARE) {
                continue;
            }
            const date = HealthTime.date_key(HealthTime.add_days(now, -back));
            const weekday = HealthTime.day_start(date).getDay();
            const is_weekend = weekday === 0 || weekday === 6;
            const bed_min = 23 * 60 + 10 + Math.round((random() - 0.4) * 70) + (is_weekend ? 40 : 0);
            const wake_min = 7 * 60 + Math.round((random() - 0.5) * 40) + (is_weekend ? 75 : 0);
            const bed_at = HealthTime.moment(bed_min >= HealthTime.MINUTES_PER_DAY ? date : HealthTime.shift_key(date, -1), HealthTime.clock_text(bed_min));
            const wake_at = HealthTime.moment(date, HealthTime.clock_text(wake_min));
            const window = HealthTime.minutes_between(wake_at, bed_at);
            const awake = 8 + Math.round(random() * 22);
            const stamp = `${date}T08:30:00+08:00`;
            list_nights.push({
                id: `demo-sleep-${list_nights.length + 1}`,
                date,
                bed_at,
                wake_at,
                duration_min: window - awake,
                quality: Math.max(1, Math.min(5, Math.round(3.4 + (window - 450) / 60 + (random() - 0.5) * 1.4))),
                note: DemoData.LIST_SLEEP_NOTES[Math.floor(random() * DemoData.LIST_SLEEP_NOTES.length)] ?? "",
                source: random() < 0.6 ? "assistant" : "manual",
                created_at: stamp,
                updated_at: stamp,
            });
        }
        return list_nights;
    }

    private static meals(now: Date, random: () => number): Meal[] {
        const list_meals: Meal[] = [];
        const days = DemoData.WEEKS * HealthTime.DAYS_PER_WEEK;
        const clock_now = HealthTime.clock_of(now);
        for (let back = days; back >= 0; back -= 1) {
            if (back > 0 && random() < DemoData.SKIP_SHARE) {
                continue;
            }
            const date = HealthTime.date_key(HealthTime.add_days(now, -back));
            const list_day: DemoMeal[] = [
                { kind: "breakfast", time: "08:10", list_items: DemoData.pick(DemoData.LIST_BREAKFASTS, random) },
                { kind: "lunch", time: "12:40", list_items: DemoData.pick(DemoData.LIST_LUNCHES, random) },
                { kind: "dinner", time: "19:10", list_items: DemoData.pick(DemoData.LIST_DINNERS, random) },
            ];
            if (random() < 0.55) {
                list_day.push({ kind: "snack", time: "16:00", list_items: DemoData.pick(DemoData.LIST_SNACKS, random) });
            }
            for (const demo of list_day) {
                if (back === 0 && demo.time > clock_now) {
                    continue;
                }
                const stamp = `${date}T${demo.time}:00+08:00`;
                list_meals.push({
                    id: `demo-meal-${list_meals.length + 1}`,
                    date,
                    time: demo.time,
                    kind: demo.kind,
                    list_items: demo.list_items.map((item: FoodItem) => ({ ...item })),
                    note: "",
                    photo_id: null,
                    source: random() < 0.6 ? "assistant" : "manual",
                    created_at: stamp,
                    updated_at: stamp,
                });
            }
        }
        return list_meals;
    }

    private static pick(list_choices: readonly FoodItem[][], random: () => number): FoodItem[] {
        return list_choices[Math.floor(random() * list_choices.length)] ?? [];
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
