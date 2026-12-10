import { describe, expect, it } from "vitest";
import type { BodyProfile, BodyRegion, BodyScoreInput, ContributorDraft, CurvePoint, RegionScore, ScoreContributor } from "../src/body-scores.js";
import { BodyScores } from "../src/body-scores.js";
import type { FoodItem, Meal } from "../src/food-model.js";
import type { HealthDocument, HealthOp } from "../src/health-model.js";
import type { HealthGoals } from "../src/health-sync.js";
import type { Session, WorkSet } from "../src/workout-model.js";
import { NOW, build, cardio_set, food, item, meal, night, session, sets } from "./fixtures.js";

const NO_PROFILE: BodyProfile = { height_cm: null, age_years: null, sex: null, weight_kg: null };
const PROFILE: BodyProfile = { height_cm: 178, age_years: 32, sex: "male", weight_kg: 75 };
const NO_GOALS: HealthGoals = { sleep_min: 480, workouts_per_week: 3, kcal: null, protein_g: null };

const score = (document: HealthDocument, overrides: Partial<BodyScoreInput> = {}) => BodyScores.score({
    document,
    date: "2026-12-27",
    now: NOW,
    profile: NO_PROFILE,
    goals: NO_GOALS,
    ...overrides,
});

const region = (list_regions: RegionScore[], name: BodyRegion): RegionScore => {
    const found = list_regions.find((candidate: RegionScore) => candidate.region === name);
    if (found === undefined) {
        throw new Error(`no ${name}`);
    }
    return found;
};

const contributor = (scored: RegionScore, key: string): ScoreContributor => {
    const found = scored.list_contributors.find((candidate: ScoreContributor) => candidate.key === key);
    if (found === undefined) {
        throw new Error(`no ${key}`);
    }
    return found;
};

const timed = (id: string, date: string, time: string, list_items: FoodItem[]): Meal => ({ ...meal(id, date, list_items), time, kind: time < "15:00" ? "lunch" : "dinner" });

const meals = (list_meals: Meal[]): HealthOp[] => list_meals.map((entry: Meal) => ({ kind: "add_meal", meal: entry }));

const workout = (entry: Session): HealthOp => ({ kind: "add_session", session: entry });

describe("the curves", () => {
    const map_curves: Record<string, readonly CurvePoint[]> = {
        sleep_duration: BodyScores.LIST_SLEEP_DURATION_CURVE,
        regularity: BodyScores.LIST_REGULARITY_CURVE,
        timing: BodyScores.LIST_TIMING_CURVE,
        quality: BodyScores.LIST_QUALITY_CURVE,
        energy: BodyScores.LIST_ENERGY_CURVE,
        protein: BodyScores.LIST_PROTEIN_CURVE,
        last_meal: BodyScores.LIST_LAST_MEAL_CURVE,
        hard_sets: BodyScores.LIST_HARD_SETS_CURVE,
        detraining: BodyScores.LIST_DETRAINING_CURVE,
        progression: BodyScores.LIST_PROGRESSION_CURVE,
        acwr: BodyScores.LIST_ACWR_CURVE,
        aerobic: BodyScores.LIST_AEROBIC_CURVE,
        strength_days: BodyScores.LIST_STRENGTH_DAYS_CURVE,
    };

    it("pass through every breakpoint, interpolate between them and stay flat beyond the ends", () => {
        for (const list_points of Object.values(map_curves)) {
            for (let index = 0; index < list_points.length; index += 1) {
                const point = list_points[index] as CurvePoint;
                expect(BodyScores.curve(list_points, point.at)).toBeCloseTo(point.score);
                const next = list_points[index + 1];
                if (next !== undefined) {
                    expect(BodyScores.curve(list_points, (point.at + next.at) / 2)).toBeCloseTo((point.score + next.score) / 2);
                }
            }
            const first = list_points[0] as CurvePoint;
            const last = list_points[list_points.length - 1] as CurvePoint;
            expect(BodyScores.curve(list_points, first.at - 1000)).toBe(first.score);
            expect(BodyScores.curve(list_points, last.at + 1000)).toBe(last.score);
        }
    });

    it("score sleep from 0 at 4 hours to full at 7 to 9.5, easing to 60 at 12", () => {
        const curve = BodyScores.LIST_SLEEP_DURATION_CURVE;
        expect(BodyScores.curve(curve, 4 * 60)).toBe(0);
        expect(BodyScores.curve(curve, 6 * 60)).toBeCloseTo(66.67, 1);
        expect(BodyScores.curve(curve, 8 * 60)).toBe(100);
        expect(BodyScores.curve(curve, 9.5 * 60)).toBe(100);
        expect(BodyScores.curve(curve, 13 * 60)).toBe(60);
    });

    it("score training against 10 to 25 hard sets and an acute to chronic ratio of 0.8 to 1.3", () => {
        expect(BodyScores.curve(BodyScores.LIST_HARD_SETS_CURVE, 5)).toBe(50);
        expect(BodyScores.curve(BodyScores.LIST_HARD_SETS_CURVE, 20)).toBe(100);
        expect(BodyScores.curve(BodyScores.LIST_HARD_SETS_CURVE, 32.5)).toBe(75);
        expect(BodyScores.curve(BodyScores.LIST_ACWR_CURVE, 1)).toBe(100);
        expect(BodyScores.curve(BodyScores.LIST_ACWR_CURVE, 1.65)).toBeCloseTo(50);
        expect(BodyScores.curve(BodyScores.LIST_ACWR_CURVE, 0.55)).toBeCloseTo(50);
    });

    it("pick the activity factor by training days", () => {
        expect(BodyScores.activity_factor(0)).toBe(1.2);
        expect(BodyScores.activity_factor(2)).toBe(1.375);
        expect(BodyScores.activity_factor(4)).toBe(1.55);
        expect(BodyScores.activity_factor(7)).toBe(1.725);
    });
});

