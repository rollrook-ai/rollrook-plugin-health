import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PhotoInput } from "../src/ui/photo-input.js";

function picture(name = "lunch.jpg", type = "image/jpeg"): File {
    return new File(["jpeg"], name, { type });
}

function transfer(list_files: File[], text?: string): DataTransfer {
    const data = new DataTransfer();
    for (const file of list_files) {
        data.items.add(file);
    }
    if (text !== undefined) {
        data.setData("text/plain", text);
    }
    return data;
}

function paste(target: EventTarget, data: DataTransfer): Event {
    const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

function drag(target: EventTarget, type: string, data: DataTransfer): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: data });
    target.dispatchEvent(event);
    return event;
}

describe("PhotoInput's reading of a paste or a drop", () => {
    it("finds the first picture among the items or the files", () => {
        const photo = picture();
        expect(PhotoInput.image_file(transfer([new File(["a"], "a.txt", { type: "text/plain" }), photo]))).toBe(photo);
        expect(PhotoInput.image_file({ files: [photo] })).toBe(photo);
        expect(PhotoInput.image_file({ items: [{ kind: "file", type: "image/png", getAsFile: () => null }], files: [photo] })).toBe(photo);
    });

    it("finds nothing in text, other files or nothing", () => {
        expect(PhotoInput.image_file(transfer([], "chicken rice"))).toBeUndefined();
        expect(PhotoInput.image_file(transfer([new File(["%PDF"], "menu.pdf", { type: "application/pdf" })]))).toBeUndefined();
        expect(PhotoInput.image_file(null)).toBeUndefined();
    });

    it("knows a drag of files from a drag of text", () => {
        expect(PhotoInput.has_files({ types: ["Files"] })).toBe(true);
        expect(PhotoInput.has_files(transfer([picture()]))).toBe(true);
        expect(PhotoInput.has_files(transfer([], "text"))).toBe(false);
        expect(PhotoInput.has_files(null)).toBe(false);
    });

    it("leaves text pasted into a field to the field", () => {
        const input = document.createElement("input");
        const with_text = transfer([picture()], "Chicken rice");
        expect(PhotoInput.is_text_paste(input, with_text)).toBe(true);
        expect(PhotoInput.is_text_paste(document.createElement("textarea"), with_text)).toBe(true);
        expect(PhotoInput.is_text_paste(input, transfer([picture()]))).toBe(false);
        expect(PhotoInput.is_text_paste(document.body, with_text)).toBe(false);
    });

    it("scales a picture down to the longest side, never up", () => {
        expect(PhotoInput.fitted_size({ width: 4032, height: 3024 }, 1600)).toEqual({ width: 1600, height: 1200 });
        expect(PhotoInput.fitted_size({ width: 3024, height: 4032 }, 1600)).toEqual({ width: 1200, height: 1600 });
        expect(PhotoInput.fitted_size({ width: 800, height: 600 }, 1600)).toEqual({ width: 800, height: 600 });
        expect(PhotoInput.fitted_size({ width: 0, height: 0 }, 1600)).toEqual({ width: 1, height: 1 });
    });
});

describe("PhotoInput's listening", () => {
    let zone: HTMLElement;
    let tile: HTMLElement;
    let field: HTMLInputElement;
    let input: PhotoInput;
    let list_taken: File[];
    let list_refused: string[];

    beforeEach(() => {
        zone = document.createElement("div");
        tile = document.createElement("div");
        field = document.createElement("input");
        zone.append(tile, field);
        document.body.append(zone);
        list_taken = [];
        list_refused = [];
        input = new PhotoInput({
            drop_target: zone,
            highlight: tile,
            paste_scope: document,
            on_file: (file: File) => list_taken.push(file),
            on_refused: (message: string) => list_refused.push(message),
        });
    });

    afterEach(() => {
        input.close();
        zone.remove();
    });

    it("takes a pasted picture and keeps it out of the page", () => {
        const photo = picture();
        const event = paste(zone, transfer([photo]));
        expect(list_taken).toEqual([photo]);
        expect(event.defaultPrevented).toBe(true);
    });

    it("takes a picture pasted into a field when no text comes with it", () => {
        const photo = picture();
        paste(field, transfer([photo]));
        expect(list_taken).toEqual([photo]);
    });

    it("lets text be pasted into a field, picture or not", () => {
        const event = paste(field, transfer([picture()], "2 eggs"));
        expect(list_taken).toEqual([]);
        expect(event.defaultPrevented).toBe(false);
        const text_only = paste(field, transfer([], "toast"));
        expect(text_only.defaultPrevented).toBe(false);
    });

    it("marks the tile while files are dragged over and takes a dropped picture", () => {
        const photo = picture();
        const data = transfer([photo]);
        expect(drag(zone, "dragenter", data).defaultPrevented).toBe(true);
        expect(tile.classList.contains("is-dropping")).toBe(true);
        expect(drag(zone, "dragover", data).defaultPrevented).toBe(true);
        expect(drag(zone, "drop", data).defaultPrevented).toBe(true);
        expect(tile.classList.contains("is-dropping")).toBe(false);
        expect(list_taken).toEqual([photo]);
    });

    it("unmarks the tile when the drag leaves", () => {
        const data = transfer([picture()]);
        drag(zone, "dragenter", data);
        drag(field, "dragenter", data);
        drag(zone, "dragleave", data);
        expect(tile.classList.contains("is-dropping")).toBe(true);
        drag(field, "dragleave", data);
        expect(tile.classList.contains("is-dropping")).toBe(false);
    });

    it("refuses a dropped file that is not a picture", () => {
        drag(zone, "drop", transfer([new File(["%PDF"], "menu.pdf", { type: "application/pdf" })]));
        expect(list_taken).toEqual([]);
        expect(list_refused).toEqual([PhotoInput.MESSAGE_NOT_PICTURE]);
    });

    it("ignores a drag of text", () => {
        const event = drag(zone, "drop", transfer([], "rice"));
        expect(event.defaultPrevented).toBe(false);
        expect(list_refused).toEqual([]);
    });

    it("stops listening once closed", () => {
        input.close();
        paste(zone, transfer([picture()]));
        drag(zone, "drop", transfer([picture()]));
        expect(list_taken).toEqual([]);
    });
});
