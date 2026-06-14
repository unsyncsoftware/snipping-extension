const SELECTION_MESSAGE_TYPE = "SNIPPING_SELECTION_COMPLETE";

chrome.action.onClicked.addListener(async (tab) => {
  if (
    tab.url &&
    (tab.url.startsWith("chrome://") || tab.url.startsWith("chrome-extension://"))
  ) {
    console.warn("Snipping tool cannot be used on internal Chrome pages.");
    return;
  }

  if (!tab.id) return;

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });
  } catch (error) {
    console.error("Unable to inject snipping overlay:", error);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== SELECTION_MESSAGE_TYPE) return false;

  captureCropAndDownload(message, sender)
    .then(() => sendResponse({ ok: true }))
    .catch((error) => {
      console.error("Unable to create snip:", error);
      sendResponse({ ok: false, error: error.message });
    });

  return true;
});

async function captureCropAndDownload(message, sender) {
  const windowId = sender.tab?.windowId;

  if (typeof windowId !== "number") {
    throw new Error("Could not determine the active window for capture.");
  }

  const imageDataUrl = await chrome.tabs.captureVisibleTab(windowId, {
    format: "png"
  });

  const croppedBlob = await cropDataUrl(
    imageDataUrl,
    message.selection,
    message.viewport
  );

  const croppedDataUrl = await blobToDataUrl(croppedBlob);
  const safeTimestamp = formatTimestamp(new Date());
  const filename = `snip-${safeTimestamp}.png`;

  console.log("Requested filename:", filename);

  // onDeterminingFilename fires before Chrome sets the name — lets us override it
  // even for data: URLs where the filename param is ignored.
  function filenameHandler(item, suggest) {
    suggest({ filename: `Snips/${filename}`, conflictAction: "uniquify" });
    chrome.downloads.onDeterminingFilename.removeListener(filenameHandler);
  }
  chrome.downloads.onDeterminingFilename.addListener(filenameHandler);

  const downloadId = await chrome.downloads.download({
    url: croppedDataUrl,
    saveAs: false
  });

  console.log("Download ID:", downloadId);

  await waitForDownloadFinished(downloadId);

  const items = await chrome.downloads.search({ id: downloadId });
  console.log("Final download item:", items);
}

function waitForDownloadFinished(downloadId) {
  return new Promise((resolve) => {
    function handleDownloadChanged(delta) {
      if (delta.id !== downloadId) return;

      if (delta.state?.current === "complete" || delta.error?.current) {
        chrome.downloads.onChanged.removeListener(handleDownloadChanged);
        resolve(delta);
      }
    }

    chrome.downloads.onChanged.addListener(handleDownloadChanged);
  });
}

async function cropDataUrl(sourceDataUrl, selection, viewport) {
  const sourceBlob = await fetch(sourceDataUrl).then((r) => r.blob());
  const sourceBitmap = await createImageBitmap(sourceBlob);

  try {
    const scaleX = sourceBitmap.width / viewport.width;
    const scaleY = sourceBitmap.height / viewport.height;

    const sourceX = Math.round(selection.x * scaleX);
    const sourceY = Math.round(selection.y * scaleY);
    const sourceWidth = Math.round(selection.width * scaleX);
    const sourceHeight = Math.round(selection.height * scaleY);

    if (sourceWidth <= 0 || sourceHeight <= 0) {
      throw new Error("Invalid crop dimensions: selection produced a zero-size image.");
    }

    const canvas = new OffscreenCanvas(sourceWidth, sourceHeight);
    const context = canvas.getContext("2d");

    context.drawImage(
      sourceBitmap,
      sourceX, sourceY, sourceWidth, sourceHeight,
      0, 0, sourceWidth, sourceHeight
    );

    return await canvas.convertToBlob({ type: "image/png" });
  } finally {
    sourceBitmap.close();
  }
}

async function blobToDataUrl(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  return `data:${blob.type};base64,${btoa(binary)}`;
}

function formatTimestamp(date) {
  const year = date.getFullYear();
  const month = padDatePart(date.getMonth() + 1);
  const day = padDatePart(date.getDate());
  const hour = padDatePart(date.getHours());
  const minute = padDatePart(date.getMinutes());
  const second = padDatePart(date.getSeconds());

  return `${year}-${month}-${day}-${hour}-${minute}-${second}`;
}

function padDatePart(value) {
  return String(value).padStart(2, "0");
}