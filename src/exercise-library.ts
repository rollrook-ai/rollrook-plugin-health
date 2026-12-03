import list_records from "./data/exercises.json";
import { WorkoutError } from "./workout-error.js";

/** The part of the body an exercise trains, as the library groups them. */
export type BodyPart =
    | "chest"
    | "back"
    | "shoulders"
    | "upper arms"
    | "lower arms"
    | "upper legs"
    | "lower legs"
    | "waist"
    | "cardio"
    | "neck";

/** An exercise from the library, or one the user added. */
export interface Exercise {
    /** The library's four-digit id, or `custom-…` for one the user added. */
    id: string;
    name: string;
    /** Its Chinese name, or empty. */
    zh: string;
    body_part: BodyPart;
    equipment: string;
    /** The muscle it targets most. */
    target: string;
    list_secondary: string[];
    /** How to do it, step by step, in English. */
    list_steps: string[];
    is_custom: boolean;
}

/** An exercise the user added, kept in the document. */
export interface CustomExercise {
    id: string;
    name: string;
    body_part: BodyPart;
    equipment: string;
    target: string;
}

/** Where an exercise's pictures are, in the package. */
export interface ExerciseMedia {
    /** The 180×180 still. */
    thumb: string;
    /** The 180×180 animation. */
    animation: string;
}

/** The muscles of the body map an exercise works. */
export interface MuscleSlugs {
    list_primary: string[];
    list_secondary: string[];
}

/**
 * The exercise library the plugin ships, 1,324 exercises with their
 * animations, plus the ones the user added: lookups by id, search by
 * English or Chinese name, the body parts, the muscles each works on the
 * body map, and where its pictures are.
 */
export class ExerciseLibrary {
    static readonly CUSTOM_PREFIX = "custom-";

    static readonly MEDIA_DIR = "media";

    /** A lone match may name this many more words than asked for and still be the one meant. */
    static readonly COMPACT_EXTRA_WORDS = 2;

    /** A lone Chinese match may be this many characters longer than asked for. */
    static readonly COMPACT_EXTRA_CHARACTERS = 3;

    static readonly LIST_BODY_PARTS: readonly BodyPart[] = [
        "chest",
        "back",
        "shoulders",
        "upper arms",
        "lower arms",
        "upper legs",
        "lower legs",
        "waist",
        "cardio",
        "neck",
    ];

    static readonly MAP_BODY_PART_TITLES: Readonly<Record<BodyPart, string>> = {
        chest: "Chest",
        back: "Back",
        shoulders: "Shoulders",
        "upper arms": "Arms",
        "lower arms": "Forearms",
        "upper legs": "Legs",
        "lower legs": "Calves",
        waist: "Core",
        cardio: "Cardio",
        neck: "Neck",
    };

    static readonly MAP_BODY_PART_COLORS: Readonly<Record<BodyPart, string>> = {
        chest: "#ef6f8e",
        back: "#5aa9f0",
        shoulders: "#8b7cf6",
        "upper arms": "#e36bd0",
        "lower arms": "#b48cf2",
        "upper legs": "#2fbf9b",
        "lower legs": "#58d0b5",
        waist: "#4cc3e0",
        cardio: "#6f86f7",
        neck: "#7fb4ff",
    };

    /** The lifts most people mean by a short name, found first. */
    static readonly LIST_STAPLES = [
        "0025", "0043", "0032", "0652", "1326", "0027", "0426", "0405", "0198", "0251", "0814", "0739",
        "0085", "0047", "0314", "0289", "1409", "0586", "0599", "0585", "0605", "0662", "0201", "0241",
        "0188", "0334", "0294", "0031", "0313", "0336", "1760", "0861", "0292", "0042", "0472", "0274",
        "0095", "0308", "0770", "0447", "0061", "0549", "0685", "0798", "1459", "0576", "1350", "1160",
        "2612", "0687", "0774", "0091",
    ];

    /** What people usually mean by a lift's short name, in English or Chinese. */
    static readonly MAP_ALIASES: Readonly<Record<string, string>> = {
        "卧推": "0025",
        "平板卧推": "0025",
        "bench": "0025",
        "bench press": "0025",
        "深蹲": "0043",
        "杠铃深蹲": "0043",
        "squat": "0043",
        "back squat": "0043",
        "硬拉": "0032",
        "deadlift": "0032",
        "划船": "0027",
        "杠铃划船": "0027",
        "row": "0027",
        "barbell row": "0027",
        "高位下拉": "0198",
        "下拉": "0198",
        "lat pulldown": "0198",
        "pulldown": "0198",
        "罗马尼亚硬拉": "0085",
        "rdl": "0085",
        "romanian deadlift": "0085",
        "弯举": "0294",
        "哑铃弯举": "0294",
        "curl": "0294",
        "biceps curl": "0294",
        "双杠臂屈伸": "0251",
        "dip": "0251",
        "pull up": "0652",
        "chin up": "1326",
        "上斜卧推": "0047",
        "incline bench press": "0047",
        "腿弯举": "0586",
        "leg curl": "0586",
        "坐姿划船": "0861",
        "seated row": "0861",
        "飞鸟": "0308",
    };

