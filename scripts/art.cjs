// Renders the README artwork from docs/images/art.html. Run with npm run art.
const { app, BrowserWindow } = require("electron");
const { writeFileSync } = require("node:fs");
const path = require("node:path");
const folder = path.join(__dirname, "../docs/images");

app.commandLine.appendSwitch("force-device-scale-factor", "2");
app.dock?.hide();
app
  .whenReady()
  .then(async () => {
    const win = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      width: 1600,
      height: 2400,
      enableLargerThanScreen: true,
      webPreferences: { offscreen: true },
    });
    const run = (code) => win.webContents.executeJavaScript(code);
    await win.loadFile(path.join(folder, "art.html"));
    await run(`document.fonts.ready.then(() =>
      Promise.all([...document.images].map((img) => img.decode())))`);
    await new Promise((done) => setTimeout(done, 1000));
    const items = await run(
      `[...document.querySelectorAll("[data-file]")].map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return { file: el.dataset.file, box: { x, y, width: Math.ceil(width), height } };
      })`,
    );
    for (const { file, box } of items) {
      const png = (await win.webContents.capturePage(box)).toDataURL();
      const webp = await run(`(async () => {
        const img = new Image();
        img.src = ${JSON.stringify(png)};
        await img.decode();
        const canvas = Object.assign(document.createElement("canvas"), {
          width: img.width, height: img.height });
        canvas.getContext("2d").drawImage(img, 0, 0);
        return canvas.toDataURL("image/webp", 0.9);
      })()`);
      writeFileSync(
        path.join(folder, `${file}.webp`),
        Buffer.from(webp.split(",")[1], "base64"),
      );
      console.log(`${file}.webp`, box.width, box.height);
    }
    app.quit();
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
