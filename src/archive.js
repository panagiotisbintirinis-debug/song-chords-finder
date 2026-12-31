// Εξαγωγή / εισαγωγή .zip στον διακομιστή (η λογική στο public/archive-core.js).
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import * as core from "../public/archive-core.js";

export const { songText, recordingText, ARCHIVE_FORMAT, ARCHIVE_VERSION } = core;

export function exportArchive(memory, pick = {}) {
  return core.exportArchive(memory, pick, { zipSync, strToU8, audio: (r) => memory.readAudio(r) });
}

export function importArchive(memory, buffer) {
  return core.importArchive(memory, buffer, { unzipSync, strFromU8 });
}
