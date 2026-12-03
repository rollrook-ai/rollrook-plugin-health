import fs from "node:fs";
import path from "node:path";

/**
 * Builds the exercise library the plugin ships from a checkout of
 * exercises-dataset (github.com/hasaneyldrm/exercises-dataset): the
 * metadata trimmed to what the plugin reads, with English steps and the
 * Chinese names, into src/data/exercises.json, and each exercise's 180×180
 * animation and thumbnail, unchanged, into public/media.
 *
 *     node scripts/library.mjs <exercises-dataset folder> <exerciseNames.js>
 */
class LibraryBuild {
    static DATA_PATH = "src/data/exercises.json";

    static MEDIA_DIR = "public/media";

    static NAME_PATTERN = /"(\d{4})":\s*"([^"]*)"/g;

    /** A degree sign the dataset's names carry mis-encoded. */
    static BROKEN_DEGREE = /в°/g;

    /**
     * @param names_path - a module mapping dataset ids to Chinese names
     * @returns the names by id
     */
    static chinese_names(names_path) {
        const map_names = new Map();
        for (const match of fs.readFileSync(names_path, "utf8").matchAll(LibraryBuild.NAME_PATTERN)) {
            map_names.set(match[1], match[2]);
        }
        return map_names;
    }

    /**
     * @param record - a dataset record
     * @param map_names - the Chinese names by id
     * @returns the record as the plugin keeps it
     */
    static trim(record, map_names) {
        return {
            id: record.id,
            name: record.name.replace(LibraryBuild.BROKEN_DEGREE, "°"),
            zh: map_names.get(record.id) ?? "",
            body_part: record.body_part,
            equipment: record.equipment,
            target: record.target,
            secondary: record.secondary_muscles ?? [],
            steps: record.instruction_steps?.en ?? [],
        };
    }

    /**
     * @param dataset_dir - the dataset checkout
     * @param record - a dataset record
     */
    static copy_media(dataset_dir, record) {
        fs.copyFileSync(path.join(dataset_dir, record.gif_url), path.join(LibraryBuild.MEDIA_DIR, `${record.id}.gif`));
        fs.copyFileSync(path.join(dataset_dir, record.image), path.join(LibraryBuild.MEDIA_DIR, `${record.id}.jpg`));
    }
}

function main() {
    const [dataset_dir, names_path] = process.argv.slice(2);
    if (dataset_dir === undefined || names_path === undefined) {
        throw new Error("usage: node scripts/library.mjs <exercises-dataset folder> <exerciseNames.js>");
    }
    const list_records = JSON.parse(fs.readFileSync(path.join(dataset_dir, "data", "exercises.json"), "utf8"));
    const map_names = LibraryBuild.chinese_names(names_path);
    fs.mkdirSync(LibraryBuild.MEDIA_DIR, { recursive: true });
    const list_trimmed = list_records
        .map((record) => LibraryBuild.trim(record, map_names))
        .sort((first, second) => first.id.localeCompare(second.id));
    for (const record of list_records) {
        LibraryBuild.copy_media(dataset_dir, record);
    }
    fs.writeFileSync(LibraryBuild.DATA_PATH, `${JSON.stringify(list_trimmed)}\n`);
    console.log(`${list_trimmed.length} exercises, ${list_trimmed.filter((record) => record.zh !== "").length} with Chinese names`);
}

main();
