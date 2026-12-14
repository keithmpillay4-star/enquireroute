/** Terminal helpers shared by the password scripts. Typing is hidden; nothing is written to disk. */

export function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      reject(new Error("This needs a terminal so your typing can be hidden. (Use --stdin for scripts.)"));
      return;
    }
    process.stdout.write(prompt);
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

export async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
}

/** Ask twice (or read one line with --stdin) and return the password. */
export async function askNewPassword(label: string, minLength: number): Promise<string> {
  if (process.argv.includes("--stdin")) return readStdin();
  const password = await readHidden(`${label} (at least ${minLength} characters): `);
  const again = await readHidden("Type it again: ");
  if (again !== password) throw new Error("The two passwords do not match. Nothing was changed.");
  return password;
}