    /** The equipment a Chinese name starts with, as 哑铃 in 哑铃二头弯举. */
    static readonly LIST_ZH_EQUIPMENT = ["史密斯", "弹力带", "阻力带", "哑铃", "杠铃", "绳索", "器械", "壶铃", "EZ 杠铃", "倒蹬机"];

    /** The body map's muscle for each muscle the library names. */
    static readonly MAP_MUSCLE_SLUGS: Readonly<Record<string, string>> = {
        pectorals: "chest",
        chest: "chest",
        "upper chest": "chest",
        abs: "abs",
        abdominals: "abs",
        "lower abs": "abs",
        core: "abs",
        obliques: "obliques",
        "serratus anterior": "obliques",
        biceps: "biceps",
        brachialis: "biceps",
        triceps: "triceps",
        delts: "deltoids",
        deltoids: "deltoids",
        shoulders: "deltoids",
        "rear deltoids": "deltoids",
        "rotator cuff": "deltoids",
        "upper back": "upper-back",
        lats: "upper-back",
        "latissimus dorsi": "upper-back",
        rhomboids: "upper-back",
        back: "upper-back",
        traps: "trapezius",
        trapezius: "trapezius",
        "levator scapulae": "neck",
        sternocleidomastoid: "neck",
        spine: "lower-back",
        "lower back": "lower-back",
        glutes: "gluteal",
        abductors: "gluteal",
        quads: "quadriceps",
        quadriceps: "quadriceps",
        "hip flexors": "quadriceps",
        hamstrings: "hamstring",
        adductors: "adductors",
        "inner thighs": "adductors",
        groin: "adductors",
        calves: "calves",
        soleus: "calves",
        shins: "tibialis",
        forearms: "forearm",
        "wrist flexors": "forearm",
        "wrist extensors": "forearm",
        wrists: "forearm",
        "grip muscles": "forearm",
    };

    private static map_by_id: Map<string, Exercise> | undefined = undefined;

    /**
     * @returns every exercise the plugin ships, by id
     */
    static library(): ReadonlyMap<string, Exercise> {
        if (ExerciseLibrary.map_by_id === undefined) {
            ExerciseLibrary.map_by_id = new Map(list_records.map((record) => [record.id, {
                id: record.id,
                name: record.name,
                zh: record.zh,
                body_part: ExerciseLibrary.body_part(record.body_part),
                equipment: record.equipment,
                target: record.target,
                list_secondary: record.secondary,
                list_steps: record.steps,
                is_custom: false,
            }]));
        }
        return ExerciseLibrary.map_by_id;
    }

    /**
     * @param list_custom - the exercises the user added
     * @returns every exercise: the library's, then the user's
     */
    static all(list_custom: readonly CustomExercise[]): Exercise[] {
        return [...ExerciseLibrary.library().values(), ...list_custom.map((custom: CustomExercise) => ExerciseLibrary.from_custom(custom))];
    }

    /**
     * @param list_custom - the exercises the user added
     * @param id - an exercise's id
     * @returns the exercise, or undefined
     */
    static find(list_custom: readonly CustomExercise[], id: string): Exercise | undefined {
        const found = ExerciseLibrary.library().get(id);
        if (found !== undefined) {
            return found;
        }
        const custom = list_custom.find((candidate: CustomExercise) => candidate.id === id);
        return custom === undefined ? undefined : ExerciseLibrary.from_custom(custom);
    }

    /**
     * @param exercise - an exercise
     * @returns the name the views show first: the Chinese name when there is one
     */
    static title(exercise: Exercise): string {
        return exercise.zh === "" ? ExerciseLibrary.capitalize(exercise.name) : exercise.zh;
    }

    /**
     * @param exercise - an exercise
     * @returns its English name, capitalised, shown under the Chinese one
     */
    static english(exercise: Exercise): string {
        return ExerciseLibrary.capitalize(exercise.name);
    }

    /**
     * @param exercise - an exercise
     * @returns its pictures, or undefined for one the user added
     */
    static media(exercise: Exercise): ExerciseMedia | undefined {
        if (exercise.is_custom) {
            return undefined;
        }
        return {
            thumb: `${ExerciseLibrary.MEDIA_DIR}/${exercise.id}.jpg`,
            animation: `${ExerciseLibrary.MEDIA_DIR}/${exercise.id}.gif`,
        };
    }

