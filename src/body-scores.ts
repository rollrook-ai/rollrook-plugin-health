import type { BodyPart } from "./exercise-library.js";
import { ExerciseLibrary } from "./exercise-library.js";
import type { Meal } from "./food-model.js";
import { FoodModel } from "./food-model.js";
import type { HealthDocument, Measurement } from "./health-model.js";
import type { HealthGoals } from "./health-sync.js";
import { HealthTime } from "./health-time.js";
import type { SleepEntry } from "./sleep-model.js";
import { SleepStats } from "./sleep-stats.js";
import { ToolInput } from "./tool-input.js";
import type { Session, SessionExercise, WorkSet } from "./workout-model.js";
import { WorkoutStats } from "./workout-stats.js";

/** A region of the body the overview scores. */
export type BodyRegion = "head" | "torso" | "abdomen" | "heart" | "arms" | "legs";

/** Sex as the Mifflin–St Jeor equation takes it. */
export type BodySex = "female" | "male";

/** What the user told Settings about their body; anything unset is null. */
export interface BodyProfile {
    height_cm: number | null;
    age_years: number | null;
    sex: BodySex | null;
    /** The weight to use when none is logged. */
    weight_kg: number | null;
}

/** One point of a scoring curve: the measured value and the score it earns. */
export interface CurvePoint {
    at: number;
    score: number;
}

/** One thing a region's score is made of. */
export interface ScoreContributor {
    key: string;
    title: string;
    /** The measured value as the breakdown writes it, or null when there is no data. */
    value: string | null;
    /** 0 to 100, or null when there is no data. */
    score: number | null;
    /** Its nominal weight in the region, 0 to 1. */
    weight: number;
    /** The weight it carries after missing contributors' weight is shared out; 0 without data. */
    share: number;
    /** The guideline it is judged against. */
    source: string;
    /** One plain change that would raise it. */
    suggestion: string;
    /** What it was judged against when the guideline could not be used, or why it has no data. */
    note: string | null;
    /** A few words naming what stood in for the guideline, as "your calorie goal", or null when the guideline was used. */
    fallback: string | null;
}

/** A region's score and how it was made. */
export interface RegionScore {
    region: BodyRegion;
    title: string;
    /** 0 to 100, or null when nothing it rests on was logged. */
    score: number | null;
    list_contributors: ScoreContributor[];
    /** The suggestion of the contributor that costs the region most, or null without a score. */
    suggestion: string | null;
    /** Whether the score rests on indirect measures. */
    is_estimated: boolean;
    /** Whether the day is still under way, so targets are prorated by the time of day. */
    is_in_progress: boolean;
}

/** Every region's score for one day, and their weighted mean. */
export interface BodyScoreReport {
    /** YYYY-MM-DD. */
    date: string;
    is_in_progress: boolean;
    overall: number | null;
    list_regions: RegionScore[];
}

/** What scoring a day reads. */
export interface BodyScoreInput {
    document: HealthDocument;
    /** YYYY-MM-DD: the day scored. */
    date: string;
    now: Date;
    profile: BodyProfile;
    goals: HealthGoals;
}

/** A region's contributors with their shares, and the score they make. */
export interface CombinedScore {
    list_contributors: ScoreContributor[];
    /** 0 to 100, or null when no contributor has data. */
    score: number | null;
}

/** A workout's aerobic minutes by effort. */
export interface AerobicMinutes {
    moderate: number;
    vigorous: number;
}

/** A contributor before its share is worked out; it names a fallback only when one stood in. */
export type ContributorDraft = Omit<ScoreContributor, "share" | "fallback"> & { fallback?: string | null };

/**
 * Scores each region of the body from 0 to 100 against published guidelines
 * for sleep, nutrition and training, from what the user logged. Each region
 * is a weighted sum of contributors on piecewise-linear curves; a contributor
 * without data is left out and its weight shared among the rest. See
 * docs/body-scores.md.
 */
export class BodyScores {
    static readonly LIST_REGIONS: readonly BodyRegion[] = ["head", "torso", "heart", "abdomen", "arms", "legs"];

    static readonly MAP_REGION_TITLES: Readonly<Record<BodyRegion, string>> = {
        head: "Head",
        torso: "Chest, back and shoulders",
        abdomen: "Abdomen",
        heart: "Heart",
        arms: "Arms",
        legs: "Legs",
    };

    /** Each region's weight in the overall score. */
    static readonly MAP_REGION_WEIGHTS: Readonly<Record<BodyRegion, number>> = {
        head: 0.2,
        heart: 0.2,
        abdomen: 0.2,
        torso: 0.14,
        legs: 0.14,
        arms: 0.12,
    };

    static readonly SCORE_MAX = 100;

    /** Days of training the hard-set, spacing and strength-day counts look back over, the day itself included. */
    static readonly WEEK_DAYS = 7;

    /** Days the progression trend looks back over. */
    static readonly TREND_DAYS = 28;

    /** Days of chronic load behind the acute week in the acute:chronic ratio. */
    static readonly CHRONIC_DAYS = 28;

    // Head: sleep and recovery

    /** Watson et al. 2015, AASM/SRS consensus (SLEEP): adults need 7 h or more; 7–9 h full marks, a gentle decline past 9.5 h. */
    static readonly LIST_SLEEP_DURATION_CURVE: readonly CurvePoint[] = [
        { at: 4 * 60, score: 0 },
        { at: 7 * 60, score: 100 },
        { at: 9.5 * 60, score: 100 },
        { at: 12 * 60, score: 60 },
    ];

    static readonly SOURCE_SLEEP_DURATION = "Watson et al. 2015, AASM and SRS consensus, SLEEP: adults need 7 hours or more";

    /** Phillips et al. 2017 and Windred et al. 2024 (SLEEP): regularity, as the spread of mid-sleep; 30 min or less full marks, 120 min none. */
    static readonly LIST_REGULARITY_CURVE: readonly CurvePoint[] = [
        { at: 30, score: 100 },
        { at: 120, score: 0 },
    ];

    static readonly SOURCE_REGULARITY = "Phillips et al. 2017, Sleep Regularity Index; Windred et al. 2024, SLEEP: regularity predicts mortality better than duration";

