const messages = {
  denied: "Access wasn’t allowed in the browser. Try again and allow access.",
  timeout: "The browser sign-in took too long. Try again.",
  network:
    "The browser signed in, but this app couldn’t reach the service. Check any VPN, proxy or firewall, then try again.",
  clock:
    "This computer’s clock looks wrong. Set the date and time automatically, then try again.",
  plan: "This sign-in didn’t allow the app to use your ChatGPT plan. Try again and allow plan use, or connect with an API key.",
  account:
    "This is a different ChatGPT account from the one connected before. Use that account, or disconnect it in Settings first.",
  models:
    "This ChatGPT account has no models this app can use. Connect with an API key instead.",
  service: "The service refused to finish the sign-in. Try again in a moment.",
  save: "Couldn’t save the sign-in on this computer. Check your disk space, then try again.",
};
// The code names the step that failed and holds nothing private, so people can
// share it when they ask for help.
export const signInProblem = (result) =>
  (messages[result?.failed] ||
    "Nothing was changed. Try again, or choose another way to connect.") +
  (result?.code ? " (Code: " + result.code + ")" : "");
