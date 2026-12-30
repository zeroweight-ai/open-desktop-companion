const $ = (id) => document.getElementById(id);
export function confirmAction(title, text, action) {
  const dialog = $("confirm");
  $("confirmTitle").textContent = title;
  $("confirmText").textContent = text;
  $("confirmYes").textContent = action;
  return new Promise((resolve) => {
    let answer = false;
    $("confirmCancel").onclick = () => dialog.close();
    $("confirmYes").onclick = () => {
      answer = true;
      dialog.close();
    };
    dialog.onclose = () => resolve(answer);
    dialog.showModal();
  });
}