    /** Regularity needs at least this many nights with bed and wake times. */
    static readonly REGULARITY_MIN_NIGHTS = 3;

    /** Mid-sleep from 02:00 to 04:00 earns full marks, as minutes from 18:00 the evening before. */
    static readonly MID_SLEEP_FROM = 8 * 60;

    static readonly MID_SLEEP_TO = 10 * 60;

    /** Roenneberg's chronotype work (mid-sleep on free days): the score falls with the minutes outside 02:00–04:00. */
    static readonly LIST_TIMING_CURVE: readonly CurvePoint[] = [
        { at: 0, score: 100 },
        { at: 240, score: 0 },
    ];

    static readonly SOURCE_TIMING = "Roenneberg et al. 2007, mid-sleep and chronotype: most adults' mid-sleep falls between 02:00 and 04:00";

    /** Buysse et al. 1989, PSQI subjective sleep quality: 1 to 5 mapped linearly. */
    static readonly LIST_QUALITY_CURVE: readonly CurvePoint[] = [
        { at: 1, score: 0 },
        { at: 5, score: 100 },
    ];

    static readonly SOURCE_QUALITY = "Buysse et al. 1989, Pittsburgh Sleep Quality Index, subjective quality component";

    // Abdomen: nutrition and metabolism

    /** Mifflin et al. 1990: BMR = 10 × kg + 6.25 × cm − 5 × years + 5 (men) or − 161 (women). */
    static readonly MIFFLIN_KG = 10;

    static readonly MIFFLIN_CM = 6.25;

    static readonly MIFFLIN_YEARS = 5;

    static readonly MAP_MIFFLIN_SEX: Readonly<Record<BodySex, number>> = { male: 5, female: -161 };

    /** FAO/WHO/UNU 2004 activity levels, by training days logged in the week: sedentary, light, moderate, very active. */
    static readonly LIST_ACTIVITY_FACTORS: readonly CurvePoint[] = [
        { at: 0, score: 1.2 },
        { at: 1, score: 1.375 },
        { at: 3, score: 1.55 },
        { at: 6, score: 1.725 },
    ];

    static readonly SOURCE_ENERGY = "Mifflin et al. 1990 resting energy × FAO/WHO/UNU 2004 activity factor from the week's training";

    /** Intake within 10% of the need earns full marks, 30% off earns none. */
    static readonly LIST_ENERGY_CURVE: readonly CurvePoint[] = [
        { at: 0.1, score: 100 },
        { at: 0.3, score: 0 },
    ];

    /** Morton et al. 2018 meta-analysis (Br J Sports Med): gains plateau at about 1.6 g of protein per kg a day. */
    static readonly PROTEIN_G_PER_KG = 1.6;

    static readonly LIST_PROTEIN_CURVE: readonly CurvePoint[] = [
        { at: 0.5, score: 0 },
        { at: 1, score: 100 },
    ];

    static readonly SOURCE_PROTEIN = "Morton et al. 2018 meta-analysis, Br J Sports Med: about 1.6 g per kg a day";

    /** Schoenfeld & Aragon 2018 (JISSN): 0.3 to 0.4 g per kg per meal, over 3 to 4 meals. */
    static readonly MEAL_PROTEIN_G_PER_KG = 0.3;

    /** Moore et al. 2009: about 25 g a meal, when no body weight is known. */
    static readonly MEAL_PROTEIN_FALLBACK_G = 25;

    static readonly PROTEIN_MEALS_TARGET = 3;

    static readonly SOURCE_DISTRIBUTION = "Schoenfeld and Aragon 2018, JISSN: 0.3–0.4 g per kg in each of 3–4 meals";

    /** The last meal ending 3 h or more before bed earns full marks, 1 h or less none. */
    static readonly LIST_LAST_MEAL_CURVE: readonly CurvePoint[] = [
        { at: 60, score: 0 },
        { at: 180, score: 100 },
    ];

    /** A meal is taken to end this long after it starts. */
    static readonly MEAL_LENGTH_MIN = 20;

    static readonly SOURCE_LAST_MEAL = "Chung et al. 2020 and the late-eating literature: finish the last meal 3 hours or more before bed";

    /** Today's targets grow from nothing at 07:00 to the whole day's at 21:00. */
    static readonly EATING_FROM_MIN = 7 * 60;

    static readonly EATING_TO_MIN = 21 * 60;

    // Arms, legs and torso: resistance training

    /** Schoenfeld et al. 2017 and Pelland et al. 2024: 10–20 hard sets per muscle group a week; proportional below 10, declining past 25. */
    static readonly LIST_HARD_SETS_CURVE: readonly CurvePoint[] = [
        { at: 0, score: 0 },
        { at: 10, score: 100 },
        { at: 25, score: 100 },
        { at: 40, score: 50 },
    ];

    static readonly SOURCE_HARD_SETS = "Schoenfeld et al. 2017 dose–response; Pelland et al. 2024 meta-analysis: 10–20 hard sets per muscle group a week";

    /** A work set this close to failure or closer, or with no RIR said, is hard. */
    static readonly HARD_SET_MAX_RIR = 3;

    /** Hard sessions for one region closer than this lose recovery points. */
    static readonly RECOVERY_MIN_HOURS = 48;

    static readonly RECOVERY_PENALTY = 25;

    /** Days since a region was last trained, against points lost: none up to 7, all by 14. */
    static readonly LIST_DETRAINING_CURVE: readonly CurvePoint[] = [
        { at: 7, score: 0 },
        { at: 14, score: 100 },
    ];

    static readonly SOURCE_RECOVERY = "ACSM 2009 progression position stand: 48 hours between hard sessions for a muscle group, and each trained weekly";

    /** The four-week change in estimated one-rep max: −5% none, flat half, +2.5% full marks. */
    static readonly LIST_PROGRESSION_CURVE: readonly CurvePoint[] = [
        { at: -0.05, score: 0 },
        { at: 0, score: 50 },
        { at: 0.025, score: 100 },
    ];

    static readonly SOURCE_PROGRESSION = "Epley estimated one-rep max over 4 weeks; ACSM 2009 progressive overload";

