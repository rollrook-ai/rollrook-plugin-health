import { HealthError } from "../health-error.js";
import type { MealPhoto } from "../meal-photos.js";
import { MealPhotos } from "../meal-photos.js";

/** One thing a paste or a drop carries, as `DataTransferItem` has it. */
export interface PictureTransferItem {
    readonly kind: string;
    readonly type: string;
    getAsFile(): File | null;
}

/** What a paste or a drop carries, as `DataTransfer` has it. */
export interface PictureTransfer {
    readonly items?: ArrayLike<PictureTransferItem> | null;
    readonly files?: ArrayLike<File> | null;
    readonly types?: ArrayLike<string> | null;
    getData?(format: string): string;
}

/** A picture's width and height in pixels. */
export interface PictureSize {
    width: number;
    height: number;
}

/** Where a photo comes in from, and what to do with it. */
export interface PhotoInputOptions {
    /** The element a picture may be dropped on. */
    drop_target: HTMLElement;
    /** The element marked while a picture is dragged over the target. */
    highlight: HTMLElement;
    /** Where ⌘V is listened for. */
    paste_scope: Document | HTMLElement;
    on_file: (file: File) => void;
    on_refused: (message: string) => void;
}

/**
 * Takes a meal's photo as it is pasted with ⌘V or dropped, leaving text
 * pasted into a field alone, and scales it to what the assistant looks at
 * and to a thumbnail for lists.
 */
export class PhotoInput {
    /** The longest side of the picture kept and sent to the assistant. */
    static readonly PHOTO_MAX_SIDE = 1600;

    /** The side of the square thumbnail. */
    static readonly THUMBNAIL_SIDE = 240;

    static readonly PHOTO_QUALITY = 0.85;

    static readonly THUMBNAIL_QUALITY = 0.8;

    static readonly FILES_TYPE = "Files";

    static readonly TEXT_TYPE = "text/plain";

    static readonly IMAGE_PREFIX = "image/";

    static readonly MESSAGE_NOT_PICTURE = "Only a picture can be the meal's photo";

    static readonly MESSAGE_UNREADABLE = "This picture cannot be read";

    private readonly options: PhotoInputOptions;
    private drag_depth = 0;

    private readonly on_paste = (event: Event): void => {
        const transfer = PhotoInput.transfer_of(event, "clipboardData");
        const file = PhotoInput.image_file(transfer);
        if (file === undefined) {
            return;
        }
        if (PhotoInput.is_text_paste(event.target, transfer)) {
            return;
        }
        event.preventDefault();
        this.options.on_file(file);
    };

    private readonly on_drag_enter = (event: Event): void => {
        if (!PhotoInput.has_files(PhotoInput.transfer_of(event, "dataTransfer"))) {
            return;
        }
        event.preventDefault();
        this.drag_depth += 1;
        this.options.highlight.classList.add("is-dropping");
    };

    private readonly on_drag_over = (event: Event): void => {
        const transfer = PhotoInput.transfer_of(event, "dataTransfer");
        if (!PhotoInput.has_files(transfer)) {
            return;
        }
        event.preventDefault();
        if (transfer instanceof DataTransfer) {
            transfer.dropEffect = "copy";
        }
    };

    private readonly on_drag_leave = (): void => {
        this.drag_depth = Math.max(0, this.drag_depth - 1);
        if (this.drag_depth === 0) {
            this.options.highlight.classList.remove("is-dropping");
        }
    };

    private readonly on_drop = (event: Event): void => {
        const transfer = PhotoInput.transfer_of(event, "dataTransfer");
        if (!PhotoInput.has_files(transfer)) {
            return;
        }
        event.preventDefault();
        this.drag_depth = 0;
        this.options.highlight.classList.remove("is-dropping");
        const file = PhotoInput.image_file(transfer);
        if (file === undefined) {
            this.options.on_refused(PhotoInput.MESSAGE_NOT_PICTURE);
            return;
        }
        this.options.on_file(file);
    };

    /**
     * Start listening for pastes and drops.
     *
     * @param options - where pictures come in, and what to do with them
     */
    constructor(options: PhotoInputOptions) {
        this.options = options;
        options.paste_scope.addEventListener("paste", this.on_paste);
        options.drop_target.addEventListener("dragenter", this.on_drag_enter);
        options.drop_target.addEventListener("dragover", this.on_drag_over);
        options.drop_target.addEventListener("dragleave", this.on_drag_leave);
        options.drop_target.addEventListener("drop", this.on_drop);
    }

    /** Stop listening. */
    close(): void {
        const options = this.options;
        options.paste_scope.removeEventListener("paste", this.on_paste);
        options.drop_target.removeEventListener("dragenter", this.on_drag_enter);
        options.drop_target.removeEventListener("dragover", this.on_drag_over);
        options.drop_target.removeEventListener("dragleave", this.on_drag_leave);
        options.drop_target.removeEventListener("drop", this.on_drop);
    }