    /**
     * @param exercise - an exercise
     * @returns the body map's muscles it works, its target first
     */
    static muscles(exercise: Exercise): MuscleSlugs {
        const primary = ExerciseLibrary.MAP_MUSCLE_SLUGS[exercise.target];
        const list_primary = primary === undefined ? [] : [primary];
        const set_secondary = new Set<string>();
        for (const muscle of exercise.list_secondary) {
            const slug = ExerciseLibrary.MAP_MUSCLE_SLUGS[muscle];
            if (slug !== undefined && !list_primary.includes(slug)) {
                set_secondary.add(slug);
            }
        }
        return { list_primary, list_secondary: [...set_secondary] };
    }

    /**
     * Search by name, in English or Chinese, best first: an exact name, then
     * the common lifts, then names starting with the words, then the shortest.
     *
     * @param list_custom - the exercises the user added
     * @param query - words of the name, or an id
     * @param options - only one body part or equipment, and how many
     * @returns the matches
     */
    static search(
        list_custom: readonly CustomExercise[],
        query: string,
        options: { body_part?: BodyPart; equipment?: string; limit?: number } = {},
    ): Exercise[] {
        const wanted = ExerciseLibrary.normalize(query);
        const list_words = wanted.split(" ").filter((word: string) => word !== "");
        const list_scored: { exercise: Exercise; score: number }[] = [];
        for (const exercise of ExerciseLibrary.all(list_custom)) {
            if (options.body_part !== undefined && exercise.body_part !== options.body_part) {
                continue;
            }
            if (options.equipment !== undefined && exercise.equipment !== options.equipment) {
                continue;
            }
            const score = ExerciseLibrary.score(exercise, wanted, list_words);
            if (score !== null) {
                list_scored.push({ exercise, score });
            }
        }
        list_scored.sort((first, second) => first.score - second.score || first.exercise.id.localeCompare(second.exercise.id));
        const list_found = list_scored.map((scored) => scored.exercise);
        return options.limit === undefined ? list_found : list_found.slice(0, options.limit);
    }

    /**
     * Find the one exercise the user or the assistant means.
     *
     * @param list_custom - the exercises the user added
     * @param text - an id, an exact name, or a name only one exercise or one common lift matches
     * @returns the exercise
     * @throws WorkoutError naming the closest when it is not clear which one
     */
    static resolve(list_custom: readonly CustomExercise[], text: string): Exercise {
        const trimmed = text.trim();
        const by_id = ExerciseLibrary.find(list_custom, trimmed);
        if (by_id !== undefined) {
            return by_id;
        }
        const wanted = ExerciseLibrary.normalize(trimmed);
        const alias = ExerciseLibrary.alias(wanted);
        if (alias !== undefined) {
            return alias;
        }
        const list_all = ExerciseLibrary.all(list_custom);
        const exact = list_all.find((exercise: Exercise) => ExerciseLibrary.normalize(exercise.name) === wanted || ExerciseLibrary.normalize(exercise.zh) === wanted);
        if (exact !== undefined) {
            return exact;
        }
        const list_found = ExerciseLibrary.search(list_custom, trimmed);
        const first = list_found[0];
        const is_staple = ExerciseLibrary.LIST_STAPLES.includes(first?.id ?? "");
        const is_clear = (list_found.length === 1 && (is_staple || ExerciseLibrary.is_compact(first, wanted)))
            || (is_staple && !ExerciseLibrary.LIST_STAPLES.includes(list_found[1]?.id ?? ""));
        if (first !== undefined && is_clear && ExerciseLibrary.is_whole_match(first, wanted)) {
            return first;
        }
        const list_names = list_found.slice(0, 6).map((exercise: Exercise) => `${exercise.name}${exercise.zh === "" ? "" : ` / ${exercise.zh}`} (${exercise.id})`);
        if (list_names.length === 0) {
            throw new WorkoutError(`no exercise is called ${text}; search with list_exercises, or add it with add_exercise`);
        }
        throw new WorkoutError(`${text} could be ${list_names.join(", ")}; give the id of the one meant`);
    }

    /**
     * @param list_custom - the exercises the user added
     * @returns the equipment the exercises use, the most common first
     */
    static equipment(list_custom: readonly CustomExercise[]): string[] {
        const map_counts = new Map<string, number>();
        for (const exercise of ExerciseLibrary.all(list_custom)) {
            map_counts.set(exercise.equipment, (map_counts.get(exercise.equipment) ?? 0) + 1);
        }
        return [...map_counts.entries()].sort((first, second) => second[1] - first[1]).map((entry) => entry[0]);
    }