    /** Gabbett 2016 (Br J Sports Med): an acute:chronic workload ratio of 0.8–1.3 is the sweet spot. */
    static readonly LIST_ACWR_CURVE: readonly CurvePoint[] = [
        { at: 0.3, score: 0 },
        { at: 0.8, score: 100 },
        { at: 1.3, score: 100 },
        { at: 2, score: 0 },
    ];

    static readonly SOURCE_ACWR = "Gabbett 2016, Br J Sports Med: acute:chronic workload 0.8–1.3";

    static readonly MAP_TRAINING_GROUPS: Readonly<Record<"torso" | "arms" | "legs", readonly (readonly BodyPart[])[]>> = {
        torso: [["chest"], ["back"], ["shoulders"]],
        arms: [["upper arms", "lower arms"]],
        legs: [["upper legs", "lower legs"]],
    };

    // Heart: cardiorespiratory, indirect

    /** WHO 2020 guidelines: 150–300 min moderate or 75–150 min vigorous aerobic activity a week; a vigorous minute counts two. */
    static readonly LIST_AEROBIC_CURVE: readonly CurvePoint[] = [
        { at: 0, score: 0 },
        { at: 150, score: 100 },
    ];

    static readonly VIGOROUS_FACTOR = 2;

    static readonly SOURCE_AEROBIC = "WHO 2020 guidelines: 150–300 min moderate or 75–150 min vigorous a week";

    /** WHO 2020 guidelines: muscle-strengthening on 2 or more days a week. */
    static readonly LIST_STRENGTH_DAYS_CURVE: readonly CurvePoint[] = [
        { at: 0, score: 0 },
        { at: 2, score: 100 },
    ];

    static readonly SOURCE_STRENGTH_DAYS = "WHO 2020 guidelines: muscle-strengthening on 2 or more days a week";

    /** A set of steady cardio (a run, a ride) with no time known counts this many minutes. */
    static readonly STEADY_SET_MIN = 5;

    /** A set of an interval drill (burpees, jumps) counts this many minutes. */
    static readonly INTERVAL_SET_MIN = 1;

    /** The library's cardio done at vigorous effort; the rest is moderate. */
    static readonly SET_VIGOROUS_CARDIO: ReadonlySet<string> = new Set([
        "0501", "0630", "0684", "0685", "1160", "1201", "2138", "2612", "3219", "3220", "3222", "3223", "3224", "3361", "3636", "3637", "3638", "3656",
    ]);

    /** The library's steady cardio, logged as sets of several minutes; the rest are short drills. */
    static readonly SET_STEADY_CARDIO: ReadonlySet<string> = new Set([
        "0684", "0685", "0798", "2138", "2141", "2311", "2331", "3637", "3656", "3666",
    ]);

    static readonly HEART_ESTIMATE_NOTE = "Estimated from aerobic training and sleep: there is no heart-rate data.";

    /**
     * Score every region for a day.
     *
     * @param input - the document, the day, the moment, the body profile and the goals
     * @returns each region's score and contributors, and the overall score
     */
    static score(input: BodyScoreInput): BodyScoreReport {
        const is_in_progress = input.date === HealthTime.date_key(input.now);
        const list_regions = [
            BodyScores.region("head", BodyScores.head(input), { is_estimated: false, is_in_progress: false }),
            BodyScores.region("torso", BodyScores.training(input, "torso"), { is_estimated: false, is_in_progress: false }),
            BodyScores.region("heart", BodyScores.heart(input), { is_estimated: true, is_in_progress: false }),
            BodyScores.region("abdomen", BodyScores.abdomen(input, is_in_progress), { is_estimated: false, is_in_progress }),
            BodyScores.region("arms", BodyScores.training(input, "arms"), { is_estimated: false, is_in_progress: false }),
            BodyScores.region("legs", BodyScores.training(input, "legs"), { is_estimated: false, is_in_progress: false }),
        ];
        let weighted = 0;
        let total_weight = 0;
        for (const region of list_regions) {
            if (region.score !== null) {
                weighted += region.score * BodyScores.MAP_REGION_WEIGHTS[region.region];
                total_weight += BodyScores.MAP_REGION_WEIGHTS[region.region];
            }
        }
        return {
            date: input.date,
            is_in_progress,
            overall: total_weight === 0 ? null : Math.round(weighted / total_weight),
            list_regions,
        };
    }

    /**
     * Read a piecewise-linear curve, flat beyond its ends.
     *
     * @param list_points - the curve's points, in rising order of `at`
     * @param value - the measured value
     * @returns the score at the value
     */
    static curve(list_points: readonly CurvePoint[], value: number): number {
        const first = list_points[0];
        const last = list_points[list_points.length - 1];
        if (first === undefined || last === undefined) {
            return 0;
        }
        if (value <= first.at) {
            return first.score;
        }
        if (value >= last.at) {
            return last.score;
        }
        let result = last.score;
        for (let index = 1; index < list_points.length; index += 1) {
            const low = list_points[index - 1];
            const high = list_points[index];
            if (low !== undefined && high !== undefined && value <= high.at) {
                result = low.score + ((value - low.at) / (high.at - low.at)) * (high.score - low.score);
                break;
            }
        }
        return result;
    }

    /**
     * Combine contributors into a region's score, sharing the weight of those without data among the rest.
     *
     * @param list_drafts - the contributors
     * @returns them with their shares, and the score, or null when none has data
     */
    static combine(list_drafts: readonly ContributorDraft[]): CombinedScore {
        const weight_with_data = list_drafts.reduce((sum: number, draft: ContributorDraft) => draft.score === null ? sum : sum + draft.weight, 0);
        const list_contributors = list_drafts.map((draft: ContributorDraft) => ({
            ...draft,
            score: draft.score === null ? null : Math.round(draft.score),
            fallback: draft.score === null ? null : draft.fallback ?? null,
            share: draft.score === null || weight_with_data === 0 ? 0 : Math.round((draft.weight / weight_with_data) * 1000) / 1000,
        }));
        if (weight_with_data === 0) {
            return { list_contributors, score: null };
        }
        const score = list_drafts.reduce((sum: number, draft: ContributorDraft) => draft.score === null ? sum : sum + draft.score * draft.weight, 0) / weight_with_data;
        return { list_contributors, score: Math.round(score) };
    }

