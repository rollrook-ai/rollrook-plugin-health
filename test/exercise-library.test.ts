import { describe, expect, it } from "vitest";
import { ExerciseLibrary } from "../src/exercise-library.js";
import { WorkoutError } from "../src/workout-error.js";

describe("ExerciseLibrary", () => {
    it("holds the whole library, each exercise with a Chinese name and its media", () => {
        const list_all = ExerciseLibrary.all([]);
        expect(list_all).toHaveLength(1324);
        expect(list_all.every((exercise) => exercise.zh !== "")).toBe(true);
        const bench = ExerciseLibrary.find([], "0025");
        expect(bench?.zh).toBe("杠铃卧推");
        expect(bench === undefined ? undefined : ExerciseLibrary.media(bench)).toEqual({ thumb: "media/0025.jpg", animation: "media/0025.gif" });
    });

    it("resolves common short names in English and Chinese to the usual lift", () => {
        const resolve = (text: string) => ExerciseLibrary.resolve([], text).id;
        expect(resolve("卧推")).toBe("0025");
        expect(resolve("bench press")).toBe("0025");
        expect(resolve("深蹲")).toBe("0043");
        expect(resolve("硬拉")).toBe("0032");
        expect(resolve("pull-ups")).toBe("0652");
        expect(resolve("引体向上")).toBe("0652");
        expect(resolve("哑铃卧推")).toBe("0289");
        expect(resolve("哑铃弯举")).toBe("0294");
        expect(resolve("0405")).toBe("0405");
    });

    it("lists the candidates when a name could mean several moves", () => {
        expect(() => ExerciseLibrary.resolve([], "哑铃推")).toThrow(/could be/);
        expect(() => ExerciseLibrary.resolve([], "hip thrust")).toThrow(WorkoutError);
        expect(() => ExerciseLibrary.resolve([], "zorbing")).toThrow(/add_exercise/);
    });

    it("searches by body part and equipment, staples first", () => {
        const list_found = ExerciseLibrary.search([], "", { body_part: "chest", equipment: "barbell", limit: 5 });
        expect(list_found[0]?.id).toBe("0025");
        expect(list_found.every((exercise) => exercise.body_part === "chest" && exercise.equipment === "barbell")).toBe(true);
    });

    it("finds a custom exercise beside the library", () => {
        const list_custom = [{ id: "custom-1", name: "sandbag carry", body_part: "upper legs" as const, equipment: "sandbag", target: "glutes" }];
        expect(ExerciseLibrary.resolve(list_custom, "sandbag carry").id).toBe("custom-1");
        expect(ExerciseLibrary.find(list_custom, "custom-1")?.is_custom).toBe(true);
    });
});
