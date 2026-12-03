import { describe, expect, it } from "vitest";
import { FoodStats } from "../src/food-stats.js";
import { HealthStats } from "../src/health-stats.js";
import { HealthTime } from "../src/health-time.js";
import { SleepStats } from "../src/sleep-stats.js";
import { NOW, sample } from "./fixtures.js";

const WEEK = HealthTime.period("week", NOW);
const GOALS = { sleep_min: 480, workouts_per_week: 3, kcal: 1300, protein_g: 90 };

describe("SleepStats", () => {
    it("averages the week's nights and counts those on goal", () => {
        const summary = SleepStats.summary(sample(), WEEK, GOALS.sleep_min);
        expect(summary.nights).toBe(4);
        expect(summary.avg_duration_min).toBe(435);
        expect(summary.nights_on_goal).toBe(1);
        expect(summary.list_points).toHaveLength(7);
        expect(summary.list_points[0]?.bed_offset).toBe(300);
    });

    it("measures bedtimes after midnight as later, not earlier", () => {
        const summary = SleepStats.summary(sample(), WEEK, GOALS.sleep_min);
        expect(summary.avg_bed).toBe("23:23");
        expect(summary.bed_spread_min).toBeGreaterThan(40);
        expect(SleepStats.offset_clock(390)).toBe("00:30");
    });

    it("has no average for a week without nights", () => {
        const summary = SleepStats.summary(sample(), HealthTime.shift(WEEK, -3), GOALS.sleep_min);
        expect(summary.nights).toBe(0);
        expect(summary.avg_duration_min).toBeNull();
        expect(summary.avg_bed).toBeNull();
    });
});

describe("FoodStats", () => {
    it("adds up a day's meals", () => {
        const day = FoodStats.day(sample(), "2026-12-24");
        expect(day.meals).toBe(2);
        expect(day.kcal).toBe(1320);
        expect(day.protein_g).toBe(96);
    });

    it("averages the logged days and counts those on goal", () => {
        const summary = FoodStats.summary(sample(), WEEK, GOALS);
        expect(summary.days_logged).toBe(3);
        expect(summary.meals).toBe(4);
        expect(summary.days_on_kcal_goal).toBe(1);
        expect(summary.days_on_protein_goal).toBe(1);
        expect(summary.average.kcal).toBe(Math.round((1320 + 215 + 560) / 3));
    });
});

describe("HealthStats", () => {
    it("counts training days this week, last night and today's food", () => {
        const glance = HealthStats.glance(sample(), NOW);
        expect(glance.week_workouts).toBe(2);
        expect(glance.last_night?.id).toBe("s4");
        expect(glance.today.kcal).toBe(560);
    });

    it("sets sleep and protein on training days beside rest days", () => {
        const recent = HealthStats.recent(sample(), NOW, GOALS.sleep_min);
        expect(recent.training.workouts_7d).toBe(2);
        expect(recent.training.days_since_last).toBe(3);
        expect(recent.sleep.avg_min_before_training_28d).toBe(405);
        expect(recent.sleep.avg_min_before_rest_28d).toBe(465);
        expect(recent.food.avg_protein_g_training_days_28d).toBe(96);
        expect(recent.days_logged_28d).toEqual({ training: 4, sleep: 4, food: 3 });
    });
});