    /**
     * @param now - the current moment
     * @returns the share of today's eating window gone, 0 to 1
     */
    static day_fraction(now: Date): number {
        const minutes = now.getHours() * HealthTime.MINUTES_PER_HOUR + now.getMinutes();
        const fraction = (minutes - BodyScores.EATING_FROM_MIN) / (BodyScores.EATING_TO_MIN - BodyScores.EATING_FROM_MIN);
        return Math.min(1, Math.max(0, fraction));
    }

    /**
     * @param list_measurements - the logged measurements
     * @param date - YYYY-MM-DD
     * @returns the latest weight logged on or before the day, or null
     */
    static logged_weight(list_measurements: readonly Measurement[], date: string): number | null {
        let latest: Measurement | null = null;
        for (const measurement of list_measurements) {
            if (measurement.weight_kg !== null && measurement.date <= date && (latest === null || measurement.date > latest.date)) {
                latest = measurement;
            }
        }
        return latest?.weight_kg ?? null;
    }

    /**
     * @param set - a set
     * @returns whether it is a hard set: a work set with RIR 3 or less, or no RIR said
     */
    static is_hard(set: WorkSet): boolean {
        return set.kind === "work" && (set.rir === null || set.rir <= BodyScores.HARD_SET_MAX_RIR);
    }

    private static region(region: BodyRegion, list_drafts: ContributorDraft[], flags: { is_estimated: boolean; is_in_progress: boolean }): RegionScore {
        const { list_contributors, score } = BodyScores.combine(list_drafts);
        let worst: ScoreContributor | null = null;
        for (const contributor of list_contributors) {
            if (contributor.score !== null && (worst === null || contributor.share * (BodyScores.SCORE_MAX - contributor.score) > worst.share * (BodyScores.SCORE_MAX - (worst.score ?? 0)))) {
                worst = contributor;
            }
        }
        return {
            region,
            title: BodyScores.MAP_REGION_TITLES[region],
            score,
            list_contributors,
            suggestion: worst === null ? null : worst.suggestion,
            is_estimated: flags.is_estimated,
            is_in_progress: flags.is_in_progress,
        };
    }

    private static nights(document: HealthDocument, from: string, to: string): SleepEntry[] {
        return document.list_sleep.filter((entry: SleepEntry) => entry.date >= from && entry.date <= to);
    }

    private static mid_sleep(entry: SleepEntry): number | null {
        if (entry.bed_at === null || entry.wake_at === null) {
            return null;
        }
        return (SleepStats.offset(entry, entry.bed_at) + SleepStats.offset(entry, entry.wake_at)) / 2;
    }

    private static head(input: BodyScoreInput): ContributorDraft[] {
        const window_from = HealthTime.shift_key(input.date, -BodyScores.WEEK_DAYS);
        const week_from = HealthTime.shift_key(input.date, 1 - BodyScores.WEEK_DAYS);
        const list_window = BodyScores.nights(input.document, window_from, input.date);
        const list_week = BodyScores.nights(input.document, week_from, input.date);
        const mean_duration = SleepStats.mean(list_window.map((entry: SleepEntry) => entry.duration_min));
        const list_week_mids = list_week.flatMap((entry: SleepEntry) => {
            const mid = BodyScores.mid_sleep(entry);
            return mid === null ? [] : [mid];
        });
        const list_window_mids = list_window.flatMap((entry: SleepEntry) => {
            const mid = BodyScores.mid_sleep(entry);
            return mid === null ? [] : [mid];
        });
        const spread = list_week_mids.length >= BodyScores.REGULARITY_MIN_NIGHTS ? SleepStats.spread(list_week_mids) : null;
        const mean_mid = SleepStats.mean(list_window_mids);
        const distance = mean_mid === null ? null : Math.max(0, BodyScores.MID_SLEEP_FROM - mean_mid, mean_mid - BodyScores.MID_SLEEP_TO);
        const mean_quality = SleepStats.mean(list_window.flatMap((entry: SleepEntry) => entry.quality === null ? [] : [entry.quality]));
        return [
            {
                key: "sleep_duration",
                title: "Sleep duration",
                value: mean_duration === null ? null : `${HealthTime.duration_text(mean_duration)} a night`,
                score: mean_duration === null ? null : BodyScores.curve(BodyScores.LIST_SLEEP_DURATION_CURVE, mean_duration),
                weight: 0.4,
                source: BodyScores.SOURCE_SLEEP_DURATION,
                suggestion: mean_duration !== null && mean_duration > 9.5 * 60
                    ? "You are sleeping long; if you still feel tired, mention it to a doctor."
                    : "Give yourself a window of 8 hours in bed so you sleep at least 7.",
                note: mean_duration === null ? "No nights logged in the last 8 days." : null,
            },
            {
                key: "sleep_regularity",
                title: "Regularity",
                value: spread === null ? null : `Mid-sleep varies by ${Math.round(spread)} min`,
                score: spread === null ? null : BodyScores.curve(BodyScores.LIST_REGULARITY_CURVE, spread),
                weight: 0.3,
                source: BodyScores.SOURCE_REGULARITY,
                suggestion: "Go to bed and get up within the same half hour every day, weekends included.",
                note: spread === null ? `Needs ${BodyScores.REGULARITY_MIN_NIGHTS} nights with bed and wake times this week.` : null,
            },
            {
                key: "sleep_timing",
                title: "Timing",
                value: mean_mid === null ? null : `Mid-sleep at ${SleepStats.offset_clock(mean_mid)}`,
                score: distance === null ? null : BodyScores.curve(BodyScores.LIST_TIMING_CURVE, distance),
                weight: 0.15,
                source: BodyScores.SOURCE_TIMING,
                suggestion: mean_mid !== null && mean_mid > BodyScores.MID_SLEEP_TO
                    ? "Move bedtime earlier by 15 minutes every few days."
                    : "Your sleep sits early; a slightly later bedtime would centre it.",
                note: mean_mid === null ? "Needs bed and wake times." : null,
            },
            {
                key: "sleep_quality",
                title: "How you rated it",
                value: mean_quality === null ? null : `${Math.round(mean_quality * 10) / 10} of 5`,
                score: mean_quality === null ? null : BodyScores.curve(BodyScores.LIST_QUALITY_CURVE, mean_quality),
                weight: 0.15,
                source: BodyScores.SOURCE_QUALITY,
                suggestion: "Keep the bedroom dark, cool and quiet, and stop caffeine after midday.",
                note: mean_quality === null ? "No night was rated." : null,
            },
        ];
    }

