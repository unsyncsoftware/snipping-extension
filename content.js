(function () {
  const MESSAGE_TYPE = "SNIPPING_SELECTION_COMPLETE";
  const OVERLAY_ID = "selective-snipping-overlay";
  const MIN_SELECTION_SIZE = 2;

  // Avoid stacking multiple overlays if the action is clicked repeatedly.
  if (document.getElementById(OVERLAY_ID)) {
    return;
  }

  let isDragging = false;
  let startX = 0;
  let startY = 0;
  let currentX = 0;
  let currentY = 0;
  let feedbackTimeoutId = null;

  const overlay = document.createElement("canvas");
  const context = overlay.getContext("2d");

  overlay.id = OVERLAY_ID;
  overlay.style.position = "fixed";
  overlay.style.inset = "0";
  overlay.style.width = "100vw";
  overlay.style.height = "100vh";
  overlay.style.zIndex = "2147483647";
  overlay.style.cursor = "crosshair";
  overlay.style.touchAction = "none";

  document.documentElement.appendChild(overlay);

  function resizeOverlay() {
    const pixelRatio = window.devicePixelRatio || 1;

    overlay.width = Math.round(window.innerWidth * pixelRatio);
    overlay.height = Math.round(window.innerHeight * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    drawOverlay();
  }

  function drawOverlay() {
    const width = window.innerWidth;
    const height = window.innerHeight;

    context.clearRect(0, 0, width, height);

    // Dim the full viewport first, then cut a clear window through the selected area.
    context.fillStyle = "rgba(0, 0, 0, 0.45)";
    context.fillRect(0, 0, width, height);

    if (!isDragging) {
      return;
    }

    const selection = getSelectionRect();

    context.clearRect(selection.x, selection.y, selection.width, selection.height);
    context.strokeStyle = "#ffffff";
    context.lineWidth = 1;
    context.strokeRect(
      selection.x + 0.5,
      selection.y + 0.5,
      Math.max(selection.width - 1, 0),
      Math.max(selection.height - 1, 0)
    );

    context.fillStyle = "rgba(255, 255, 255, 0.9)";
    context.font = "12px system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    context.fillText(
      `${Math.round(selection.width)} x ${Math.round(selection.height)}`,
      selection.x + 8,
      Math.max(selection.y - 8, 16)
    );
  }

  function getSelectionRect() {
    const left = Math.min(startX, currentX);
    const top = Math.min(startY, currentY);
    const right = Math.max(startX, currentX);
    const bottom = Math.max(startY, currentY);

    return {
      x: clamp(left, 0, window.innerWidth),
      y: clamp(top, 0, window.innerHeight),
      width: clamp(right, 0, window.innerWidth) - clamp(left, 0, window.innerWidth),
      height: clamp(bottom, 0, window.innerHeight) - clamp(top, 0, window.innerHeight)
    };
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function cleanup() {
    if (feedbackTimeoutId) {
      clearTimeout(feedbackTimeoutId);
      feedbackTimeoutId = null;
    }

    window.removeEventListener("resize", resizeOverlay);
    window.removeEventListener("keydown", handleKeyDown, true);
    window.removeEventListener("mouseup", handleMouseUp, true);
    window.removeEventListener("blur", handleWindowBlur);
    overlay.removeEventListener("mousedown", handleMouseDown);
    overlay.removeEventListener("mousemove", handleMouseMove);
    overlay.removeEventListener("contextmenu", handleContextMenu);
    overlay.remove();
  }

  function showSelectionTooSmallFeedback(selection) {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const label = "Selection too small";
    const labelX = clamp(selection.x + 8, 12, Math.max(width - 150, 12));
    const labelY = clamp(selection.y + 24, 24, Math.max(height - 12, 24));

    context.clearRect(0, 0, width, height);
    context.fillStyle = "rgba(0, 0, 0, 0.45)";
    context.fillRect(0, 0, width, height);
    context.fillStyle = "rgba(255, 255, 255, 0.95)";
    context.font = "13px system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    context.fillText(label, labelX, labelY);

    feedbackTimeoutId = window.setTimeout(cleanup, 700);
  }

  function handleMouseDown(event) {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    isDragging = true;
    startX = event.clientX;
    startY = event.clientY;
    currentX = event.clientX;
    currentY = event.clientY;
    drawOverlay();
  }

  function handleMouseMove(event) {
    if (!isDragging) {
      return;
    }

    event.preventDefault();
    currentX = event.clientX;
    currentY = event.clientY;
    drawOverlay();
  }

  function handleMouseUp(event) {
    if (!isDragging || event.button !== 0) {
      return;
    }

    event.preventDefault();
    currentX = event.clientX;
    currentY = event.clientY;
    isDragging = false;

    const selection = getSelectionRect();

    if (selection.width < MIN_SELECTION_SIZE || selection.height < MIN_SELECTION_SIZE) {
      showSelectionTooSmallFeedback(selection);
      return;
    }

    cleanup();

    requestAnimationFrame(() => {
      chrome.runtime.sendMessage({
        type: MESSAGE_TYPE,
        selection,
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
          devicePixelRatio: window.devicePixelRatio || 1
        }
      });
    });
  }

  function handleKeyDown(event) {
    if (event.key === "Escape") {
      cleanup();
    }
  }

  function handleWindowBlur() {
    cleanup();
  }

  function handleContextMenu(event) {
    event.preventDefault();
    cleanup();
  }

  overlay.addEventListener("mousedown", handleMouseDown);
  overlay.addEventListener("mousemove", handleMouseMove);
  overlay.addEventListener("contextmenu", handleContextMenu);
  window.addEventListener("resize", resizeOverlay);
  window.addEventListener("keydown", handleKeyDown, true);
  window.addEventListener("mouseup", handleMouseUp, true);
  window.addEventListener("blur", handleWindowBlur);

  resizeOverlay();
})();
