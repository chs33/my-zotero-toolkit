/** Keep privileged note editors beside the board, outside its transformed viewport. */
export function mountNotePanel(
  iframe: HTMLIFrameElement,
  title: string,
  closeLabel: string,
  dismiss: () => void,
) {
  const doc = iframe.ownerDocument;
  const root = iframe.parentElement!;
  const panel = doc.createElement("aside");
  panel.className = "zmd-board-note-panel";
  panel.setAttribute("aria-label", title);
  const header = doc.createElement("header");
  const name = doc.createElement("strong");
  name.textContent = name.title = title;
  const status = doc.createElement("small");
  status.setAttribute("role", "status");
  const button = doc.createElement("button");
  button.type = "button";
  button.title = closeLabel;
  button.setAttribute("aria-label", closeLabel);
  button.textContent = "×";
  button.addEventListener("click", dismiss);
  header.append(name, status, button);
  const body = doc.createElement("div");
  body.className = "zmd-board-note-panel-body";

  const grip = doc.createElement("div");
  grip.className = "zmd-board-note-divider";
  grip.setAttribute("role", "separator");
  grip.setAttribute("aria-orientation", "vertical");
  grip.setAttribute("aria-label", title);
  grip.tabIndex = 0;
  const resize = (width: number) => {
    const pixels = Math.max(280, Math.min(width, root.clientWidth - 160));
    root.style.setProperty("--zmd-note-panel-width", pixels + "px");
  };
  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
  });
  grip.addEventListener("pointermove", (event) => {
    if (grip.hasPointerCapture(event.pointerId))
      resize(root.getBoundingClientRect().right - event.clientX);
  });
  grip.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    resize(panel.offsetWidth + (event.key === "ArrowLeft" ? 24 : -24));
  });
  panel.append(grip, header, body);
  root.appendChild(panel);
  return { panel, body, status };
}