    private static abdomen(input: BodyScoreInput, is_in_progress: boolean): ContributorDraft[] {
        const list_meals = input.document.list_meals.filter((meal: Meal) => meal.date === input.date);
        const totals = FoodModel.totals(list_meals.flatMap((meal: Meal) => meal.list_items));
        const fraction = is_in_progress ? BodyScores.day_fraction(input.now) : 1;
        const weight_kg = BodyScores.logged_weight(input.document.list_measurements, input.date) ?? input.profile.weight_kg;
        const training_days = BodyScores.training_days(input.document, input.date);
        const need = BodyScores.energy_need(input.profile, weight_kg, training_days);
        const kcal_target = need ?? input.goals.kcal;
        const protein_need = weight_kg === null ? null : weight_kg * BodyScores.PROTEIN_G_PER_KG;
        const protein_target = protein_need ?? input.goals.protein_g;
        const energy_deviation = totals.kcal === null || kcal_target === null || list_meals.length === 0 ? null : BodyScores.deviation(totals.kcal, kcal_target, fraction);
        const protein_ratio = totals.protein_g === null || protein_target === null || list_meals.length === 0
            ? null
            : 1 + Math.min(0, BodyScores.deviation(totals.protein_g, protein_target, fraction));
        const prorated = is_in_progress ? " so far" : "";
        return [
            {
                key: "energy",
                title: "Energy",
                value: energy_deviation === null || totals.kcal === null || kcal_target === null
                    ? null
                    : `${BodyScores.number(totals.kcal)} of ${BodyScores.number(kcal_target)} kcal${prorated}`,
                score: energy_deviation === null ? null : BodyScores.curve(BodyScores.LIST_ENERGY_CURVE, Math.abs(energy_deviation)),
                weight: 0.35,
                source: BodyScores.SOURCE_ENERGY,
                suggestion: energy_deviation !== null && energy_deviation > 0
                    ? "Trim one snack or a portion of rice or pasta to come back within 10% of your needs."
                    : "Add a snack or a larger portion at dinner to come within 10% of your needs.",
                fallback: need === null ? "your calorie goal" : null,
                note: list_meals.length === 0
                    ? "No meals logged on this day."
                    : need === null
                        ? kcal_target === null
                            ? "Set height, age, sex and body weight in Settings, or a calorie goal, to judge energy."
                            : "Judged against your calorie goal: set height, age, sex and body weight in Settings to judge it against your estimated needs."
                        : null,
            },
            {
                key: "protein",
                title: "Protein",
                value: protein_ratio === null || totals.protein_g === null || protein_target === null
                    ? null
                    : `${Math.round(totals.protein_g)} of ${Math.round(protein_target)} g${prorated}`,
                score: protein_ratio === null ? null : BodyScores.curve(BodyScores.LIST_PROTEIN_CURVE, protein_ratio),
                weight: 0.35,
                source: BodyScores.SOURCE_PROTEIN,
                suggestion: "Add a palm-sized portion of meat, fish, tofu or eggs, or a protein shake.",
                fallback: protein_need === null ? "your protein goal" : null,
                note: list_meals.length === 0
                    ? "No meals logged on this day."
                    : protein_need === null
                        ? input.goals.protein_g === null
                            ? "Set your body weight, or a protein goal, in Settings to judge protein."
                            : "Judged against your protein goal: set your body weight in Settings to judge it at 1.6 g per kg."
                        : null,
            },
            BodyScores.distribution(list_meals, weight_kg, input.goals.protein_g, fraction),
            BodyScores.last_meal(input, list_meals, is_in_progress),
        ];
    }

    private static deviation(intake: number, target: number, fraction: number): number {
        if (target <= 0) {
            return 0;
        }
        const prorated = target * fraction;
        if (intake < prorated) {
            return (intake - prorated) / target;
        }
        if (intake > target) {
            return (intake - target) / target;
        }
        return 0;
    }

    private static energy_need(profile: BodyProfile, weight_kg: number | null, training_days: number): number | null {
        if (weight_kg === null || profile.height_cm === null || profile.age_years === null || profile.sex === null) {
            return null;
        }
        const resting = BodyScores.MIFFLIN_KG * weight_kg
            + BodyScores.MIFFLIN_CM * profile.height_cm
            - BodyScores.MIFFLIN_YEARS * profile.age_years
            + BodyScores.MAP_MIFFLIN_SEX[profile.sex];
        return Math.round(resting * BodyScores.activity_factor(training_days));
    }

    /**
     * @param training_days - days with training logged in the week
     * @returns the activity factor: 1.2, 1.375, 1.55 or 1.725
     */
    static activity_factor(training_days: number): number {
        let factor = BodyScores.LIST_ACTIVITY_FACTORS[0]?.score ?? 1;
        for (const point of BodyScores.LIST_ACTIVITY_FACTORS) {
            if (training_days >= point.at) {
                factor = point.score;
            }
        }
        return factor;
    }

    private static training_days(document: HealthDocument, date: string): number {
        const from = HealthTime.shift_key(date, 1 - BodyScores.WEEK_DAYS);
        return new Set(document.list_sessions.filter((session: Session) => session.date >= from && session.date <= date).map((session: Session) => session.date)).size;
    }

