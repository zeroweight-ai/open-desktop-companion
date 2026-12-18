// Provider completion and audible completion are separate. The provider may
// close while most of a reply is still waiting on disk.
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

module.exports = function playback(directory, emit, createRadio) {
  let current;
  const closing = new Set();
  const transport = createRadio(receive);

  function close(a) {
    if (!a || current !== a) return;
    current = null;
    const cleanup = a.tail
      .then(async () => {
        if (!a.file) return;
        try {
          await a.file.close();
        } finally {
          if (a.path) await fs.rm(a.path, { force: true, maxRetries: 3 });
        }
      })
      .catch(() => emit("notice", "Could not remove temporary speech audio."));
    closing.add(cleanup);
    cleanup.then(() => closing.delete(cleanup));
  }

  function send(a, event, data, offset = a.read / 2) {
    if (current === a)
      emit("radio", {
        v: 1,
        lane: "out",
        id: a.id,
        seq: ++a.seq,
        event,
        data,
        offset,
        rate: a.rate,
      });
  }

  function fail(a, message) {
    if (current !== a) return;
    send(a, "error", message);
    close(a);
    transport({ lane: "out", kind: "close", id: a.id });
  }

  // Serialize file operations so reads see only committed samples. Stop
  // invalidates queued jobs immediately, even during an in-flight write.
  function enqueue(a, job) {
    a.tail = a.tail
      .then(() => current === a && job())
      .catch(() => {
        fail(
          a,
          "Could not buffer speech on disk. Check available space and permissions.",
        );
      });
    return a.tail;
  }

  async function append(a, data) {
    if (!a.file) {
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      a.path = path.join(directory, randomUUID() + ".pcm");
      a.file = await fs.open(a.path, "wx+", 0o600);
      // An open anonymous file is reclaimed by the OS even after a crash.
      try {
        await fs.unlink(a.path);
        a.path = null;
      } catch (error) {
        // Some Windows volumes only permit removal after the handle closes.
        if (process.platform !== "win32") throw error;
      }
    }
    let pos = 0;
    while (current === a && pos < data.length) {
      const { bytesWritten } = await a.file.write(
        data,
        pos,
        data.length - pos,
        a.written,
      );
      if (!bytesWritten) throw Error();
      pos += bytesWritten;
      a.written += bytesWritten;
    }
  }

  async function pump(a) {
    // Two seconds in Web Audio at most, split into quarter-second blocks.
    // Coalesce tiny network packets without delaying the first audible bytes.
    const block = Math.floor(a.rate / 4) * 2;
    while (current === a && a.read < a.written && a.inFlight.size < 16) {
      const credit = 4 * a.rate - a.queued;
      const n = Math.min(block, credit, a.written - a.read);
      if (!n || (!a.final && n < block && a.queued >= a.rate)) break;
      const data = new Uint8Array(n);
      let pos = 0;
      while (pos < n) {
        const { bytesRead } = await a.file.read(
          data,
          pos,
          n - pos,
          a.read + pos,
        );
        if (current !== a) return;
        if (!bytesRead) throw Error();
        pos += bytesRead;
      }
      const offset = a.read / 2;
      a.read += n;
      a.queued += n;
      a.inFlight.set(offset, n);
      send(a, "pcm", data, offset);
    }
    if (a.final && a.read === a.written && !a.delivered) {
      a.delivered = true;
      send(a, "done");
    }
  }

  function receive(kind, m) {
    if (kind !== "radio" || m.lane !== "out") return emit(kind, m);
    const a = current;
    if (!a || a.id !== m.id) return;
    if (m.event === "error") return fail(a, m.data);
    if (m.event === "pcm") {
      const rate = m.rate ?? 24000;
      if (
        !Number.isInteger(rate) ||
        rate < 8000 ||
        rate > 192000 ||
        (a.rate && rate !== a.rate) ||
        m.offset !== a.received / 2 ||
        m.data.length % 2
      )
        return fail(a, "Audio discontinuity. Continuing in text.");
      a.rate = rate;
      a.received += m.data.length;
      return enqueue(a, async () => {
        await append(a, m.data);
        await pump(a);
      });
    }
    if (m.event === "done")
      return enqueue(a, () => {
        a.final = true;
        return pump(a);
      });
    send(a, m.event, m.data);
  }

  return function route(v) {
    if (v.kind === "reset") {
      close(current);
      transport(v);
      return Promise.all([...closing]);
    }
    if (v.lane === "out") {
      if (v.kind === "open") {
        close(current);
        current = {
          id: v.id,
          tail: Promise.resolve(),
          seq: 0,
          read: 0,
          written: 0,
          received: 0,
          queued: 0,
          inFlight: new Map(),
        };
      }
      const a = current;
      if (!a || v.id !== a.id) return;
      if (v.kind === "played") {
        return enqueue(a, () => {
          const n = a.inFlight.get(v.data);
          if (!n) return;
          a.inFlight.delete(v.data);
          a.queued -= n;
          return pump(a);
        });
      }
      if (v.kind === "close") close(a);
    }
    return transport(v);
  };
};