describe("missing data", () => {
    const draft = (key: string, value: number | null, weight: number): ContributorDraft => ({
        key,
        title: key,
        value: value === null ? null : String(value),
        score: value,
        weight,
        source: "",
        suggestion: "",
        note: null,
    });

    it("shares a contributor's weight among the others when it has no data", () => {
        const combined = BodyScores.combine([draft("a", 80, 0.5), draft("b", null, 0.25), draft("c", 40, 0.25)]);
        expect(combined.score).toBe(67);
        expect(combined.list_contributors.map((entry: ScoreContributor) => entry.share)).toEqual([0.667, 0, 0.333]);
        expect(combined.list_contributors[1]?.value).toBeNull();
    });

    it("gives no score, not zero, when nothing has data", () => {
        expect(BodyScores.combine([draft("a", null, 0.5), draft("b", null, 0.5)]).score).toBeNull();
        const report = score(build([]));
        expect(report.overall).toBeNull();
        expect(report.list_regions.every((entry: RegionScore) => entry.score === null && entry.suggestion === null)).toBe(true);
    });

    it("scores only the regions with data, and weighs the overall score among them", () => {
        const document = build([0, 1, 2].map((back: number) => ({ kind: "add_sleep" as const, entry: night(`s${back}`, `2026-12-2${7 - back}`, "23:30", "07:30", 480) })));
        const report = score(document);
        const head = region(report.list_regions, "head");
        const heart = region(report.list_regions, "heart");
        expect(head.score).toBe(100);
        expect(heart.score).toBe(100);
        expect(contributor(heart, "aerobic_minutes").score).toBeNull();
        expect(contributor(heart, "sleep_average").share).toBe(1);
        expect(region(report.list_regions, "legs").score).toBeNull();
        expect(region(report.list_regions, "abdomen").score).toBeNull();
        expect(report.overall).toBe(100);
    });
});

describe("the head", () => {
    it("scores duration, regularity and timing over the last nights, leaving out unrated quality", () => {
        const document = build(["2026-12-25", "2026-12-26", "2026-12-27"].map((date: string, index: number) => ({ kind: "add_sleep" as const, entry: night(`s${index}`, date, "00:00", "06:00", 360) })));
        const head = region(score(document).list_regions, "head");
        expect(contributor(head, "sleep_duration").score).toBe(67);
        expect(contributor(head, "sleep_regularity").score).toBe(100);
        expect(contributor(head, "sleep_timing").value).toBe("Mid-sleep at 03:00");
        expect(contributor(head, "sleep_timing").score).toBe(100);
        expect(contributor(head, "sleep_quality").score).toBeNull();
        expect(head.score).toBe(84);
        expect(head.suggestion).toBe(contributor(head, "sleep_duration").suggestion);
    });

    it("needs three nights for regularity, and lowers it as mid-sleep wanders", () => {
        const two = build(["2026-12-26", "2026-12-27"].map((date: string, index: number) => ({ kind: "add_sleep" as const, entry: night(`s${index}`, date, "23:00", "07:00", 450) })));
        expect(contributor(region(score(two).list_regions, "head"), "sleep_regularity").score).toBeNull();
        const wandering = build([
            { kind: "add_sleep", entry: night("a", "2026-12-25", "22:00", "06:00", 450) },
            { kind: "add_sleep", entry: night("b", "2026-12-26", "00:00", "08:00", 450) },
            { kind: "add_sleep", entry: night("c", "2026-12-27", "02:00", "10:00", 450) },
        ]);
        const head = region(score(wandering).list_regions, "head");
        expect(contributor(head, "sleep_regularity").value).toBe("Mid-sleep varies by 98 min");
        expect(contributor(head, "sleep_regularity").score).toBe(24);
    });
});

