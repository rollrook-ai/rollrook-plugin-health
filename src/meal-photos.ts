import { FailedError, files } from "@rollrook-ai/sdk";
import type { HealthDocument, TrashEntry } from "./health-model.js";
import { HealthModel } from "./health-model.js";
import { FoodModel } from "./food-model.js";

/** A photo of a meal: the picture scaled for the assistant, and a small one for lists, each a JPEG in base64. */
export interface MealPhoto {
    id: string;
    jpeg_base64: string;
    thumbnail_base64: string;
}

/**
 * The meal photos kept in the plugin's files, one picture and one thumbnail
 * per photo, as base64 text since the plugin's files hold text. A page keeps
 * what it read or attached, so a photo shows at once and is read once.
 */
export class MealPhotos {
    static readonly FOLDER = "meal-photos";

    static readonly PHOTO_SUFFIX = ".jpg.b64";

    static readonly THUMBNAIL_SUFFIX = ".thumb.jpg.b64";

    static readonly JPEG_TYPE = "image/jpeg";

    private readonly map_thumbnails = new Map<string, Promise<string | undefined>>();
    private readonly map_photos = new Map<string, Promise<MealPhoto | undefined>>();

    /**
     * @returns a new photo's id
     */
    static new_id(): string {
        return HealthModel.new_id("photo");
    }

    /**
     * @param base64 - a JPEG in base64
     * @returns it as a URL an image shows
     */
    static data_url(base64: string): string {
        return `data:${MealPhotos.JPEG_TYPE};base64,${base64}`;
    }

    /**
     * @param photo_id - a photo's id
     * @returns where its picture is kept
     */
    static photo_path(photo_id: string): string {
        return `${MealPhotos.FOLDER}/${photo_id}${MealPhotos.PHOTO_SUFFIX}`;
    }

    /**
     * @param photo_id - a photo's id
     * @returns where its thumbnail is kept
     */
    static thumbnail_path(photo_id: string): string {
        return `${MealPhotos.FOLDER}/${photo_id}${MealPhotos.THUMBNAIL_SUFFIX}`;
    }

    /**
     * @param document - the health document
     * @returns the ids of the photos its meals and its trash still name
     */
    static used_ids(document: HealthDocument): Set<string> {
        const set_ids = new Set<string>();
        const list_meals = [
            ...document.list_meals,
            ...document.list_trash.flatMap((entry: TrashEntry) => entry.list_meals),
        ];
        for (const meal of list_meals) {
            if (meal.photo_id !== null) {
                set_ids.add(meal.photo_id);
            }
        }
        return set_ids;
    }

    /**
     * @param file_name - a file in the photos folder
     * @returns the id of the photo it belongs to, or undefined for a file that is not a photo's
     */
    static id_of_file(file_name: string): string | undefined {
        for (const suffix of [MealPhotos.THUMBNAIL_SUFFIX, MealPhotos.PHOTO_SUFFIX]) {
            if (file_name.endsWith(suffix)) {
                const photo_id = file_name.slice(0, -suffix.length);
                return FoodModel.PHOTO_ID_PATTERN.test(photo_id) ? photo_id : undefined;
            }
        }
        return undefined;
    }

    /**
     * Delete the photos no meal names any more, in the meals or in the trash.
     *
     * @param document - the health document
     */
    static async delete_unused(document: HealthDocument): Promise<void> {
        let list_names: string[];
        try {
            list_names = (await files.list(MealPhotos.FOLDER)).map((entry) => entry.name);
        } catch (err: unknown) {
            if (err instanceof FailedError) {
                return;
            }
            throw err;
        }
        const set_used = MealPhotos.used_ids(document);
        for (const name of list_names) {
            const photo_id = MealPhotos.id_of_file(name);
            if (photo_id !== undefined && !set_used.has(photo_id)) {
                await files.delete(`${MealPhotos.FOLDER}/${name}`);
            }
        }
    }

    /**
     * Keep a photo: shown from memory at once, then written to the files.
     *
     * @param photo - the photo
     */
    async keep(photo: MealPhoto): Promise<void> {
        this.map_photos.set(photo.id, Promise.resolve(photo));
        this.map_thumbnails.set(photo.id, Promise.resolve(MealPhotos.data_url(photo.thumbnail_base64)));
        await files.write(MealPhotos.photo_path(photo.id), photo.jpeg_base64);
        await files.write(MealPhotos.thumbnail_path(photo.id), photo.thumbnail_base64);
    }

    /**
     * @param photo_id - a photo's id
     * @returns its thumbnail as a URL, or undefined when the photo is gone
     */
    thumbnail_url(photo_id: string): Promise<string | undefined> {
        let thumbnail = this.map_thumbnails.get(photo_id);
        if (thumbnail === undefined) {
            thumbnail = MealPhotos.read(MealPhotos.thumbnail_path(photo_id)).then(
                (base64: string | undefined) => base64 === undefined ? undefined : MealPhotos.data_url(base64),
            );
            this.map_thumbnails.set(photo_id, thumbnail);
        }
        return thumbnail;
    }

    /**
     * @param photo_id - a photo's id
     * @returns the photo, or undefined when it is gone
     */
    photo(photo_id: string): Promise<MealPhoto | undefined> {
        let photo = this.map_photos.get(photo_id);
        if (photo === undefined) {
            photo = Promise.all([
                MealPhotos.read(MealPhotos.photo_path(photo_id)),
                MealPhotos.read(MealPhotos.thumbnail_path(photo_id)),
            ]).then(([jpeg_base64, thumbnail_base64]) => {
                if (jpeg_base64 === undefined) {
                    return undefined;
                }
                return { id: photo_id, jpeg_base64, thumbnail_base64: thumbnail_base64 ?? jpeg_base64 };
            });
            this.map_photos.set(photo_id, photo);
        }
        return photo;
    }

    private static async read(path: string): Promise<string | undefined> {
        try {
            return (await files.read(path)).trim();
        } catch (err: unknown) {
            if (err instanceof FailedError) {
                return undefined;
            }
            throw err;
        }
    }
}