    private static distribution(list_meals: readonly Meal[], weight_kg: number | null, protein_goal: number | null, fraction: number): ContributorDraft {
        const threshold = weight_kg !== null
            ? weight_kg * BodyScores.MEAL_PROTEIN_G_PER_KG
            : protein_goal !== null
                ? protein_goal / (BodyScores.PROTEIN_MEALS_TARGET + 1)
                : BodyScores.MEAL_PROTEIN_FALLBACK_G;
        const list_protein = list_meals.flatMap((meal: Meal) => {
            const protein = FoodModel.totals(meal.list_items).protein_g;
            return protein === null ? [] : [protein];
        });
        const good = list_protein.filter((protein: number) => protein >= threshold).length;
        const expected = Math.max(1, Math.round(BodyScores.PROTEIN_MEALS_TARGET * fraction));
        const has_data = list_protein.length > 0;
        return {
            key: "protein_distribution",
            title: "Protein spread",
            value: has_data ? `${good} ${good === 1 ? "meal" : "meals"} with ${Math.round(threshold)} g or more` : null,
            score: has_data ? Math.min(1, good / expected) * BodyScores.SCORE_MAX : null,
            weight: 0.15,
            source: BodyScores.SOURCE_DISTRIBUTION,
            suggestion: `Put about ${Math.round(threshold)} g of protein in each of three or four meals rather than most of it in one.`,
            fallback: weight_kg !== null ? null : protein_goal !== null ? "a quarter of your protein goal" : "25 g a meal",
            note: !has_data
                ? "No meal with protein logged on this day."
                : weight_kg !== null
                    ? null
                    : protein_goal !== null
                        ? "Judged against a quarter of your protein goal: set your body weight in Settings to judge it at 0.3 g per kg."
                        : "Judged against 25 g a meal: set your body weight in Settings to judge it at 0.3 g per kg.",
        };
    }

    private static last_meal(input: BodyScoreInput, list_meals: readonly Meal[], is_in_progress: boolean): ContributorDraft {
        const base: Omit<ContributorDraft, "value" | "score" | "note"> = {
            key: "last_meal",
            title: "Last meal before bed",
            weight: 0.15,
            source: BodyScores.SOURCE_LAST_MEAL,
            suggestion: "Finish dinner three hours before you go to bed.",
        };
        const list_clocks = list_meals.flatMap((meal: Meal) => meal.time === null ? [] : [HealthTime.clock_minutes(meal.time)]);
        if (is_in_progress) {
            return { ...base, value: null, score: null, note: "Judged once the day is over." };
        }
        if (list_clocks.length === 0) {
            return { ...base, value: null, score: null, note: "No meal with a time logged on this day." };
        }
        const meal_end = Math.max(...list_clocks) + BodyScores.MEAL_LENGTH_MIN;
        const evening_start = SleepStats.EVENING_HOUR * HealthTime.MINUTES_PER_HOUR;
        const that_night = input.document.list_sleep.find((entry: SleepEntry) => entry.date === HealthTime.shift_key(input.date, 1));
        let bed: number | null = null;
        let note: string | null = null;
        let fallback: string | null = null;
        if (that_night !== undefined && that_night.bed_at !== null) {
            bed = evening_start + SleepStats.offset(that_night, that_night.bed_at);
        } else {
            const list_offsets = BodyScores.nights(input.document, HealthTime.shift_key(input.date, -BodyScores.WEEK_DAYS), input.date)
                .flatMap((entry: SleepEntry) => entry.bed_at === null ? [] : [SleepStats.offset(entry, entry.bed_at)]);
            const mean_offset = SleepStats.mean(list_offsets);
            if (mean_offset !== null) {
                bed = evening_start + mean_offset;
                note = "That night's bedtime is not logged; your usual bedtime is used.";
                fallback = "your usual bedtime";
            }
        }
        if (bed === null) {
            return { ...base, value: null, score: null, note: "Needs that night's bedtime." };
        }
        const gap = bed - meal_end;
        return {
            ...base,
            value: `${HealthTime.duration_text(Math.max(0, gap))} before bed`,
            score: BodyScores.curve(BodyScores.LIST_LAST_MEAL_CURVE, gap),
            note,
            fallback,
        };
    }

    private static exercise_part(document: HealthDocument, item: SessionExercise): BodyPart | null {
        return ExerciseLibrary.find(document.list_exercises, item.exercise_id)?.body_part ?? null;
    }

    private static sessions(document: HealthDocument, from: string, to: string): Session[] {
        return document.list_sessions.filter((session: Session) => session.date >= from && session.date <= to);
    }

    private static hard_sets(document: HealthDocument, list_sessions: readonly Session[], list_parts: readonly BodyPart[]): number {
        let count = 0;
        for (const session of list_sessions) {
            for (const item of session.list_exercises) {
                const part = BodyScores.exercise_part(document, item);
                if (part !== null && list_parts.includes(part)) {
                    count += item.list_sets.filter((set: WorkSet) => BodyScores.is_hard(set)).length;
                }
            }
        }
        return count;
    }

    private static session_hours(session: Session): number {
        const clock = session.started_at ?? "12:00";
        return HealthTime.moment_start(HealthTime.moment(session.date, clock)).getTime() / 3_600_000;
    }