describe("the abdomen", () => {
    const day = (list_extra: HealthOp[] = []) => build([
        ...meals([
            timed("m1", "2026-12-26", "12:30", [food("lunch", 1000, 40)]),
            timed("m2", "2026-12-26", "19:00", [food("dinner", 1000, 60)]),
        ]),
        { kind: "add_sleep", entry: night("s", "2026-12-27", "23:00", "07:00", 450) },
        ...list_extra,
    ]);

    it("judges a past day against Mifflin–St Jeor needs and 1.6 g of protein per kg", () => {
        const abdomen = region(score(day(), { date: "2026-12-26", profile: PROFILE }).list_regions, "abdomen");
        expect(contributor(abdomen, "energy").value).toBe("2,000 of 2,049 kcal");
        expect(contributor(abdomen, "energy").score).toBe(100);
        expect(contributor(abdomen, "energy").note).toBeNull();
        expect(contributor(abdomen, "energy").fallback).toBeNull();
        expect(contributor(abdomen, "protein").value).toBe("100 of 120 g");
        expect(contributor(abdomen, "protein").score).toBe(67);
        expect(contributor(abdomen, "protein_distribution").score).toBe(67);
        expect(contributor(abdomen, "last_meal").value).toBe("3h 40m before bed");
        expect(contributor(abdomen, "last_meal").score).toBe(100);
        expect(abdomen.score).toBe(83);
        expect(abdomen.is_in_progress).toBe(false);
    });

    it("raises the needs with the week's training and takes the latest logged weight", () => {
        const document = day([0, 1, 2].map((back: number) => workout(session(`w${back}`, `2026-12-2${4 + back}`, [item("0025", sets(3, 5, 80))]))));
        document.list_measurements.push({ id: "m", date: "2026-12-01", weight_kg: 80, body_fat_pct: null, waist_cm: null, chest_cm: null, arm_cm: null, thigh_cm: null, note: "" });
        const abdomen = region(score(document, { date: "2026-12-26", profile: PROFILE }).list_regions, "abdomen");
        expect(contributor(abdomen, "energy").value).toBe(`2,000 of ${Math.round(1757.5 * 1.55).toLocaleString("en-GB")} kcal`);
        expect(contributor(abdomen, "protein").value).toBe("100 of 128 g");
    });

    it("falls back to the goals, and says so, without the body measures", () => {
        const goals: HealthGoals = { ...NO_GOALS, kcal: 2200, protein_g: 150 };
        const abdomen = region(score(day(), { date: "2026-12-26", goals }).list_regions, "abdomen");
        expect(contributor(abdomen, "energy").value).toBe("2,000 of 2,200 kcal");
        expect(contributor(abdomen, "energy").note).toContain("calorie goal");
        expect(contributor(abdomen, "energy").fallback).toBe("your calorie goal");
        expect(contributor(abdomen, "protein").score).toBe(33);
        expect(contributor(abdomen, "protein").note).toContain("protein goal");
        expect(contributor(abdomen, "protein_distribution").value).toBe("2 meals with 38 g or more");
        expect(contributor(abdomen, "protein_distribution").note).toContain("quarter of your protein goal");
    });

    it("leaves energy and protein without data when there is neither a measure nor a goal, and uses 25 g a meal", () => {
        const abdomen = region(score(day(), { date: "2026-12-26" }).list_regions, "abdomen");
        expect(contributor(abdomen, "energy").score).toBeNull();
        expect(contributor(abdomen, "energy").fallback).toBeNull();
        expect(contributor(abdomen, "energy").note).toContain("Settings");
        expect(contributor(abdomen, "protein").score).toBeNull();
        expect(contributor(abdomen, "protein_distribution").note).toContain("25 g");
        expect(contributor(abdomen, "protein_distribution").share).toBe(0.5);
    });

    it("uses the usual bedtime when that night is not logged", () => {
        const document = build([
            ...meals([timed("m", "2026-12-26", "21:00", [food("late", 800, 30)])]),
            { kind: "add_sleep", entry: night("s1", "2026-12-25", "23:00", "07:00", 450) },
            { kind: "add_sleep", entry: night("s2", "2026-12-26", "23:00", "07:00", 450) },
        ]);
        const last_meal = contributor(region(score(document, { date: "2026-12-26" }).list_regions, "abdomen"), "last_meal");
        expect(last_meal.value).toBe("1h 40m before bed");
        expect(last_meal.score).toBe(33);
        expect(last_meal.note).toContain("usual bedtime");
        expect(last_meal.fallback).toBe("your usual bedtime");
    });
});

