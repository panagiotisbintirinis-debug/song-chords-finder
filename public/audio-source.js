// Πηγές ήχου: το μικρόφωνο ή ο ήχος μιας καρτέλας του browser (YouTube, Spotify Web Player).
// Η ακρόαση τραγουδιού (μικρόφωνο ή καρτέλα) μόνο αναλύεται εκείνη τη στιγμή· αποθηκεύεται μόνο ο ήχος των δικών σου ηχογραφήσεων.

const RAW_AUDIO = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

/** Ανοίγει το μικρόφωνο. Επιστρέφει { stream, track, kind }. */
export async function openMic() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: RAW_AUDIO });
  return { stream, track: stream.getAudioTracks()[0], kind: "mic" };
}

/** Ήχος καρτέλας: ο browser ρωτά ποια· πρέπει να τσεκαριστεί «Κοινή χρήση ήχου καρτέλας». */
export async function openTab() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: { ...RAW_AUDIO, suppressLocalAudioPlayback: false },
    systemAudio: "include",
    selfBrowserSurface: "exclude",
  });
  const track = stream.getAudioTracks()[0];
  if (!track) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error("Δεν ήρθε ήχος. Διάλεξε την καρτέλα του YouTube / Spotify και τσέκαρε «Κοινή χρήση ήχου καρτέλας».");
  }
  return { stream, track, kind: "tab" };
}

export function openSource(kind) {
  return kind === "tab" ? openTab() : openMic();
}

export function closeSource(src) {
  src?.stream.getTracks().forEach((t) => t.stop());
}