    private static training(input: BodyScoreInput, region: "torso" | "arms" | "legs"): ContributorDraft[] {
        const document = input.document;
        const date = input.date;
        const list_groups = BodyScores.MAP_TRAINING_GROUPS[region];
        const list_parts = list_groups.flat();
        const list_trend = BodyScores.sessions(document, HealthTime.shift_key(date, 1 - BodyScores.TREND_DAYS), date);
        const list_week = BodyScores.sessions(document, HealthTime.shift_key(date, 1 - BodyScores.WEEK_DAYS), date);
        const has_training = list_trend.length > 0;
        const no_training = "No workouts logged in the last 4 weeks.";
        const list_group_sets = list_groups.map((list_group: readonly BodyPart[]) => BodyScores.hard_sets(document, list_week, list_group));
        const sets_score = list_group_sets.reduce((sum: number, sets: number) => sum + BodyScores.curve(BodyScores.LIST_HARD_SETS_CURVE, sets), 0) / list_group_sets.length;
        const sets_value = list_groups.length === 1
            ? `${ToolInput.count_text(list_group_sets[0] ?? 0, "hard set")} this week`
            : list_groups.map((list_group: readonly BodyPart[], index: number) => `${ExerciseLibrary.MAP_BODY_PART_TITLES[list_group[0] ?? "chest"]} ${list_group_sets[index] ?? 0}`).join(", ") + " hard sets";
        const list_drafts: ContributorDraft[] = [
            {
                key: "hard_sets",
                title: "Weekly hard sets",
                value: has_training ? sets_value : null,
                score: has_training ? sets_score : null,
                weight: region === "legs" ? 0.4 : 0.5,
                source: BodyScores.SOURCE_HARD_SETS,
                suggestion: list_group_sets.some((sets: number) => sets > 25)
                    ? "Cut back towards 20 hard sets a week for each muscle group; more adds fatigue, not muscle."
                    : "Work up to 10 hard sets a week for each muscle group here, across two sessions.",
                note: has_training ? null : no_training,
            },
            BodyScores.recovery(document, date, list_trend, list_parts, has_training),
            BodyScores.progression(document, date, list_trend, list_parts, has_training),
        ];
        if (region === "legs") {
            list_drafts[1] = { ...(list_drafts[1] as ContributorDraft), weight: 0.2 };
            list_drafts[2] = { ...(list_drafts[2] as ContributorDraft), weight: 0.2 };
            list_drafts.push(BodyScores.workload_ratio(document, date, list_parts));
        }
        return list_drafts;
    }

    private static recovery(document: HealthDocument, date: string, list_trend: readonly Session[], list_parts: readonly BodyPart[], has_training: boolean): ContributorDraft {
        const week_from = HealthTime.shift_key(date, 1 - BodyScores.WEEK_DAYS);
        const list_hard = list_trend
            .filter((session: Session) => BodyScores.hard_sets(document, [session], list_parts) > 0)
            .sort((a: Session, b: Session) => BodyScores.session_hours(a) - BodyScores.session_hours(b));
        const list_week_hard = list_hard.filter((session: Session) => session.date >= week_from);
        let close = 0;
        for (let index = 1; index < list_week_hard.length; index += 1) {
            const earlier = list_week_hard[index - 1];
            const later = list_week_hard[index];
            if (earlier !== undefined && later !== undefined && BodyScores.session_hours(later) - BodyScores.session_hours(earlier) < BodyScores.RECOVERY_MIN_HOURS) {
                close += 1;
            }
        }
        const last = list_hard[list_hard.length - 1];
        const days_since = last === undefined ? null : HealthTime.days_between(date, last.date);
        const detraining = days_since === null
            ? BodyScores.SCORE_MAX
            : BodyScores.curve(BodyScores.LIST_DETRAINING_CURVE, days_since);
        const score = Math.max(0, BodyScores.SCORE_MAX - close * BodyScores.RECOVERY_PENALTY - detraining);
        const value = days_since === null
            ? "Not trained in 4 weeks"
            : close > 0
                ? `${close} ${close === 1 ? "session" : "sessions"} under 48 h apart`
                : days_since === 0
                    ? "Trained today"
                    : `Last trained ${days_since} ${days_since === 1 ? "day" : "days"} ago`;
        return {
            key: "recovery",
            title: "Recovery spacing",
            value: has_training ? value : null,
            score: has_training ? score : null,
            weight: 0.25,
            source: BodyScores.SOURCE_RECOVERY,
            suggestion: close > 0
                ? "Leave two days between hard sessions for the same muscles."
                : "Train these muscles at least once a week so they keep what they gained.",
            note: has_training ? null : "No workouts logged in the last 4 weeks.",
        };
    }

    private static progression(document: HealthDocument, date: string, list_trend: readonly Session[], list_parts: readonly BodyPart[], has_training: boolean): ContributorDraft {
        const half_from = HealthTime.shift_key(date, 1 - BodyScores.TREND_DAYS / 2);
        const map_early = new Map<string, number>();
        const map_late = new Map<string, number>();
        for (const session of list_trend) {
            for (const item of session.list_exercises) {
                const part = BodyScores.exercise_part(document, item);
                if (part === null || !list_parts.includes(part)) {
                    continue;
                }
                const best = WorkoutStats.entry(session, item).best_e1rm;
                if (best === null) {
                    continue;
                }
                const map_half = session.date >= half_from ? map_late : map_early;
                map_half.set(item.exercise_id, Math.max(map_half.get(item.exercise_id) ?? 0, best));
            }
        }
        const list_changes: number[] = [];
        for (const [exercise_id, early] of map_early) {
            const late = map_late.get(exercise_id);
            if (late !== undefined && early > 0) {
                list_changes.push(late / early - 1);
            }
        }
        const change = list_changes.length === 0 ? null : list_changes.reduce((sum: number, value: number) => sum + value, 0) / list_changes.length;
        const percent = change === null ? "" : `${change >= 0 ? "+" : "−"}${Math.abs(Math.round(change * 1000) / 10)}%`;
        return {
            key: "progression",
            title: "Progression",
            value: change === null ? null : `${percent} estimated 1RM over 4 weeks, ${list_changes.length} ${list_changes.length === 1 ? "lift" : "lifts"}`,
            score: change === null ? null : BodyScores.curve(BodyScores.LIST_PROGRESSION_CURVE, change),
            weight: 0.25,
            source: BodyScores.SOURCE_PROGRESSION,
            suggestion: "Add a rep or a small step of weight to one lift each week.",
            note: change !== null ? null : has_training ? "Needs a loaded lift done in both halves of the last 4 weeks." : "No workouts logged in the last 4 weeks.",
        };
    }