describe("today, still under way", () => {
    const AFTERNOON = new Date("2026-12-27T14:00:00+08:00");
    const goals: HealthGoals = { ...NO_GOALS, kcal: 2000, protein_g: 100 };
    const today = (kcal: number, protein_g: number) => region(score(build(meals([timed("m", "2026-12-27", "12:30", [food("lunch", kcal, protein_g)])])), { now: AFTERNOON, goals }).list_regions, "abdomen");

    it("measures the eating window from 07:00 to 21:00", () => {
        expect(BodyScores.day_fraction(new Date("2026-12-27T06:00:00+08:00"))).toBe(0);
        expect(BodyScores.day_fraction(AFTERNOON)).toBe(0.5);
        expect(BodyScores.day_fraction(new Date("2026-12-27T22:00:00+08:00"))).toBe(1);
    });

    it("judges a shortfall against the prorated target and an excess against the whole day's", () => {
        expect(contributor(today(600, 50), "energy").score).toBe(50);
        expect(contributor(today(600, 50), "energy").value).toBe("600 of 2,000 kcal so far");
        expect(contributor(today(1500, 50), "energy").score).toBe(100);
        expect(contributor(today(2400, 50), "energy").score).toBe(50);
        expect(contributor(today(1000, 30), "protein").score).toBe(60);
        expect(contributor(today(1000, 60), "protein").score).toBe(100);
    });

    it("waits for the day to end before judging the last meal, and marks the region", () => {
        const abdomen = today(1000, 50);
        expect(abdomen.is_in_progress).toBe(true);
        expect(contributor(abdomen, "last_meal").score).toBeNull();
        expect(contributor(abdomen, "last_meal").note).toBe("Judged once the day is over.");
    });
});

