// Text areas that open to their full text while being edited and fold back to a
// few lines afterwards. CSS sizes them, so typing and pasting need no script.
export function growing(field) {
  let pressed = false;
  function collapse() {
    // Switching to another app keeps the field focused, so it stays open.
    if (document.activeElement === field) return;
    field.classList.remove("open");
    field.scrollTop = 0;
    field.classList.toggle("more", field.scrollHeight > field.clientHeight + 1);
  }
  field.classList.add("growing");
  field.addEventListener("focus", () => {
    field.classList.remove("more");
    field.classList.add("open");
  });
  // Folding on mousedown would slide the button being clicked away from the
  // pointer. Wait until that click has landed.
  window.addEventListener("pointerdown", () => (pressed = true), true);
  for (const event of ["pointerup", "pointercancel"])
    window.addEventListener(
      event,
      () => {
        pressed = false;
        if (field.classList.contains("open")) setTimeout(collapse);
      },
      true,
    );
  field.addEventListener("blur", () => {
    if (!pressed) collapse();
  });
  return { collapse };
}