    private static workload_ratio(document: HealthDocument, date: string, list_parts: readonly BodyPart[]): ContributorDraft {
        const week_from = HealthTime.shift_key(date, 1 - BodyScores.WEEK_DAYS);
        const chronic_from = HealthTime.shift_key(week_from, -BodyScores.CHRONIC_DAYS);
        const acute = BodyScores.hard_sets(document, BodyScores.sessions(document, week_from, date), list_parts);
        const chronic_total = BodyScores.hard_sets(document, BodyScores.sessions(document, chronic_from, HealthTime.shift_key(week_from, -1)), list_parts);
        const chronic = chronic_total / (BodyScores.CHRONIC_DAYS / BodyScores.WEEK_DAYS);
        const ratio = chronic > 0 ? acute / chronic : null;
        return {
            key: "workload_ratio",
            title: "Acute to chronic load",
            value: ratio === null ? null : `${Math.round(ratio * 100) / 100} (this week's hard sets over the 4 weeks before)`,
            score: ratio === null ? null : BodyScores.curve(BodyScores.LIST_ACWR_CURVE, ratio),
            weight: 0.2,
            source: BodyScores.SOURCE_ACWR,
            suggestion: ratio !== null && ratio > 1.3
                ? "Ease this week's leg work back towards your usual; sudden jumps raise injury risk."
                : "Build leg work back up gradually, about 10% a week.",
            note: ratio === null ? "Needs leg training in the 4 weeks before this one." : null,
        };
    }

    /**
     * A cardio set with a duration counts its own minutes. A set logged
     * without one, as before sets carried a duration, is estimated: from the
     * workout's length left after the timed sets, shared by work sets, or
     * else conservatively per set.
     *
     * @param document - the document
     * @param session - a workout
     * @returns its aerobic minutes, moderate and vigorous
     */
    static aerobic_minutes(document: HealthDocument, session: Session): AerobicMinutes {
        const list_cardio = session.list_exercises.filter((item: SessionExercise) => BodyScores.exercise_part(document, item) === "cardio");
        if (list_cardio.length === 0) {
            return { moderate: 0, vigorous: 0 };
        }
        const list_work = session.list_exercises.flatMap((item: SessionExercise) => item.list_sets.filter((set: WorkSet) => set.kind === "work"));
        const timed_total = list_work.reduce((sum: number, set: WorkSet) => sum + (set.duration_min ?? 0), 0);
        const untimed_total = list_work.filter((set: WorkSet) => set.duration_min === null).length;
        let moderate = 0;
        let vigorous = 0;
        for (const item of list_cardio) {
            const list_sets = item.list_sets.filter((set: WorkSet) => set.kind === "work");
            const untimed = list_sets.filter((set: WorkSet) => set.duration_min === null).length;
            let minutes = list_sets.reduce((sum: number, set: WorkSet) => sum + (set.duration_min ?? 0), 0);
            if (untimed > 0) {
                const remaining = session.duration_min === null ? null : Math.max(0, session.duration_min - timed_total);
                if (remaining !== null && untimed_total > 0) {
                    minutes += remaining * (untimed / untimed_total);
                } else {
                    minutes += untimed * (BodyScores.SET_STEADY_CARDIO.has(item.exercise_id) ? BodyScores.STEADY_SET_MIN : BodyScores.INTERVAL_SET_MIN);
                }
            }
            if (BodyScores.SET_VIGOROUS_CARDIO.has(item.exercise_id)) {
                vigorous += minutes;
            } else {
                moderate += minutes;
            }
        }
        return { moderate, vigorous };
    }

    private static heart(input: BodyScoreInput): ContributorDraft[] {
        const document = input.document;
        const date = input.date;
        const week_from = HealthTime.shift_key(date, 1 - BodyScores.WEEK_DAYS);
        const has_training = BodyScores.sessions(document, HealthTime.shift_key(date, 1 - BodyScores.TREND_DAYS), date).length > 0;
        const list_week = BodyScores.sessions(document, week_from, date);
        let moderate = 0;
        let vigorous = 0;
        for (const session of list_week) {
            const minutes = BodyScores.aerobic_minutes(document, session);
            moderate += minutes.moderate;
            vigorous += minutes.vigorous;
        }
        const equivalent = moderate + BodyScores.VIGOROUS_FACTOR * vigorous;
        const set_strength_days = new Set<string>();
        for (const session of list_week) {
            for (const item of session.list_exercises) {
                const part = BodyScores.exercise_part(document, item);
                if (part !== null && part !== "cardio" && item.list_sets.some((set: WorkSet) => BodyScores.is_hard(set))) {
                    set_strength_days.add(session.date);
                }
            }
        }
        const list_nights = BodyScores.nights(document, week_from, date);
        const mean_sleep = SleepStats.mean(list_nights.map((entry: SleepEntry) => entry.duration_min));
        const no_training = "No workouts logged in the last 4 weeks.";
        return [
            {
                key: "aerobic_minutes",
                title: "Aerobic minutes",
                value: has_training ? `${Math.round(equivalent)} moderate-equivalent min this week` : null,
                score: has_training ? BodyScores.curve(BodyScores.LIST_AEROBIC_CURVE, equivalent) : null,
                weight: 0.6,
                source: BodyScores.SOURCE_AEROBIC,
                suggestion: "Add brisk walks, rides or runs to reach 150 minutes a week, or 75 at a hard pace.",
                note: has_training ? "Minutes come from the workouts' durations; a cardio set without one counts 5 minutes of steady cardio or 1 of a drill." : no_training,
            },
            {
                key: "sleep_average",
                title: "Average sleep",
                value: mean_sleep === null ? null : `${HealthTime.duration_text(mean_sleep)} a night this week`,
                score: mean_sleep === null ? null : BodyScores.curve(BodyScores.LIST_SLEEP_DURATION_CURVE, mean_sleep),
                weight: 0.2,
                source: BodyScores.SOURCE_SLEEP_DURATION,
                suggestion: "Aim for seven to nine hours a night.",
                note: mean_sleep === null ? "No nights logged this week." : null,
            },
            {
                key: "strength_days",
                title: "Strength days",
                value: has_training ? `${set_strength_days.size} ${set_strength_days.size === 1 ? "day" : "days"} this week` : null,
                score: has_training ? BodyScores.curve(BodyScores.LIST_STRENGTH_DAYS_CURVE, set_strength_days.size) : null,
                weight: 0.2,
                source: BodyScores.SOURCE_STRENGTH_DAYS,
                suggestion: "Lift on at least two days a week.",
                note: has_training ? null : no_training,
            },
        ];
    }

    private static number(value: number): string {
        return Math.round(value).toLocaleString("en-GB");
    }
}