describe("training", () => {
    const hard_and_soft: WorkSet[] = [
        { reps: 8, weight_kg: 40, rir: null, kind: "warmup", duration_min: null, distance_km: null },
        ...sets(3, 5, 82.5),
        { reps: 5, weight_kg: 82.5, rir: 2, kind: "work", duration_min: null, distance_km: null },
        { reps: 5, weight_kg: 70, rir: 4, kind: "work", duration_min: null, distance_km: null },
    ];
    const document = (): HealthDocument => build([
        workout(session("bench-early", "2026-12-07", [item("0025", sets(3, 5, 80))])),
        workout(session("bench", "2026-12-21", [item("0025", hard_and_soft)])),
        workout(session("row", "2026-12-22", [item("0027", sets(5, 8, 60))])),
        ...["2026-11-26", "2026-12-03", "2026-12-10", "2026-12-17", "2026-12-24"].map((date: string) => workout(session(`squat-${date}`, date, [item("0043", sets(4, 6, 100))]))),
        workout({ ...session("run", "2026-12-25", [item("0685", sets(2, 1, null))]), duration_min: 30 }),
        workout({ ...session("mixed", "2026-12-26", [item("0798", sets(1, 1, null)), item("0294", sets(3, 10, 12))]), duration_min: 40 }),
        workout(session("rope", "2026-12-27", [item("2612", sets(3, 100, null))])),
    ]);

    it("counts hard sets per muscle group, leaving out warm-ups and sets far from failure", () => {
        expect(BodyScores.is_hard({ reps: 5, weight_kg: 80, rir: 3, kind: "work", duration_min: null, distance_km: null })).toBe(true);
        expect(BodyScores.is_hard({ reps: 5, weight_kg: 80, rir: 3.5, kind: "work", duration_min: null, distance_km: null })).toBe(false);
        const torso = region(score(document()).list_regions, "torso");
        expect(contributor(torso, "hard_sets").value).toBe("Chest 4, Back 5, Shoulders 0 hard sets");
        expect(contributor(torso, "hard_sets").score).toBe(30);
    });

    it("takes points off for sessions under 48 hours apart, and for a region left untrained", () => {
        const torso = region(score(document()).list_regions, "torso");
        expect(contributor(torso, "recovery").value).toBe("1 session under 48 h apart");
        expect(contributor(torso, "recovery").score).toBe(75);
        const later = region(score(document(), { date: "2027-01-01", now: new Date("2027-01-01T20:00:00+08:00") }).list_regions, "torso");
        expect(contributor(later, "recovery").value).toBe("Last trained 10 days ago");
        expect(contributor(later, "recovery").score).toBe(57);
    });

    it("follows the estimated one-rep max over four weeks", () => {
        const torso = region(score(document()).list_regions, "torso");
        expect(contributor(torso, "progression").value).toBe("+3.2% estimated 1RM over 4 weeks, 1 lift");
        expect(contributor(torso, "progression").score).toBe(100);
        expect(torso.score).toBe(59);
    });

    it("adds the acute to chronic load to the legs, and leaves a never-trained region at zero", () => {
        const report = score(document());
        const legs = region(report.list_regions, "legs");
        expect(contributor(legs, "workload_ratio").score).toBe(100);
        expect(contributor(legs, "hard_sets").weight).toBe(0.4);
        expect(contributor(legs, "progression").score).toBe(50);
        expect(legs.score).toBe(66);
        const arms = region(report.list_regions, "arms");
        expect(contributor(arms, "hard_sets").score).toBe(30);
        expect(contributor(arms, "progression").score).toBeNull();
        expect(arms.score).toBe(53);
    });

    it("estimates the heart from aerobic minutes and strength days, and says it is estimated", () => {
        const heart = region(score(document()).list_regions, "heart");
        expect(heart.is_estimated).toBe(true);
        expect(contributor(heart, "aerobic_minutes").value).toBe("76 moderate-equivalent min this week");
        expect(contributor(heart, "strength_days").value).toBe("4 days this week");
        expect(contributor(heart, "sleep_average").score).toBeNull();
        expect(heart.score).toBe(63);
    });

    it("reads a cardio set's minutes from the workout's duration, or estimates them conservatively", () => {
        const list_sessions = document().list_sessions;
        const by_id = (id: string): Session => list_sessions.find((entry: Session) => entry.id === id) as Session;
        expect(BodyScores.aerobic_minutes(document(), by_id("run"))).toEqual({ moderate: 0, vigorous: 30 });
        expect(BodyScores.aerobic_minutes(document(), by_id("mixed"))).toEqual({ moderate: 10, vigorous: 0 });
        expect(BodyScores.aerobic_minutes(document(), by_id("rope"))).toEqual({ moderate: 0, vigorous: 3 });
        const bike = session("bike", "2026-12-27", [item("0798", sets(2, 1, null))]);
        expect(BodyScores.aerobic_minutes(document(), bike)).toEqual({ moderate: 10, vigorous: 0 });
    });

    it("counts a cardio set's own minutes, and estimates only the sets without them", () => {
        const timed = (duration_min: number | null) => cardio_set(duration_min, null);
        const run = { ...session("timed", "2026-12-27", [item("0685", [timed(25), timed(5)])]), duration_min: 60 };
        expect(BodyScores.aerobic_minutes(document(), run)).toEqual({ moderate: 0, vigorous: 30 });
        const mixed = { ...session("part", "2026-12-27", [item("0685", [timed(20)]), item("0798", [timed(null)]), item("0294", sets(3, 10, 12))]), duration_min: 60 };
        expect(BodyScores.aerobic_minutes(document(), mixed)).toEqual({ moderate: 10, vigorous: 20 });
        const untimed = session("bare", "2026-12-27", [item("0685", [timed(12)]), item("0798", sets(2, 1, null))]);
        expect(BodyScores.aerobic_minutes(document(), untimed)).toEqual({ moderate: 10, vigorous: 12 });
    });
});
