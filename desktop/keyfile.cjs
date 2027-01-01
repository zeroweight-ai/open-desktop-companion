const fs = require("node:fs");

// Saves keys in a file that only the current user can open.
module.exports = function keyFile(file) {
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT" || error instanceof SyntaxError) return {};
      throw error;
    }
  };
  const write = (keys) => {
    // Remove a leftover first, because mode applies only to new files.
    fs.rmSync(file + ".tmp", { force: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(keys), { mode: 0o600 });
    fs.renameSync(file + ".tmp", file);
  };
  return (name) => ({
    getPassword: async () => read()[name] ?? null,
    setPassword: async (value) => write({ ...read(), [name]: value }),
    deleteCredential: async () => {
      const { [name]: old, ...rest } = read();
      if (old === undefined) return false;
      write(rest);
      return true;
    },
  });
};
