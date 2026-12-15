let mediaRecorder = null;
let mediaStream = null;
let recordedChunks = [];
let activeMimeType = "audio/webm";

function pickSupportedMimeType() {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "audio/webm";
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Audio-Konvertierung in Base64 fehlgeschlagen."));
    reader.readAsDataURL(blob);
  });
}

function releaseMediaStream() {
  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
    mediaStream = null;
  }
}

async function startAudioRecording() {
  if (mediaRecorder && mediaRecorder.state === "recording") {
    return { ok: true, mimeType: activeMimeType };
  }

  recordedChunks = [];
  mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  activeMimeType = pickSupportedMimeType();

  mediaRecorder = new MediaRecorder(mediaStream, { mimeType: activeMimeType });
  mediaRecorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      recordedChunks.push(event.data);
    }
  };

  mediaRecorder.start(1000);
  return { ok: true, mimeType: activeMimeType };
}

function stopAudioRecording() {
  return new Promise((resolve, reject) => {
    if (!mediaRecorder || mediaRecorder.state === "inactive") {
      releaseMediaStream();
      resolve({ ok: true, mimeType: activeMimeType, audioBase64: "", sizeBytes: 0 });
      return;
    }

    const recorderRef = mediaRecorder;
    recorderRef.onstop = async () => {
      try {
        const blob = new Blob(recordedChunks, { type: activeMimeType });
        const audioBase64 = blob.size > 0 ? await blobToBase64(blob) : "";
        recordedChunks = [];
        mediaRecorder = null;
        releaseMediaStream();
        resolve({
          ok: true,
          mimeType: "audio/webm",
          audioBase64,
          sizeBytes: blob.size,
        });
      } catch (err) {
        releaseMediaStream();
        reject(err);
      }
    };

    recorderRef.onerror = (event) => {
      releaseMediaStream();
      reject(new Error(event?.error?.message || "MediaRecorder-Fehler beim Stoppen."));
    };

    recorderRef.stop();
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== "offscreen") {
    return false;
  }

  if (message.type === "OFFSCREEN_START_RECORDING") {
    startAudioRecording()
      .then((result) => sendResponse(result))
      .catch((err) => {
        releaseMediaStream();
        sendResponse({
          ok: false,
          error:
            err?.name === "NotAllowedError"
              ? "Mikrofonzugriff blockiert. Bitte zuerst im Popup auf 'Mikrofon-Berechtigung prüfen / freigeben' klicken."
              : err?.message || "Audio-Aufnahme konnte nicht gestartet werden.",
        });
      });
    return true;
  }

  if (message.type === "OFFSCREEN_STOP_RECORDING") {
    stopAudioRecording()
      .then((result) => sendResponse(result))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err?.message || "Audio-Aufnahme konnte nicht beendet werden.",
        })
      );
    return true;
  }

  return false;
});