    /**
     * @param transfer - what a paste or a drop carries
     * @returns its first picture, or undefined when it carries none
     */
    static image_file(transfer: PictureTransfer | null): File | undefined {
        if (transfer === null) {
            return undefined;
        }
        for (const item of Array.from(transfer.items ?? [])) {
            if (item.kind === "file" && item.type.startsWith(PhotoInput.IMAGE_PREFIX)) {
                const file = item.getAsFile();
                if (file !== null) {
                    return file;
                }
            }
        }
        return Array.from(transfer.files ?? []).find((file: File) => file.type.startsWith(PhotoInput.IMAGE_PREFIX));
    }

    /**
     * @param transfer - what a drag carries
     * @returns whether it carries files, which a drop may make the photo
     */
    static has_files(transfer: PictureTransfer | null): boolean {
        if (transfer === null) {
            return false;
        }
        return Array.from(transfer.types ?? []).includes(PhotoInput.FILES_TYPE) || (transfer.files?.length ?? 0) > 0;
    }

    /**
     * @param target - where the paste went
     * @param transfer - what it carries
     * @returns whether it is text pasted into a field, which the field takes even when a picture comes with it
     */
    static is_text_paste(target: EventTarget | null, transfer: PictureTransfer | null): boolean {
        const is_field = target instanceof HTMLTextAreaElement
            || (target instanceof HTMLInputElement && target.type !== "file")
            || (target instanceof HTMLElement && target.isContentEditable);
        if (!is_field || transfer === null || transfer.getData === undefined) {
            return false;
        }
        return transfer.getData(PhotoInput.TEXT_TYPE).trim() !== "";
    }

    /**
     * @param size - a picture's size
     * @param max_side - the longest side allowed
     * @returns the size it is drawn at: no larger than it is, its longest side at most `max_side`
     */
    static fitted_size(size: PictureSize, max_side: number): PictureSize {
        const scale = Math.min(1, max_side / Math.max(size.width, size.height, 1));
        return {
            width: Math.max(1, Math.round(size.width * scale)),
            height: Math.max(1, Math.round(size.height * scale)),
        };
    }

    /**
     * Scale a picture to the meal photo kept: a JPEG of at most 1600 px and a square thumbnail.
     *
     * @param file - the picture
     * @returns the photo, with a new id
     * @throws HealthError when the file is not a picture this browser can read
     */
    static async prepare(file: File): Promise<MealPhoto> {
        if (file.type !== "" && !file.type.startsWith(PhotoInput.IMAGE_PREFIX)) {
            throw new HealthError(PhotoInput.MESSAGE_NOT_PICTURE);
        }
        let bitmap: ImageBitmap;
        try {
            bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
        } catch (err: unknown) {
            if (err instanceof DOMException || err instanceof TypeError) {
                throw new HealthError(PhotoInput.MESSAGE_UNREADABLE);
            }
            throw err;
        }
        try {
            const size = { width: bitmap.width, height: bitmap.height };
            const fitted = PhotoInput.fitted_size(size, PhotoInput.PHOTO_MAX_SIDE);
            const side = Math.min(size.width, size.height);
            return {
                id: MealPhotos.new_id(),
                jpeg_base64: PhotoInput.encode({
                    bitmap,
                    source: { x: 0, y: 0, width: size.width, height: size.height },
                    target: fitted,
                    quality: PhotoInput.PHOTO_QUALITY,
                }),
                thumbnail_base64: PhotoInput.encode({
                    bitmap,
                    source: { x: (size.width - side) / 2, y: (size.height - side) / 2, width: side, height: side },
                    target: PhotoInput.fitted_size({ width: side, height: side }, PhotoInput.THUMBNAIL_SIDE),
                    quality: PhotoInput.THUMBNAIL_QUALITY,
                }),
            };
        } finally {
            bitmap.close();
        }
    }

    /** Draw part of a picture at a size, on white, and encode it as a JPEG in base64. */
    private static encode(request: {
        bitmap: ImageBitmap;
        source: PictureSize & { x: number; y: number };
        target: PictureSize;
        quality: number;
    }): string {
        const canvas = document.createElement("canvas");
        canvas.width = request.target.width;
        canvas.height = request.target.height;
        const context = canvas.getContext("2d");
        if (context === null) {
            throw new HealthError(PhotoInput.MESSAGE_UNREADABLE);
        }
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.imageSmoothingQuality = "high";
        context.drawImage(
            /* image */ request.bitmap,
            /* sx */    request.source.x,
            /* sy */    request.source.y,
            /* sw */    request.source.width,
            /* sh */    request.source.height,
            /* dx */    0,
            /* dy */    0,
            /* dw */    canvas.width,
            /* dh */    canvas.height,
        );
        const data_url = canvas.toDataURL(MealPhotos.JPEG_TYPE, request.quality);
        const comma = data_url.indexOf(",");
        if (!data_url.startsWith(`data:${MealPhotos.JPEG_TYPE}`) || comma === -1) {
            throw new HealthError(PhotoInput.MESSAGE_UNREADABLE);
        }
        return data_url.slice(comma + 1);
    }

    private static transfer_of(event: Event, key: "clipboardData" | "dataTransfer"): DataTransfer | null {
        const value: unknown = Reflect.get(event, key);
        return value instanceof DataTransfer ? value : null;
    }
}