    /**
     * @param text - a body part as the library or the assistant names it
     * @returns the body part
     * @throws WorkoutError when it is not one
     */
    static body_part(text: string): BodyPart {
        const lowered = text.trim().toLowerCase();
        const found = ExerciseLibrary.LIST_BODY_PARTS.find((part: BodyPart) => part === lowered)
            ?? ExerciseLibrary.LIST_BODY_PARTS.find((part: BodyPart) => ExerciseLibrary.MAP_BODY_PART_TITLES[part].toLowerCase() === lowered);
        if (found === undefined) {
            throw new WorkoutError(`${text} is not one of ${ExerciseLibrary.LIST_BODY_PARTS.join(", ")}`);
        }
        return found;
    }

    /**
     * @param text - a name
     * @returns it capitalised as a title: Barbell bench press
     */
    static capitalize(text: string): string {
        return text.length === 0 ? text : `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
    }

    private static from_custom(custom: CustomExercise): Exercise {
        return {
            id: custom.id,
            name: custom.name,
            zh: "",
            body_part: custom.body_part,
            equipment: custom.equipment,
            target: custom.target,
            list_secondary: [],
            list_steps: [],
            is_custom: true,
        };
    }

    private static normalize(text: string): string {
        return text.toLowerCase().replace(/[-_/(),.]+/g, " ").replace(/\s+/g, " ").trim();
    }

    private static score(exercise: Exercise, wanted: string, list_words: readonly string[]): number | null {
        if (wanted === "") {
            return ExerciseLibrary.LIST_STAPLES.includes(exercise.id) ? ExerciseLibrary.LIST_STAPLES.indexOf(exercise.id) : 1000;
        }
        const name = ExerciseLibrary.normalize(exercise.name);
        const zh = ExerciseLibrary.normalize(exercise.zh);
        if (exercise.id === wanted || name === wanted || zh === wanted || ExerciseLibrary.MAP_ALIASES[wanted] === exercise.id) {
            return 0;
        }
        const is_zh_match = ExerciseLibrary.is_zh_match(zh, wanted);
        const is_name_match = ExerciseLibrary.is_words_match(name, list_words);
        if (!is_zh_match && !is_name_match) {
            return null;
        }
        const length = is_zh_match ? zh.length * 3 : name.length;
        const staple = ExerciseLibrary.LIST_STAPLES.includes(exercise.id) ? 0 : 200;
        const leading = name.startsWith(wanted) || zh.startsWith(wanted) ? 0 : 100;
        return 1 + staple + leading + length;
    }

    private static alias(wanted: string): Exercise | undefined {
        const id = ExerciseLibrary.MAP_ALIASES[wanted] ?? ExerciseLibrary.MAP_ALIASES[ExerciseLibrary.singular(wanted)];
        return id === undefined ? undefined : ExerciseLibrary.library().get(id);
    }

    private static is_zh_match(zh: string, wanted: string): boolean {
        if (zh === "" || wanted === "") {
            return false;
        }
        if (zh.includes(wanted)) {
            return true;
        }
        const equipment = ExerciseLibrary.LIST_ZH_EQUIPMENT.find((prefix: string) => wanted.startsWith(prefix.toLowerCase()));
        if (equipment === undefined) {
            return false;
        }
        const rest = wanted.slice(equipment.length).trim();
        return rest !== "" && zh.startsWith(equipment.toLowerCase()) && zh.includes(rest);
    }

    private static is_words_match(name: string, list_words: readonly string[]): boolean {
        const list_name_words = name.split(" ");
        return list_words.length > 0 && list_words.every((word: string) => list_name_words.some((name_word: string) => (
            name_word === word
            || name_word === ExerciseLibrary.singular(word)
            || (word.length >= 4 && name_word.startsWith(word))
        )));
    }

    private static is_whole_match(exercise: Exercise, wanted: string): boolean {
        const zh = ExerciseLibrary.normalize(exercise.zh);
        if (zh !== "" && (zh.startsWith(wanted) || zh.endsWith(wanted) || ExerciseLibrary.is_zh_match(zh, wanted) && !zh.includes(wanted))) {
            return true;
        }
        return ExerciseLibrary.is_words_match(ExerciseLibrary.normalize(exercise.name), wanted.split(" "));
    }

    private static is_compact(exercise: Exercise | undefined, wanted: string): boolean {
        if (exercise === undefined) {
            return false;
        }
        const zh = ExerciseLibrary.normalize(exercise.zh);
        if (zh !== "" && ExerciseLibrary.is_zh_match(zh, wanted)) {
            return zh.length <= wanted.length + ExerciseLibrary.COMPACT_EXTRA_CHARACTERS;
        }
        return ExerciseLibrary.normalize(exercise.name).split(" ").length <= wanted.split(" ").length + ExerciseLibrary.COMPACT_EXTRA_WORDS;
    }

    private static singular(word: string): string {
        return word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word.replace(/ups$/, "up");
    }
}
