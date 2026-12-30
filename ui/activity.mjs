// Retain disclosure state across chat redraws without persisting UI preferences.
const views = new WeakMap();
function duration(ms) {
  if (ms < 1000) return "<1s";
  const seconds = Math.floor(ms / 1000);
  return seconds < 60
    ? seconds + "s"
    : Math.floor(seconds / 60) + "m " + (seconds % 60) + "s";
}
function action(step) {
  return (
    step.label ||
    (step.name === "browser_exec" ? "Browser" : step.name.replaceAll("_", " "))
  );
}

export function activityView(activity, live) {
  let details = views.get(activity);
  if (!details) {
    details = document.createElement("details");
    details.className = "activity";
    details.append(
      document.createElement("summary"),
      document.createElement("ol"),
    );
    views.set(activity, details);
  }
  const [summary, list] = details.children;
  list.replaceChildren();
  const { steps, elapsed, firstText } = activity;
  const running = live && steps.findLast((step) => step.end == null);
  const state = live
    ? running
      ? action(running)
      : firstText == null
        ? "Thinking…"
        : "Responding…"
    : activity.outcome === "Completed"
      ? "Activity"
      : activity.outcome || "Interrupted";
  const count = steps.length;
  summary.textContent = [
    state,
    count ? count + (count === 1 ? " action" : " actions") : "",
    elapsed != null ? duration(elapsed) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  details.classList.toggle("live", live);
  function line(label, detail) {
    const li = document.createElement("li"),
      title = document.createElement("span"),
      meta = document.createElement("small");
    title.textContent = label;
    meta.textContent = detail;
    li.append(title, meta);
    list.append(li);
  }
  const initial = Math.min(steps[0]?.start ?? Infinity, firstText ?? Infinity);
  line(
    "Thinking",
    Number.isFinite(initial) ? duration(initial) : live ? "In progress" : state,
  );
  for (const step of steps) {
    line(
      action(step),
      [
        step.label && step.name === "browser_exec" ? "Browser" : "",
        step.state || (live ? "Running" : "Interrupted"),
        step.end != null ? duration(step.end - step.start) : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  if (firstText != null) line("First response", duration(firstText));

  return details;
}
